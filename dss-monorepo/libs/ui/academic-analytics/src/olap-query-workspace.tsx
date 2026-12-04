'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  Code2,
  LayoutTemplate,
  Download,
  Play,
  RefreshCw,
  Sparkles,
  Table2,
} from 'lucide-react';
import { useAuth } from '@dss-monorepo/auth';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  CellsetTable,
  CubePicker,
  DimensionList,
  DrillthroughResultModal,
  FilterModal,
  MDXModal,
  MemberSelectionModal,
  neutralizeFormula,
  OrderModal,
  QueryCanvas,
  Select,
  TopBottomCountModal,
  type DrillthroughResult,
  type MemberOption,
  type OlapMeasureOption,
  type OlapQueryAxes,
  type OlapQueryItem,
  type SortFunction,
  type TopBottomVariant,
} from '@dss-monorepo/design-system';
import {
  drillthrough,
  executeQuery,
  getCubeMetadata,
  getLevelMembers,
  getQueryMdx,
  listOlapConnections,
  newQuery,
  deserializeQueryFromHash,
  serializeQueryToHash,
} from '@dss-monorepo/olap-data-access';
import {
  parseCellset,
  toNumber,
  type AxisLocation,
  type CellEntry,
  type QueryResult,
  type SaikuConnection,
  type SaikuCube,
  type SaikuDimension,
  type SaikuMeasure,
  type ThinQuery,
} from '@dss-monorepo/olap-models';
import { CHART_TYPES, SaikuChart } from '@dss-monorepo/charts';
import {
  academicLabel,
  chartLabel,
  isUatfCube,
} from './academic-labels';
import {
  applyMemberSelection,
  applyTimeSelection,
  buildTopBottomFilter,
  clearTimeSelection,
  drillAcross,
  drillDownMember,
  drillUp,
  findLevelName,
  getDrillAction,
  getLevelSelection,
  hasTimeHierarchy,
  parseTopBottomExpression,
  resolveLevel,
  TIME_HIERARCHY,
  type DrillAction,
  type DrillCell,
  type SelectedMember,
  type TimeSelection,
} from './olap-query-model';
import { EMPTY_TIME_BAR, OlapTimeBar, type TimeBarValue } from './olap-time-bar';
import { useCanExportReports } from './use-can-export-reports';
import {
  DEFAULT_MIN_INSCRIPCIONES,
  applyMinFilter,
  buildPreset,
  listPresets,
  type OlapPresetId,
  type OlapPresetRole,
} from './olap-presets';

/** One step of the drill breadcrumbs: the query as it was once the step was taken. */
interface DrillStep {
  label: string;
  query: ThinQuery;
  hierarchy?: string;
  level?: string;
}

