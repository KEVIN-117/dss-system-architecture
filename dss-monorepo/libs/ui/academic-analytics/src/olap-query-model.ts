import type {
  SaikuDimension,
  ThinQuery,
} from '@dss-monorepo/olap-models';

export interface MemberSelectionTarget {
  dimensionUniqueName: string;
  hierarchyUniqueName: string;
  levelUniqueName?: string;
}

export interface SelectedMember {
  uniqueName: string;
  name?: string;
  caption?: string;
}

export interface OlapMetadataDimensions {
  dimensions: SaikuDimension[];
}

/** Resolves dimension/hierarchy/level (level falls back to the first one). */
export function resolveLevel(
  metadata: OlapMetadataDimensions,
  target: MemberSelectionTarget,
) {
  const dimension = metadata.dimensions.find(
    (candidate) => candidate.uniqueName === target.dimensionUniqueName,
  );
  const hierarchy = dimension?.hierarchies.find(
    (candidate) => candidate.uniqueName === target.hierarchyUniqueName,
  );
  const level = target.levelUniqueName
    ? hierarchy?.levels?.find(
        (candidate) => candidate.uniqueName === target.levelUniqueName,
      )
    : hierarchy?.levels?.[0];
  return { dimension, hierarchy, level };
}

/**
 * Applies a member selection to the level of a hierarchy. Levels are keyed by
 * level.name. A hierarchy that is on no axis is added to FILTER.
 * Returns a new query, or null when the target cannot be resolved.
 */
export function applyMemberSelection(
  query: ThinQuery,
  metadata: OlapMetadataDimensions,
  target: MemberSelectionTarget,
  selected: SelectedMember[],
  type: 'INCLUSION' | 'EXCLUSION',
): ThinQuery | null {
  if (!query.queryModel) return null;
  const { dimension, hierarchy, level } = resolveLevel(metadata, target);
  if (!dimension || !hierarchy || !level?.name) return null;
  const levelName = level.name;
  const next = structuredClone(query);
  const model = next.queryModel;
  if (!model) return null;
  const selection = { type, members: selected };

  let found = false;
  for (const axis of Object.values(model.axes)) {
    const h = axis.hierarchies.find(
      (candidate) => candidate.name === hierarchy.uniqueName,
    );
    if (!h) continue;
    found = true;
    h.levels[levelName] = { ...(h.levels[levelName] ?? { name: levelName }), selection };
  }
  if (!found) {
    model.axes.FILTER.hierarchies.push({
      name: hierarchy.uniqueName,
      caption: hierarchy.caption || hierarchy.name,
      dimension: dimension.name,
      levels: { [levelName]: { name: levelName, selection } },
      cmembers: {},
    });
  }
  return next;
}

