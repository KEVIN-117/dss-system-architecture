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