export function OlapQueryWorkspace({ embedded = false, role, renderExplorer, onOpenExplorer, onOpenExplorerFilter }: {
  embedded?: boolean;
  /** Portal role; the standalone workspace shows the presets without one. */
  role?: OlapPresetRole;
  renderExplorer?: (explorer: ReactNode) => ReactNode;
  onOpenExplorer?: () => void;
  onOpenExplorerFilter?: () => void;
}) {
  const Container = embedded ? 'section' : 'main';
  const { user, hasPermission } = useAuth();
  const isOlapAdmin = hasPermission('olap:admin');
  const canExport = useCanExportReports();
  const [connections, setConnections] = useState<SaikuConnection[]>([]);
  const [metadata, setMetadata] = useState<{
    dimensions: SaikuDimension[];
    measures: SaikuMeasure[];
  }>({ dimensions: [], measures: [] });
  const [cube, setCube] = useState<SaikuCube | null>(null);
  const [query, setQuery] = useState<ThinQuery | null>(null);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [loadingConnections, setLoadingConnections] = useState(false);
  const [loadingMetadata, setLoadingMetadata] = useState(false);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [metadataAttempt, setMetadataAttempt] = useState(0);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultView, setResultView] = useState<'table' | 'chart'>('table');
  const [chartType, setChartType] = useState('bar');
  const [nonEmpty, setNonEmpty] = useState(true);
  const runRequestId = useRef(0);

  // MDX Modal state
  const [mdxModalOpen, setMdxModalOpen] = useState(false);
  const [activeMdx, setActiveMdx] = useState('');

  // Drillthrough state
  const [drillOpen, setDrillOpen] = useState(false);
  const [drillLoading, setDrillLoading] = useState(false);
  const [drillResult, setDrillResult] = useState<DrillthroughResult | null>(
    null,
  );

  // Order modal state
  const [orderModalAxis, setOrderModalAxis] = useState<AxisLocation | null>(
    null,
  );

  // Top/Bottom N modal state
  const [topBottom, setTopBottom] = useState<{
    axis: AxisLocation;
    variant: TopBottomVariant;
  } | null>(null);

  // Drill breadcrumbs (reset only when the cube changes or a preset replaces the query)
  const [trail, setTrail] = useState<DrillStep[]>([]);
  const [pendingAcross, setPendingAcross] = useState<{
    cell: DrillCell;
    levelName: string;
    action: Extract<DrillAction, { kind: 'across' }>;
  } | null>(null);

  // Time bar: kept per cube unique name, outside the query reset path
  const [timeByCube, setTimeByCube] = useState<Record<string, TimeBarValue>>({});
  const timeRef = useRef(timeByCube);
  timeRef.current = timeByCube;
  const nonEmptyRef = useRef(true);
  nonEmptyRef.current = nonEmpty;

  // Presets: client-side min inscripciones filter and "pick a member, then run" flow
  const [minFilter, setMinFilter] = useState<{ measure: string; min: number } | null>(null);
  const runAfterMemberApply = useRef(false);

  // Filter modal state
  const [filterModalAxis, setFilterModalAxis] = useState<AxisLocation | null>(
    null,
  );

  // Member selection modal state
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [memberModalConfig, setMemberModalConfig] = useState<{
    dimensionUniqueName: string;
    hierarchyUniqueName: string;
    levelUniqueName?: string;
    caption: string;
  } | null>(null);
  const [levelMembers, setLevelMembers] = useState<MemberOption[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);
  // Members seen so far (search results replace the list, selections must keep names).
  const membersRequestId = useRef(0);
  const [membersLimit, setMembersLimit] = useState<number | undefined>();
  const knownMembers = useRef(new Map<string, MemberOption>());

  const [restoreParsed, setRestoreParsed] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    query: ThinQuery;
    viewMode: 'table' | 'chart';
    chartType?: string;
  } | null>(null);
  const [urlStateReady, setUrlStateReady] = useState(false);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('q');
    const restored = token ? deserializeQueryFromHash(token) : null;
    if (restored && isRestorableQuery(restored.query)) {
      setPendingRestore({
        query: restored.query,
        viewMode: restored.view.viewMode === 'chart' ? 'chart' : 'table',
        chartType: CHART_TYPES.some(
          (type) => type.id === restored.view.chartType,
        )
          ? restored.view.chartType
          : undefined,
      });
    }
    setRestoreParsed(true);
  }, []);

  useEffect(() => {
    if (!user?.username) return;
    let active = true;
    setLoadingConnections(true);
    setConnectionError(null);
    void listOlapConnections(user.username)
      .then((items) => {
        if (active) setConnections(items);
      })
      .catch((cause: unknown) => {
        if (active)
          setConnectionError(
            cause instanceof Error
              ? cause.message
              : 'No se pudieron cargar las conexiones OLAP.',
          );
      })
      .finally(() => {
        if (active) setLoadingConnections(false);
      });
    return () => {
      active = false;
    };
  }, [connectionAttempt, user?.username]);

  useEffect(() => {
    if (
      !restoreParsed ||
      loadingConnections ||
      connectionError ||
      !pendingRestore ||
      cube
    )
      return;
    const restoredCube = connections
      .flatMap((connection) =>
        connection.catalogs.flatMap((catalog) =>
          catalog.schemas.flatMap((schema) => schema.cubes),
        ),
      )
      .find(
        (candidate) =>
          candidate.uniqueName === pendingRestore.query.cube.uniqueName,
      );
    if (restoredCube) {
      setCube(restoredCube);
      setResultView(pendingRestore.viewMode);
      if (pendingRestore.chartType) setChartType(pendingRestore.chartType);
    } else {
      setConnectionError(
        'El cubo del enlace no está disponible para tu sesión.',
      );
      setPendingRestore(null);
      setUrlStateReady(true);
    }
  }, [
    connectionError,
    connections,
    cube,
    loadingConnections,
    pendingRestore,
    restoreParsed,
  ]);

  useEffect(() => {
    runRequestId.current++;
    setRunning(false);
    setTrail([]);
    setPendingAcross(null);
    setMinFilter(null);
    if (!cube || !user?.username) {
      setMetadata({ dimensions: [], measures: [] });
      setQuery(null);
      setResult(null);
      return;
    }
    let active = true;
    setLoadingMetadata(true);
    setMetadataError(null);
    setError(null);
    setResult(null);
    void getCubeMetadata(user.username, cube)
      .then((value) => {
        if (active) {
          setMetadata(value);
          const restored = pendingRestore;
          if (
            restored &&
            restored.query.cube.uniqueName === cube.uniqueName &&
            isRestorableQuery(restored.query)
          ) {
            setQuery({ ...restored.query, cube });
            setResultView(restored.viewMode);
            if (restored.chartType) setChartType(restored.chartType);
          } else {
            const initialQ = newQuery(cube);
            if (initialQ.queryModel) {
              initialQ.queryModel.axes.COLUMNS.nonEmpty = nonEmptyRef.current;
              initialQ.queryModel.axes.ROWS.nonEmpty = nonEmptyRef.current;
            }
            // The time bar survives query replacement within the same cube.
            const time = timeRef.current[cube.uniqueName];
            setQuery(
              time ? applyTimeSelection(initialQ, value, time.selection) : initialQ,
            );
          }
          setUrlStateReady(true);
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setMetadataError(
            cause instanceof Error
              ? cause.message
              : 'No se pudieron cargar las dimensiones del cubo.',
          );
      })
      .finally(() => {
        if (active) setLoadingMetadata(false);
      });
    return () => {
      active = false;
    };
  }, [cube, metadataAttempt, pendingRestore, user?.username]);

  useEffect(() => {
    if (!urlStateReady || !query) return;
    const url = new URL(window.location.href);
    url.searchParams.set(
      'q',
      serializeQueryToHash(query, { viewMode: resultView, chartType }),
    );
    window.history.replaceState(
      null,
      '',
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [chartType, query, resultView, urlStateReady]);

  const axes = useMemo(() => queryToAxes(query), [query]);

  const displayConnections = useMemo(
    () =>
      connections.map((connection) => ({
        ...connection,
        catalogs: connection.catalogs.map((catalog) => ({
          ...catalog,
          schemas: catalog.schemas.map((schema) => ({
            ...schema,
            cubes: schema.cubes.map((item) =>
              isUatfCube(item)
                ? { ...item, caption: academicLabel(item.caption || item.name) }
                : item,
            ),
          })),
        })),
      })),
    [connections],
  );

  const displayMetadata = useMemo(() => {
    if (!isUatfCube(cube)) return metadata;
    return {
      dimensions: metadata.dimensions.map((dimension) => ({
        ...dimension,
        caption: academicLabel(dimension.caption || dimension.name),
        hierarchies: dimension.hierarchies.map((hierarchy) => ({
          ...hierarchy,
          caption: academicLabel(hierarchy.caption || hierarchy.name),
          levels: hierarchy.levels?.map((level) => ({
            ...level,
            caption: academicLabel(level.caption || level.name),
          })),
        })),
      })),
      measures: metadata.measures.map((measure) => ({
        ...measure,
        caption: academicLabel(measure.caption || measure.name),
      })),
    };
  }, [cube, metadata]);

  const visibleResult = useMemo(
    () =>
      minFilter ? applyMinFilter(result, minFilter.measure, minFilter.min) : result,
    [minFilter, result],
  );

  const displayResult = useMemo(() => {
    if (!visibleResult || !isUatfCube(cube)) return visibleResult;
    return {
      ...visibleResult,
      cellset: visibleResult.cellset.map((row) =>
        row.map((cell) => {
          const value = cell.value;
          if (
            !value ||
            (cell.type !== 'COLUMN_HEADER' &&
              cell.type !== 'ROW_HEADER' &&
              cell.type !== 'ROW_HEADER_HEADER')
          )
            return cell;
          if (
            cell.type === 'ROW_HEADER' &&
            value !== '(All)' &&
            !value.startsWith('All By ')
          )
            return cell;
          return { ...cell, value: academicLabel(value) };
        }),
      ),
    };
  }, [cube, visibleResult]);

  const addItem = useCallback(
    (item: OlapQueryItem, axis: 'COLUMNS' | 'ROWS' | 'FILTER') => {
      if (!query?.queryModel || !cube) return;
      const next = structuredClone(query);
      const model = next.queryModel;
      if (!model) return;
      if (item.kind === 'measure') {
        const measure = metadata.measures.find(
          (candidate) => candidate.uniqueName === item.id,
        );
        if (
          !measure ||
          model.details.measures.some(
            (current) => current.uniqueName === measure.uniqueName,
          )
        )
          return;
        model.details.measures.push({
          name: measure.name,
          uniqueName: measure.uniqueName,
          caption: measure.caption || measure.name,
          type: 'EXACT',
        });
      } else {
        const dimension = metadata.dimensions.find(
          (candidate) => candidate.uniqueName === item.dimensionUniqueName,
        );
        const hierarchy = dimension?.hierarchies.find(
          (candidate) => candidate.uniqueName === item.hierarchyUniqueName,
        );
        if (!dimension || !hierarchy) return;
        const level = item.levelUniqueName
          ? hierarchy.levels?.find(
              (candidate) => candidate.uniqueName === item.levelUniqueName,
            )
          : hierarchy.levels?.[0];
        const levelName = level?.name;
        if (!levelName) return;
        const target = model.axes[axis].hierarchies;
        const existing = target.find(
          (candidate) => candidate.name === hierarchy.uniqueName,
        );
        if (existing) existing.levels[levelName] = { name: levelName };
        else
          target.push({
            name: hierarchy.uniqueName,
            caption: hierarchy.caption || hierarchy.name,
            dimension: dimension.name,
            levels: { [levelName]: { name: levelName } },
            cmembers: {},
          });
      }
      setQuery(next);
    },
    [cube, metadata, query],
  );

  const removeItem = useCallback(
    (item: OlapQueryItem, axis: AxisLocation) => {
      if (!query?.queryModel) return;
      const next = structuredClone(query);
      const model = next.queryModel;
      if (!model) return;
      if (item.kind === 'measure') {
        model.details.measures = model.details.measures.filter(
          (measure) => measure.uniqueName !== item.id,
        );
      } else {
        model.axes[axis].hierarchies = model.axes[axis].hierarchies.filter(
          (hierarchy) => hierarchy.name !== item.hierarchyUniqueName,
        );
      }
      setQuery(next);
    },
    [query],
  );

  const moveItem = useCallback(
    (item: OlapQueryItem, from: AxisLocation, to: AxisLocation) => {
      if (!query?.queryModel || from === to || item.kind === 'measure') return;
      const next = structuredClone(query);
      const model = next.queryModel;
      if (!model) return;
      const source = model.axes[from].hierarchies;
      const index = source.findIndex(
        (hierarchy) => hierarchy.name === item.hierarchyUniqueName,
      );
      if (index < 0) return;
      const [hierarchy] = source.splice(index, 1);
      if (!hierarchy) return;
      model.axes[to].hierarchies.push(hierarchy);
      setQuery(next);
    },
    [query],
  );

  const clearAxis = useCallback(
    (axis: AxisLocation) => {
      if (!query?.queryModel) return;
      const next = structuredClone(query);
      next.queryModel!.axes[axis].hierarchies = [];
      if (axis === 'COLUMNS') next.queryModel!.details.measures = [];
      setQuery(next);
    },
    [query],
  );

  const swapAxes = useCallback(() => {
    if (!query?.queryModel) return;
    const next = {
      ...structuredClone(query),
      queryModel: structuredClone(query.queryModel),
    };
    const colHierarchies = next.queryModel.axes.COLUMNS.hierarchies;
    const rowHierarchies = next.queryModel.axes.ROWS.hierarchies;
    next.queryModel.axes.COLUMNS.hierarchies = rowHierarchies;
    next.queryModel.axes.ROWS.hierarchies = colHierarchies;
    setQuery(next);
  }, [query]);

  const toggleNonEmpty = useCallback(
    (value: boolean) => {
      setNonEmpty(value);
      if (!query?.queryModel) return;
      const next = {
        ...structuredClone(query),
        queryModel: structuredClone(query.queryModel),
      };
      next.queryModel.axes.COLUMNS.nonEmpty = value;
      next.queryModel.axes.ROWS.nonEmpty = value;
      setQuery(next);
    },
    [query],
  );

  // Only the latest execution may update result/running/error (stale guard).
  const runQuery = async (target: ThinQuery | null = query) => {
    if (!target) return;
    const requestId = ++runRequestId.current;
    setRunning(true);
    setError(null);
    try {
      const response = await executeQuery(target);
      if (requestId !== runRequestId.current) return;
      if (response.error) throw new Error(response.error);
      setResult(response);
    } catch (cause) {
      if (requestId !== runRequestId.current) return;
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo ejecutar la consulta.',
      );
      setResult(null);
    } finally {
      if (requestId === runRequestId.current) setRunning(false);
    }
  };

  // Drillthrough execution
  const handleDrillthrough = async (cell: CellEntry, position?: string) => {
    const targetQueryName = result?.query?.name || query?.name;
    if (!targetQueryName) return;
    setDrillLoading(true);
    setDrillOpen(true);
    try {
      const pos = position || cell.properties?.position;
      const drillResponse = await drillthrough(targetQueryName, {
        position: pos,
        maxRows: 500,
      });
      if (drillResponse.error) throw new Error(drillResponse.error);

      const cellRows = drillResponse.cellset ?? [];
      if (cellRows.length === 0) {
        setDrillResult({ columns: [], rows: [] });
      } else {
        const columns = cellRows[0].map((c) => c.value || 'Columna');
        const rows = cellRows.slice(1).map((r) => r.map((c) => c.value));
        setDrillResult({
          columns,
          rows,
          runtimeMs: drillResponse.runtime,
        });
      }
    } catch (err) {
      setDrillResult({
        columns: [],
        rows: [],
        error:
          err instanceof Error ? err.message : 'Error en consulta de detalle',
      });
    } finally {
      setDrillLoading(false);
    }
  };

  // MDX Modal handler
  const handleOpenMdxModal = async () => {
    if (!query) return;
    try {
      const mdx = await getQueryMdx(query.name);
      setActiveMdx(mdx || query.mdx || '/* MDX no disponible */');
      setMdxModalOpen(true);
    } catch {
      setActiveMdx(query.mdx || '/* Error al obtener MDX */');
      setMdxModalOpen(true);
    }
  };

  // Member selection modal handler
  const handleOpenMemberFilter = async (
    dimensionUniqueName: string,
    hierarchyUniqueName: string,
    levelUniqueName?: string,
    caption?: string,
  ) => {
    if (!cube || !user?.username) return;
    setMemberModalConfig({
      dimensionUniqueName,
      hierarchyUniqueName,
      levelUniqueName,
      caption: caption || hierarchyUniqueName,
    });
    setMemberModalOpen(true);
    setLevelMembers([]);
    knownMembers.current = new Map();
    await fetchMembers(
      { dimensionUniqueName, hierarchyUniqueName, levelUniqueName },
      '',
    );
  };

  // Only the latest request may update members/loading/error (stale guard).
  const fetchMembers = async (
    target: {
      dimensionUniqueName: string;
      hierarchyUniqueName: string;
      levelUniqueName?: string;
    },
    q: string,
  ) => {
    if (!cube || !user?.username) return;
    const requestId = ++membersRequestId.current;
    setMembersLoading(true);
    setMembersError(null);
    try {
      const { dimension, hierarchy, level } = resolveLevel(metadata, target);
      if (!dimension || !hierarchy || !level) {
        setLevelMembers([]);
        return;
      }
      const limit = q ? MEMBER_SEARCH_LIMIT : MEMBER_LIST_LIMIT;
      const fetched = await getLevelMembers(
        user.username,
        cube,
        dimension.name,
        hierarchy.name,
        level.name,
        q ? { q, limit } : { limit },
      );
      if (requestId !== membersRequestId.current) return;
      const mapped = fetched.map((f) => ({
        name: f.name,
        uniqueName: f.uniqueName,
        caption: f.caption || f.name,
      }));
      for (const member of mapped)
        knownMembers.current.set(member.uniqueName, member);
      setMembersLimit(limit);
      setLevelMembers(mapped);
    } catch (cause) {
      if (requestId !== membersRequestId.current) return;
      setMembersError(membersErrorMessage(cause));
    } finally {
      if (requestId === membersRequestId.current) setMembersLoading(false);
    }
  };

  const handleSearchMembers = async (q: string) => {
    if (!memberModalConfig) return;
    await fetchMembers(memberModalConfig, q);
  };

  const handleApplyMemberSelection = (
    selected: string[],
    selectionType: 'INCLUSION' | 'EXCLUSION',
  ) => {
    if (!query?.queryModel || !memberModalConfig) return;
    const next = applyMemberSelection(
      query,
      metadata,
      memberModalConfig,
      selected.map((uniqueName) => {
        const known = knownMembers.current.get(uniqueName);
        return known
          ? { uniqueName, name: known.name, caption: known.caption }
          : { uniqueName };
      }),
      selectionType,
    );
    if (next) {
      setQuery(next);
      if (runAfterMemberApply.current) void runQuery(next);
    }
    runAfterMemberApply.current = false;
    setMemberModalOpen(false);
  };

  // --- Time bar -----------------------------------------------------------
  const timeBarValue =
    (cube && timeByCube[cube.uniqueName]) || EMPTY_TIME_BAR;

  const loadTimeMembers = useCallback(
    async (levelName: string): Promise<SelectedMember[]> => {
      if (!cube || !user?.username) return [];
      const dimension = metadata.dimensions.find((d) =>
        d.hierarchies.some((h) => h.uniqueName === TIME_HIERARCHY),
      );
      const hierarchy = dimension?.hierarchies.find(
        (h) => h.uniqueName === TIME_HIERARCHY,
      );
      if (!dimension || !hierarchy) return [];
      const fetched = await getLevelMembers(
        user.username,
        cube,
        dimension.name,
        hierarchy.name,
        levelName,
        { limit: MEMBER_LIST_LIMIT },
      );
      return fetched.map((member) => ({
        name: member.name,
        uniqueName: member.uniqueName,
        caption: member.caption || member.name,
      }));
    },
    [cube, metadata, user?.username],
  );

  const withTime = useCallback(
    (target: ThinQuery, time: TimeSelection, replace = false) =>
      applyTimeSelection(
        replace ? clearTimeSelection(target) : target,
        metadata,
        time,
      ),
    [metadata],
  );

  const handleTimeChange = (value: TimeBarValue) => {
    if (!cube) return;
    setTimeByCube((current) => ({ ...current, [cube.uniqueName]: value }));
    if (!query) return;
    const next = withTime(query, value.selection, true);
    setQuery(next);
    if (result && next.queryModel?.details.measures.length) void runQuery(next);
  };

  // --- Drill by clicking --------------------------------------------------
  const toDrillCell = (cell: CellEntry): DrillCell | null => {
    const properties = cell.properties;
    if (!properties?.uniquename || !properties.hierarchy || !properties.level)
      return null;
    return {
      uniqueName: properties.uniquename,
      hierarchy: properties.hierarchy,
      level: properties.level,
      caption: cell.value,
    };
  };

  const getMemberState = (cell: CellEntry) => {
    const drillCell = toDrillCell(cell);
    if (!drillCell) return 'none' as const;
    const action = getDrillAction(query, metadata, drillCell);
    if (action.kind === 'collapse') return 'collapse' as const;
    return action.kind === 'none' ? ('none' as const) : ('expand' as const);
  };

  const pushStep = (next: ThinQuery, step: DrillStep) => {
    setTrail((current) => [
      ...(current.length ? current : [{ label: 'Inicio', query: query as ThinQuery }]),
      { ...step, query: next },
    ]);
  };

  const handleMemberClick = (cell: CellEntry) => {
    const drillCell = toDrillCell(cell);
    if (!query || !drillCell || running) return;
    const levelName = findLevelName(metadata, drillCell.hierarchy, drillCell.level);
    if (!levelName) return;
    const action = getDrillAction(query, metadata, drillCell);
    const member: SelectedMember = {
      uniqueName: drillCell.uniqueName,
      name: drillCell.caption,
      caption: drillCell.caption,
    };
    setPendingAcross(null);
    if (action.kind === 'expand') {
      const next = drillDownMember(query, metadata, drillCell.hierarchy, member, levelName);
      if (!next) return;
      pushStep(next, {
        label: drillCell.caption ?? drillCell.uniqueName,
        query: next,
        hierarchy: drillCell.hierarchy,
        level: levelName,
      });
      setQuery(next);
      void runQuery(next);
    } else if (action.kind === 'collapse') {
      const next = drillUp(query, metadata, drillCell.hierarchy, levelName);
      if (!next) return;
      setTrail((current) => {
        const index = current.findIndex(
          (step) => step.hierarchy === drillCell.hierarchy && step.level === levelName,
        );
        const kept = index < 0 ? current : current.slice(0, index);
        return kept.length > 1 ? kept : [];
      });
      setQuery(next);
      void runQuery(next);
    } else if (action.kind === 'across') {
      setPendingAcross({ cell: drillCell, levelName, action });
    }
  };

  const confirmDrillAcross = () => {
    if (!query || !pendingAcross) return;
    const { cell, levelName, action } = pendingAcross;
    const next = drillAcross(
      query,
      metadata,
      {
        hierarchyUniqueName: cell.hierarchy,
        levelName,
        member: { uniqueName: cell.uniqueName, name: cell.caption, caption: cell.caption },
      },
      action.hierarchyUniqueName,
    );
    setPendingAcross(null);
    if (!next) return;
    pushStep(next, {
      label: action.caption + ' de ' + (cell.caption ?? cell.uniqueName),
      query: next,
    });
    setQuery(next);
    void runQuery(next);
  };

  const goToStep = (index: number) => {
    const step = trail[index];
    if (!step || !cube) return;
    const time = timeByCube[cube.uniqueName];
    let next = structuredClone(step.query);
    if (next.queryModel) {
      next.queryModel.axes.COLUMNS.nonEmpty = nonEmpty;
      next.queryModel.axes.ROWS.nonEmpty = nonEmpty;
    }
    if (time) next = withTime(next, time.selection, true);
    setTrail(index === 0 ? [] : trail.slice(0, index + 1));
    setPendingAcross(null);
    setQuery(next);
    void runQuery(next);
  };

  // --- Presets ------------------------------------------------------------
  const presets = useMemo(
    () => (cube ? listPresets(metadata, role) : []),
    [cube, metadata, role],
  );

  const applyPreset = (id: OlapPresetId) => {
    if (!cube) return;
    const built = buildPreset(id, cube, metadata, role, {
      minInscripciones: minFilter?.min ?? DEFAULT_MIN_INSCRIPCIONES,
    });
    if (!built.ok) {
      setError(built.reason);
      return;
    }
    let next = built.query;
    if (next.queryModel) {
      next.queryModel.axes.COLUMNS.nonEmpty = nonEmpty;
      next.queryModel.axes.ROWS.nonEmpty = nonEmpty;
    }
    const time = timeByCube[cube.uniqueName];
    if (time) next = withTime(next, time.selection);
    setTrail([]);
    setPendingAcross(null);
    setMinFilter(built.minFilter ?? null);
    setResult(null);
    setError(null);
    setQuery(next);
    if (built.pickMember) {
      runAfterMemberApply.current = true;
      onOpenExplorerFilter?.();
      void handleOpenMemberFilter(
        built.pickMember.dimensionUniqueName,
        built.pickMember.hierarchyUniqueName,
        built.pickMember.levelUniqueName,
        built.pickMember.caption,
      );
    } else {
      void runQuery(next);
    }
  };

  // --- Top / Bottom N -----------------------------------------------------
  const saveTopBottom = (expression: string) => {
    if (!topBottom || !query?.queryModel) return;
    const parsed = parseTopBottomExpression(expression);
    if (!parsed) return;
    const next = structuredClone(query);
    const model = next.queryModel;
    if (!model) return;
    const measure = metadata.measures.find(
      (candidate) => candidate.uniqueName === parsed.measure,
    );
    // Portal users may only rank by a real measure of the cube; the BFF validates it again.
    if (!measure && !isOlapAdmin) return;
    if (
      measure &&
      !model.details.measures.some((m) => m.uniqueName === measure.uniqueName)
    ) {
      model.details.measures.push({
        name: measure.name,
        uniqueName: measure.uniqueName,
        caption: measure.caption || measure.name,
        type: 'EXACT',
      });
    }
    model.axes[topBottom.axis].filters = [
      buildTopBottomFilter(
        topBottom.variant === 'top' ? 'TopCount' : 'BottomCount',
        parsed.count,
        parsed.measure,
        isOlapAdmin,
      ),
    ] as typeof model.axes.ROWS.filters;
    setQuery(next);
    setTopBottom(null);
    void runQuery(next);
  };

  const currentMemberSelection = memberModalConfig
    ? getLevelSelection(query, metadata, memberModalConfig)
    : null;

  // CSV export
  const handleExportCsv = () => {
    if (!displayResult?.cellset || displayResult.cellset.length === 0) return;
    const lines = displayResult.cellset.map((row) =>
      row
        .map((cell) => {
          const val = neutralizeCsvCell(cell.value ?? '').replace(/"/g, '""');
          return `"${val}"`;
        })
        .join(','),
    );
    const csvContent = `\uFEFF${lines.join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `saiku-analisis-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const projection = useMemo(
    () => (displayResult ? projectCellset(displayResult) : null),
    [displayResult],
  );
  const selectCube = useCallback(
    (selectedCube: SaikuCube) => {
      setCube(selectedCube);
      if (selectedCube.uniqueName !== pendingRestore?.query.cube.uniqueName) {
        setPendingRestore(null);
      }
    },
    [pendingRestore],
  );

  const measureOptions: OlapMeasureOption[] = useMemo(
    () =>
      metadata.measures.map((m) => ({
        name: m.name,
        uniqueName: m.uniqueName,
        caption: isUatfCube(cube)
          ? academicLabel(m.caption || m.name)
          : m.caption || m.name,
      })),
    [cube, metadata.measures],
  );
  const selectedHierarchy = displayMetadata.dimensions
    .find(
      (dimension) =>
        dimension.uniqueName === memberModalConfig?.dimensionUniqueName,
    )
    ?.hierarchies.find(
      (hierarchy) =>
        hierarchy.uniqueName === memberModalConfig?.hierarchyUniqueName,
    );
  const selectedLevel =
    selectedHierarchy?.levels?.find(
      (level) => level.uniqueName === memberModalConfig?.levelUniqueName,
    ) ?? selectedHierarchy?.levels?.[0];

  return (
    <Container
      className="flex min-h-[calc(100vh-4rem)] flex-col"
      aria-labelledby="olap-workspace-heading"
    >
      {/* Main Studio layout */}
      <div className={embedded ? 'min-w-0 flex-1' : 'grid min-w-0 flex-1 lg:grid-cols-[minmax(17rem,20rem)_minmax(0,1fr)]'}>
        {/* Left: Dimensions and Measures */}
        {(() => {
          const explorer = <aside
          aria-label="Explorador de cubos"
          className={embedded ? 'min-w-0 px-2 pb-4 pt-4' : 'min-w-0 border-b border-border bg-card p-4 lg:sticky lg:top-0 lg:max-h-[calc(100vh-4rem)] lg:overflow-y-auto lg:border-b-0 lg:border-r'}
        >
          <CubePicker
            connections={displayConnections}
            onCubeChange={selectCube}
            loading={loadingConnections}
            error={connectionError ?? undefined}
            selectedCubeUniqueName={cube?.uniqueName}
          />
          {cube && hasTimeHierarchy(metadata) && (
            <div className="mt-4">
              <OlapTimeBar
                key={cube.uniqueName}
                value={timeBarValue}
                onChange={handleTimeChange}
                loadMembers={loadTimeMembers}
              />
            </div>
          )}
          {cube ? (
            <div className="mt-5 border-t border-border pt-5">
              <DimensionList
                dimensions={displayMetadata.dimensions}
                measures={displayMetadata.measures}
                loading={loadingMetadata}
                error={metadataError ?? undefined}
                onAddItem={addItem}
                onOpenMemberFilter={(...args) => {
                  onOpenExplorerFilter?.();
                  handleOpenMemberFilter(...args);
                }}
              />
              {metadataError && (
                <Button
                  className="mt-3"
                  variant="outline"
                  size="sm"
                  onClick={() => setMetadataAttempt((value) => value + 1)}
                  disabled={loadingMetadata}
                >
                  <RefreshCw aria-hidden="true" className="size-4" /> Reintentar
                  metadatos
                </Button>
              )}
            </div>
          ) : (
            <p className="mt-6 text-sm leading-6 text-muted-foreground">
              Selecciona un cubo para explorar sus medidas y dimensiones.
            </p>
          )}
        </aside>;
          return renderExplorer ? renderExplorer(explorer) : explorer;
        })()}

        {/* Right: Query Canvas and Results */}
        <section
          className="min-w-0 space-y-4 p-4 sm:p-6"
          aria-label="Área de consulta"
        >
          <header className="-mx-4 -mt-4 border-b border-border bg-card sm:-mx-6 sm:-mt-6">
            <div className="border-b border-border px-4 sm:px-6">
              <h1
                id="olap-workspace-heading"
                className="inline-flex min-h-10 items-center border-b-2 border-primary px-1 text-sm font-semibold text-foreground"
              >
                Consulta OLAP
              </h1>
            </div>
            <div className="flex min-h-12 flex-wrap items-center gap-2 px-4 py-2 sm:px-6">
              {onOpenExplorer && (
                <Button type="button" variant="outline" size="sm" onClick={onOpenExplorer}>
                  Explorar cubos
                </Button>
              )}
              <Button
                onClick={() => void runQuery()}
                disabled={
                  !query?.queryModel?.details.measures.length ||
                  running ||
                  loadingMetadata
                }
                className="min-h-9 gap-2"
                size="sm"
              >
                <Play aria-hidden="true" className="size-4 fill-current" />
                {running ? 'Ejecutando…' : 'Ejecutar consulta'}
              </Button>
              {cube && presets.length > 0 && (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <LayoutTemplate aria-hidden="true" className="size-4" />
                  <Select
                    aria-label="Plantillas"
                    value=""
                    onChange={(event) => {
                      if (event.target.value)
                        applyPreset(event.target.value as OlapPresetId);
                    }}
                    disabled={loadingMetadata}
                    className="h-9 w-64 py-0 pl-2 text-xs"
                  >
                    <option value="">Plantillas…</option>
                    {presets.map((preset) => (
                      <option
                        key={preset.id}
                        value={preset.id}
                        disabled={Boolean(preset.disabledReason)}
                        title={preset.disabledReason ?? preset.description}
                      >
                        {preset.disabledReason
                          ? preset.title + ' (no disponible: ' + preset.disabledReason + ')'
                          : preset.title}
                      </option>
                    ))}
                  </Select>
                </label>
              )}
              {query && isOlapAdmin && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleOpenMdxModal}
                  className="min-h-9 gap-2"
                >
                  <Code2 aria-hidden="true" className="size-4" />
                  Ver MDX
                </Button>
              )}
              <span className="ml-auto hidden text-xs text-muted-foreground sm:block">
                {cube
                  ? isUatfCube(cube)
                    ? academicLabel(cube.caption || cube.name)
                    : cube.caption || cube.name
                  : 'Selecciona un cubo para comenzar'}
              </span>
            </div>
          </header>
          {error && cube && (
            <div
              className="mx-4 mt-4 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
              role="alert"
            >
              <AlertCircle
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              <span className="min-w-0 flex-1">{error}</span>
              {result === null && !running && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void runQuery()}
                >
                  <RefreshCw aria-hidden="true" className="size-4" /> Reintentar
                </Button>
              )}
            </div>
          )}

          {connectionError && (
            <div
              role="alert"
              className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            >
              <span>{connectionError}</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConnectionAttempt((value) => value + 1)}
                disabled={loadingConnections}
              >
                <RefreshCw aria-hidden="true" className="size-4" /> Reintentar
                conexiones
              </Button>
            </div>
          )}

          {query && (
            <div className="border-b border-border pb-4">
              <QueryCanvas
                axes={axes}
                onRemoveItem={removeItem}
                onMoveItem={moveItem}
                onClearAxis={clearAxis}
                onSwapAxes={swapAxes}
                nonEmpty={nonEmpty}
                onToggleNonEmpty={toggleNonEmpty}
                onOpenOrderModal={(axis) => setOrderModalAxis(axis)}
                onOpenLimitModal={(axis) => setTopBottom({ axis, variant: 'top' })}
                onOpenFilterModal={
                  isOlapAdmin ? (axis) => setFilterModalAxis(axis) : undefined
                }
              />
            </div>
          )}

          {!cube && !loadingConnections && !connectionError && (
            <div
              className="grid min-h-80 place-items-center rounded-md border border-dashed border-border p-6 text-center"
              role="status"
            >
              <div className="max-w-sm space-y-2">
                <p className="text-sm font-semibold text-foreground">
                  Ningún cubo seleccionado
                </p>
                <p className="text-sm leading-6 text-muted-foreground">
                  Selecciona un cubo en el panel lateral para comenzar una
                  consulta.
                </p>
              </div>
            </div>
          )}
          {/* Results Container */}
          {cube && (
            <div className="min-h-80 bg-background p-1">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
                <div>
                  <h2 className="font-semibold text-foreground text-base">
                    Resultados
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {result
                      ? `${result.height ?? result.cellset.length} filas · ${result.runtime ?? 0} ms`
                      : 'Ejecuta la consulta para inspeccionar los datos.'}
                  </p>
                </div>

                {result && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant={resultView === 'table' ? 'secondary' : 'outline'}
                      size="sm"
                      onClick={() => setResultView('table')}
                      className="h-8 gap-1.5 text-xs"
                    >
                      <Table2 aria-hidden="true" className="size-3.5" />
                      <span>Tabla</span>
                    </Button>
                    <Button
                      variant={resultView === 'chart' ? 'secondary' : 'outline'}
                      size="sm"
                      onClick={() => setResultView('chart')}
                      className="h-8 gap-1.5 text-xs"
                    >
                      <Sparkles aria-hidden="true" className="size-3.5" />
                      <span>Gráfico</span>
                    </Button>

                    {resultView === 'chart' && (
                      <Select
                        aria-label="Tipo de gráfico"
                        value={chartType}
                        onChange={(event) => setChartType(event.target.value)}
                        className="h-8 w-44 py-0 pl-2 text-xs"
                      >
                        {[
                          'Bars',
                          'Lines',
                          'Proportional',
                          'Matrix',
                          'Points',
                          'Geo',
                        ].map((grp) => (
                          <optgroup key={grp} label={chartLabel(grp)}>
                            {CHART_TYPES.filter((t) => t.group === grp).map(
                              (type) => (
                                <option key={type.id} value={type.id}>
                                  {chartLabel(type.label)}
                                </option>
                              ),
                            )}
                          </optgroup>
                        ))}
                      </Select>
                    )}

                    {canExport && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleExportCsv}
                        className="h-8 gap-1.5 text-xs"
                        title="Exportar a CSV"
                      >
                        <Download className="size-3.5" aria-hidden="true" />
                        <span>CSV</span>
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {minFilter && (
                <label className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">
                  Mínimo de inscripciones
                  <input
                    type="number"
                    min={0}
                    aria-label="Mínimo de inscripciones"
                    value={minFilter.min}
                    onChange={(event) =>
                      setMinFilter({
                        measure: minFilter.measure,
                        min: Math.max(0, Number(event.target.value) || 0),
                      })
                    }
                    className="h-8 w-24 rounded-md border border-input bg-background px-2 text-sm text-foreground"
                  />
                </label>
              )}
              {trail.length > 0 && (
                <Breadcrumb className="mb-3">
                  <BreadcrumbList>
                    {trail.map((step, index) => (
                      <BreadcrumbItem key={index + step.label}>
                        {index === trail.length - 1 ? (
                          <BreadcrumbPage>{step.label}</BreadcrumbPage>
                        ) : (
                          <BreadcrumbLink asChild>
                            <button type="button" onClick={() => goToStep(index)}>
                              {step.label}
                            </button>
                          </BreadcrumbLink>
                        )}
                        {index < trail.length - 1 && <BreadcrumbSeparator />}
                      </BreadcrumbItem>
                    ))}
                  </BreadcrumbList>
                </Breadcrumb>
              )}
              {pendingAcross && (
                <div
                  role="status"
                  className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm"
                >
                  <span>{pendingAcross.cell.caption}</span>
                  <Button size="sm" onClick={confirmDrillAcross}>
                    Ver por {pendingAcross.action.caption}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setPendingAcross(null)}
                  >
                    Cancelar
                  </Button>
                </div>
              )}
              {resultView === 'chart' && projection ? (
                <>
                  {['pie', 'donut'].includes(chartType) &&
                    projection.rowCategories.length > 12 && (
                      <p
                        role="status"
                        className="mb-4 rounded-md bg-muted px-4 py-3 text-sm leading-6 text-muted-foreground"
                      >
                        Este gráfico tiene {projection.rowCategories.length}{' '}
                        categorías y puede ser difícil de leer. Usa barras o
                        filtra los datos para compararlos mejor.
                      </p>
                    )}
                  <SaikuChart
                    chartType={
                      chartType as Parameters<typeof SaikuChart>[0]['chartType']
                    }
                    projection={projection}
                    height={460}
                    ariaLabel={`Gráfico de consulta con ${projection.rowCategories.length} categorías y ${projection.columnCategories.length} medidas`}
                  />
                </>
              ) : (
                <CellsetTable
                  result={displayResult}
                  loading={running}
                  onDrillthrough={isOlapAdmin ? handleDrillthrough : undefined}
                  onMemberClick={handleMemberClick}
                  getMemberState={getMemberState}
                />
              )}
            </div>
          )}
        </section>
      </div>

      {/* Drillthrough result dialog */}
      <DrillthroughResultModal
        open={drillOpen}
        onClose={() => setDrillOpen(false)}
        result={drillResult}
        loadingLabel={
          drillLoading ? 'Consultando registros transaccionales…' : undefined
        }
        canExport={canExport}
      />

      {/* MDX Query View Modal */}
      <MDXModal
        open={mdxModalOpen}
        onCancel={() => setMdxModalOpen(false)}
        mdx={activeMdx}
        onRun={(newMdx) => {
          setMdxModalOpen(false);
          if (query) {
            const next = structuredClone(query);
            next.type = 'MDX';
            next.mdx = newMdx;
            setQuery(next);
            void runQuery(next);
          }
        }}
      />

      {/* Order Modal */}
      {orderModalAxis && query?.queryModel && (
        <OrderModal
          open={Boolean(orderModalAxis)}
          axis={orderModalAxis}
          measures={measureOptions}
          initialMeasure={
            query.queryModel.axes[orderModalAxis].sortEvaluationLiteral || ''
          }
          initialSort={
            (query.queryModel.axes[orderModalAxis].sortOrder as SortFunction) ||
            'ASC'
          }
          onCancel={() => setOrderModalAxis(null)}
          onSave={(expression, sort) => {
            if (!query.queryModel) return;
            const model = structuredClone(query.queryModel);
            const next = {
              ...structuredClone(query),
              queryModel: model,
            };
            model.axes[orderModalAxis].sortOrder = sort;
            model.axes[orderModalAxis].sortEvaluationLiteral = expression;
            setQuery(next);
            setOrderModalAxis(null);
            void runQuery(next);
          }}
        />
      )}

      {/* Top / Bottom N Modal */}
      {topBottom && query?.queryModel && (
        <TopBottomCountModal
          open
          axis={topBottom.axis}
          // Bottom N oculto (decisión OLAP-106): Mondrian ordena los miembros vacíos al final y
          // NON EMPTY los elimina, así que "Bottom N" devolvía menos filas de las pedidas.
          variant={topBottom.variant}
          measures={measureOptions}
          initialCount={10}
          initialMeasure={query.queryModel.details.measures[0]?.uniqueName ?? ''}
          allowMdx={isOlapAdmin}
          onCancel={() => setTopBottom(null)}
          onSave={saveTopBottom}
        />
      )}

      {/* Filter Modal */}
      {filterModalAxis && query?.queryModel && (
        <FilterModal
          open={Boolean(filterModalAxis)}
          axis={filterModalAxis}
          expression={query.queryModel.axes[filterModalAxis].mdx || ''}
          onCancel={() => setFilterModalAxis(null)}
          onSave={(expr) => {
            if (!query.queryModel) return;
            const model = structuredClone(query.queryModel);
            const next = {
              ...structuredClone(query),
              queryModel: model,
            };
            model.axes[filterModalAxis].mdx = expr;
            setQuery(next);
            setFilterModalAxis(null);
            void runQuery(next);
          }}
        />
      )}

      {/* Member Selection Modal */}
      {memberModalConfig && (
        <MemberSelectionModal
          open={memberModalOpen}
          onCancel={() => {
            runAfterMemberApply.current = false;
            setMemberModalOpen(false);
          }}
          dimensionCaption={memberModalConfig.caption}
          hierarchyCaption={
            selectedHierarchy?.caption ?? memberModalConfig.hierarchyUniqueName
          }
          levelCaption={selectedLevel?.caption}
          members={levelMembers}
          loading={membersLoading}
          error={membersError ?? undefined}
          onSearch={(q) => void handleSearchMembers(q)}
          truncatedAt={membersLimit}
          initialSelected={currentMemberSelection?.uniqueNames}
          initialSelectionType={currentMemberSelection?.type}
          onApply={handleApplyMemberSelection}
        />
      )}
    </Container>
  );
}