/** Current selection of a level, if any. */
export function getLevelSelection(
  query: ThinQuery | null,
  metadata: OlapMetadataDimensions,
  target: MemberSelectionTarget,
): { type: 'INCLUSION' | 'EXCLUSION'; uniqueNames: string[] } | null {
  if (!query?.queryModel) return null;
  const { hierarchy, level } = resolveLevel(metadata, target);
  if (!hierarchy || !level) return null;
  for (const axis of Object.values(query.queryModel.axes)) {
    const h = axis.hierarchies.find(
      (candidate) => candidate.name === hierarchy.uniqueName,
    );
    const selection = h?.levels[level.name]?.selection;
    if (selection) {
      return {
        type: selection.type,
        uniqueNames: (selection.members as SelectedMember[])
          .map((m) => m?.uniqueName)
          .filter((v): v is string => typeof v === 'string'),
      };
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Drill by clicking (OLAP-106)                                        */
/* ------------------------------------------------------------------ */

/**
 * Verified against a live olap-service (QUERYMODEL):
 *  - drill down = keep the parent level with `selection INCLUSION [member]` and add the child
 *    level to the SAME hierarchy's `levels` (Saiku answers parent subtotal + children);
 *  - collapse = drop the deeper levels and the member's own selection;
 *  - across hierarchies = the deepest member goes to FILTER (only its level, with the INCLUSION
 *    selection) and the target hierarchy replaces the source one on its axis.
 */
export interface DrillCell {
  /** `properties.uniquename` of the ROW_HEADER cell. */
  uniqueName: string;
  /** `properties.level`: unique name of the member's level. */
  level: string;
  /** `properties.hierarchy`: unique name of the member's hierarchy. */
  hierarchy: string;
  caption?: string;
}

export type DrillAction =
  | { kind: 'expand'; nextLevel: string }
  | { kind: 'collapse' }
  | { kind: 'across'; hierarchyUniqueName: string; caption: string }
  | { kind: 'none' };

const GRUPO_TARGET = { hierarchyUniqueName: '[Grupo].[Grupo]', caption: 'Grupo' };
/** Cross-hierarchy drills offered from the deepest level of a hierarchy. */
const DRILL_ACROSS: Record<string, Record<string, { hierarchyUniqueName: string; caption: string }>> = {
  '[Materia].[Facultad, carrera y ciclo]': { Materia: GRUPO_TARGET },
  '[Materia].[Nivel y materia]': { Materia: GRUPO_TARGET },
  '[Materia].[Sigla]': { Sigla: GRUPO_TARGET },
};

type DrillAxis = 'ROWS' | 'COLUMNS';

function hierarchyLevels(metadata: OlapMetadataDimensions, hierarchyUniqueName: string) {
  for (const dimension of metadata.dimensions) {
    const hierarchy = dimension.hierarchies.find(
      (candidate) => candidate.uniqueName === hierarchyUniqueName,
    );
    if (hierarchy) {
      return {
        dimension,
        hierarchy,
        levels: (hierarchy.levels ?? []).filter((level) => level.name !== '(All)'),
      };
    }
  }
  return null;
}

function findDrillAxis(query: ThinQuery, hierarchyUniqueName: string): DrillAxis | null {
  const model = query.queryModel;
  if (!model) return null;
  for (const axis of ['ROWS', 'COLUMNS'] as const) {
    if (model.axes[axis].hierarchies.some((h) => h.name === hierarchyUniqueName)) return axis;
  }
  return null;
}

/** Name of the level whose unique name is `levelUniqueName` inside a hierarchy. */
export function findLevelName(
  metadata: OlapMetadataDimensions,
  hierarchyUniqueName: string,
  levelUniqueName: string,
): string | null {
  const info = hierarchyLevels(metadata, hierarchyUniqueName);
  return info?.levels.find((level) => level.uniqueName === levelUniqueName)?.name ?? null;
}

/** Decides what a click on a row-header member does. */
export function getDrillAction(
  query: ThinQuery | null,
  metadata: OlapMetadataDimensions,
  cell: DrillCell,
): DrillAction {
  if (!query?.queryModel) return { kind: 'none' };
  const info = hierarchyLevels(metadata, cell.hierarchy);
  const axis = findDrillAxis(query, cell.hierarchy);
  if (!info || !axis) return { kind: 'none' };
  const index = info.levels.findIndex((level) => level.uniqueName === cell.level);
  if (index < 0) return { kind: 'none' };
  const next = info.levels[index + 1];
  const h = query.queryModel.axes[axis].hierarchies.find((item) => item.name === cell.hierarchy);
  if (next) {
    return h?.levels[next.name] ? { kind: 'collapse' } : { kind: 'expand', nextLevel: next.name };
  }
  const across = DRILL_ACROSS[cell.hierarchy]?.[info.levels[index].name];
  const targetExists = across && hierarchyLevels(metadata, across.hierarchyUniqueName);
  return across && targetExists ? { kind: 'across', ...across } : { kind: 'none' };
}

/**
 * Drills `member` (of level `levelName`) down to the next level of its hierarchy.
 * Returns null when the hierarchy is not on ROWS/COLUMNS or the level is the deepest one.
 */
export function drillDownMember(
  query: ThinQuery,
  metadata: OlapMetadataDimensions,
  hierarchyUniqueName: string,
  member: SelectedMember,
  levelName: string,
): ThinQuery | null {
  const info = hierarchyLevels(metadata, hierarchyUniqueName);
  const axis = findDrillAxis(query, hierarchyUniqueName);
  if (!info || !axis) return null;
  const index = info.levels.findIndex((level) => level.name === levelName);
  const next = info.levels[index + 1];
  if (index < 0 || !next) return null;
  const copy = structuredClone(query);
  const h = copy.queryModel?.axes[axis].hierarchies.find((item) => item.name === hierarchyUniqueName);
  if (!h) return null;
  h.levels[levelName] = {
    ...(h.levels[levelName] ?? { name: levelName }),
    selection: { type: 'INCLUSION', members: [member] },
  };
  h.levels[next.name] = h.levels[next.name] ?? { name: next.name };
  return copy;
}

/** Collapses a drilled level: removes the deeper levels and the member's own selection. */
export function drillUp(
  query: ThinQuery,
  metadata: OlapMetadataDimensions,
  hierarchyUniqueName: string,
  levelName: string,
): ThinQuery | null {
  const info = hierarchyLevels(metadata, hierarchyUniqueName);
  const axis = findDrillAxis(query, hierarchyUniqueName);
  if (!info || !axis) return null;
  const index = info.levels.findIndex((level) => level.name === levelName);
  if (index < 0) return null;
  const copy = structuredClone(query);
  const h = copy.queryModel?.axes[axis].hierarchies.find((item) => item.name === hierarchyUniqueName);
  if (!h) return null;
  for (const deeper of info.levels.slice(index + 1)) delete h.levels[deeper.name];
  if (h.levels[levelName]) h.levels[levelName] = { name: levelName };
  return copy;
}

/**
 * Cross-hierarchy drill (deepest member -> another hierarchy): the member goes to FILTER and
 * the target hierarchy replaces the source one on its axis.
 */
export function drillAcross(
  query: ThinQuery,
  metadata: OlapMetadataDimensions,
  source: { hierarchyUniqueName: string; levelName: string; member: SelectedMember },
  targetHierarchyUniqueName: string,
): ThinQuery | null {
  const from = hierarchyLevels(metadata, source.hierarchyUniqueName);
  const to = hierarchyLevels(metadata, targetHierarchyUniqueName);
  const axis = findDrillAxis(query, source.hierarchyUniqueName);
  const firstLevel = to?.levels[0];
  if (!from || !to || !axis || !firstLevel) return null;
  const copy = structuredClone(query);
  const model = copy.queryModel;
  if (!model) return null;
  for (const name of ['ROWS', 'COLUMNS', 'FILTER', 'PAGES'] as const) {
    model.axes[name].hierarchies = model.axes[name].hierarchies.filter(
      (h) => h.name !== source.hierarchyUniqueName && h.name !== targetHierarchyUniqueName,
    );
  }
  model.axes.FILTER.hierarchies.push({
    name: source.hierarchyUniqueName,
    caption: from.hierarchy.caption || from.hierarchy.name,
    dimension: from.dimension.name,
    levels: {
      [source.levelName]: {
        name: source.levelName,
        selection: { type: 'INCLUSION', members: [source.member] },
      },
    },
    cmembers: {},
  });
  model.axes[axis].hierarchies.push({
    name: targetHierarchyUniqueName,
    caption: to.hierarchy.caption || to.hierarchy.name,
    dimension: to.dimension.name,
    levels: { [firstLevel.name]: { name: firstLevel.name } },
    cmembers: {},
  });
  return copy;
}

/* ------------------------------------------------------------------ */
/* Time bar (OLAP-106)                                                 */
/* ------------------------------------------------------------------ */

export const TIME_HIERARCHY = '[Periodo].[Gestión y periodo]';
export const GESTION_LEVEL = 'Gestión';
export const PERIODO_LEVEL = 'Periodo';

export interface TimeSelection {
  /** Gestión members already expanded from a single year or a from-to range. */
  gestiones: SelectedMember[];
  /** Periodo members (the same period of several gestiones). */
  periodos: SelectedMember[];
}

export function hasTimeHierarchy(metadata: OlapMetadataDimensions): boolean {
  return hierarchyLevels(metadata, TIME_HIERARCHY) !== null;
}

/**
 * Writes the time selection: into ROWS/COLUMNS/PAGES when the Periodo hierarchy is already on
 * one of them, otherwise into FILTER (applyMemberSelection semantics). An empty selection is a
 * no-op, so the stored selection can be re-applied to any query without clobbering manual ones.
 */
export function applyTimeSelection(
  query: ThinQuery,
  metadata: OlapMetadataDimensions,
  time: TimeSelection,
): ThinQuery {
  const info = hierarchyLevels(metadata, TIME_HIERARCHY);
  if (!info || !query.queryModel) return query;
  let current = query;
  const steps: [string, SelectedMember[]][] = [
    [GESTION_LEVEL, time.gestiones],
    [PERIODO_LEVEL, time.periodos],
  ];
  for (const [levelName, members] of steps) {
    const level = info.levels.find((candidate) => candidate.name === levelName);
    if (!level || members.length === 0) continue;
    const next = applyMemberSelection(
      current,
      metadata,
      {
        dimensionUniqueName: info.dimension.uniqueName,
        hierarchyUniqueName: TIME_HIERARCHY,
        levelUniqueName: level.uniqueName,
      },
      members,
      'INCLUSION',
    );
    if (next) current = next;
  }
  return current;
}

/** Removes the Gestión/Periodo selections (a FILTER-only Periodo hierarchy is dropped). */
export function clearTimeSelection(query: ThinQuery): ThinQuery {
  if (!query.queryModel) return query;
  const copy = structuredClone(query);
  const model = copy.queryModel;
  if (!model) return query;
  for (const axis of Object.values(model.axes)) {
    const h = axis.hierarchies.find((item) => item.name === TIME_HIERARCHY);
    if (!h) continue;
    for (const levelName of [GESTION_LEVEL, PERIODO_LEVEL]) {
      if (!h.levels[levelName]?.selection) continue;
      if (axis.location === 'FILTER') delete h.levels[levelName];
      else h.levels[levelName] = { name: levelName };
    }
    if (axis.location === 'FILTER' && Object.keys(h.levels).length === 0) {
      axis.hierarchies = axis.hierarchies.filter((item) => item !== h);
    }
  }
  return copy;
}

/* ------------------------------------------------------------------ */
/* Top / Bottom N (OLAP-106)                                           */
/* ------------------------------------------------------------------ */

export type TopBottomFunction = 'TopCount' | 'BottomCount';

/** Parses the "N, [Measures].[X]" expression produced by TopBottomCountModal. */
export function parseTopBottomExpression(
  expression: string,
): { count: number; measure: string } | null {
  const separator = expression.indexOf(',');
  if (separator < 0) return null;
  const count = Math.floor(Number(expression.slice(0, separator).trim()));
  const measure = expression.slice(separator + 1).trim();
  if (!Number.isFinite(count) || count < 1 || !measure) return null;
  return { count, measure };
}

/**
 * Axis filter for Top/Bottom N. Portal users send the BFF contract `{filterType, count, measure}`
 * (the BFF translates it to Saiku's native filter); olap:admin queries bypass the BFF
 * validation and are sent in the native shape olap-service understands.
 */
export function buildTopBottomFilter(
  fn: TopBottomFunction,
  count: number,
  measure: string,
  native: boolean,
): unknown {
  return native
    ? { flavour: 'N', operator: null, function: fn, expressions: [String(count), measure] }
    : { filterType: fn, count, measure };
}