/** A formatted number with a sign (`-12.5`, `+1,234`, `-3.5%`) cannot run as a formula. */
const SIGNED_NUMBER = /^[+-]\d[\d.,]*%?$/;

function neutralizeCsvCell(value: string): string {
  return SIGNED_NUMBER.test(value) ? value : neutralizeFormula(value);
}

const MEMBER_LIST_LIMIT = 500;
const MEMBER_SEARCH_LIMIT = 200;

function membersErrorMessage(cause: unknown): string {
  return cause instanceof Error && cause.message
    ? `No se pudieron cargar los miembros: ${cause.message}`
    : 'No se pudieron cargar los miembros del nivel.';
}

function queryToAxes(query: ThinQuery | null): OlapQueryAxes {
  const axes: OlapQueryAxes = { FILTER: [], COLUMNS: [], ROWS: [], PAGES: [] };
  if (!query?.queryModel) return axes;
  for (const axis of Object.keys(axes) as AxisLocation[]) {
    axes[axis] = query.queryModel.axes[axis].hierarchies.map((hierarchy) => ({
      id: hierarchy.name,
      label: isUatfCube(query.cube)
        ? academicLabel(hierarchy.caption || hierarchy.name)
        : hierarchy.caption || hierarchy.name,
      kind: 'hierarchy' as const,
      dimensionUniqueName: hierarchy.dimension,
      hierarchyUniqueName: hierarchy.name,
    }));
  }
  axes.COLUMNS = [
    ...query.queryModel.details.measures.map((measure) => ({
      id: measure.uniqueName,
      label: isUatfCube(query.cube)
        ? academicLabel(measure.caption || measure.name)
        : measure.caption || measure.name,
      kind: 'measure' as const,
    })),
    ...axes.COLUMNS,
  ];
  return axes;
}

function projectCellset(result: QueryResult) {
  const parsed = parseCellset(result);
  return {
    rowCategories: parsed.rowCategories.length
      ? parsed.rowCategories
      : parsed.dataRows.map((_, index) => String(index + 1)),
    columnCategories: parsed.columnCategories.length
      ? parsed.columnCategories
      : (parsed.dataRows[0] ?? []).map((_, index) => `Medida ${index + 1}`),
    matrix: parsed.dataRows.map((row) => row.map((cell) => toNumber(cell))),
  };
}

/** Exported for the guided-report bridge spec: what `?q=` must satisfy to be restored. */
export function isRestorableQuery(value: unknown): value is ThinQuery {
  if (!value || typeof value !== 'object') return false;
  const query = value as Partial<ThinQuery>;
  const cube = query.cube as Partial<SaikuCube> | undefined;
  const model = query.queryModel;
  const axes = model?.axes;
  return (
    query.queryType === 'OLAP' &&
    query.type === 'QUERYMODEL' &&
    typeof cube?.uniqueName === 'string' &&
    typeof cube.connection === 'string' &&
    typeof cube.catalog === 'string' &&
    typeof cube.schema === 'string' &&
    typeof cube.name === 'string' &&
    isValidAxis(axes?.COLUMNS) &&
    isValidAxis(axes?.ROWS) &&
    isValidAxis(axes?.FILTER) &&
    isValidAxis(axes?.PAGES) &&
    Array.isArray(model?.details?.measures) &&
    model.details.measures.every(
      (measure) =>
        measure &&
        typeof measure.uniqueName === 'string' &&
        typeof measure.name === 'string',
    )
  );
}

function isValidAxis(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const axis = value as { hierarchies?: unknown };
  return (
    Array.isArray(axis.hierarchies) &&
    axis.hierarchies.every((hierarchy) => {
      if (!hierarchy || typeof hierarchy !== 'object') return false;
      const candidate = hierarchy as { name?: unknown; levels?: unknown };
      return (
        typeof candidate.name === 'string' &&
        Boolean(candidate.levels) &&
        typeof candidate.levels === 'object'
      );
    })
  );
}
