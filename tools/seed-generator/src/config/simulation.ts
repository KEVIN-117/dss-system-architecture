/**
 * Parámetros de coherencia académica de la simulación (grupos, docentes,
 * cursados cruzados y arrastres). Todos son configurables por CLI.
 */
export interface SimulationOptions {
  /** Cupo máximo por grupo (paralelo); el cupo de cada (materia, gestión, periodo) se sortea entre el mínimo y este valor. */
  groupCapacity: number;
  /** Cupo mínimo sorteado por (materia, gestión, periodo). */
  groupCapacityMin: number;
  /** Tope duro de grupos que un docente atiende por (gestión, periodo). */
  maxGroupsPerTeacher: number;
  /** Carga media objetivo (grupos por docente y periodo): define el plantel activo de cada carrera. */
  targetGroupsPerTeacher: number;
  /** Fracción de cursados de materias de OTRA carrera de la misma facultad. */
  crossProgramRate: number;
  /** Fracción de grupos sin fila en dct_asignaciones (sin docente asignado; el DW los mapea a -1). */
  unassignedGroupRate: number;
  /** alm_programas.nro_max_arrastres (materias arrastradas a la vez; dato de catálogo, no tope de intentos). */
  maxArrastres: number;
  /** Tope de intentos por (alumno, materia); al agotarlos reprobando el alumno es dado de baja. */
  maxAttempts: number;
}

/** Valor de alm_programas.nro_max_arrastres emitido por SqlEmitter. */
export const NRO_MAX_ARRASTRES = 2;

export const DEFAULT_SIMULATION_OPTIONS: SimulationOptions = {
  groupCapacity: 400,
  groupCapacityMin: 30,
  maxGroupsPerTeacher: 8,
  targetGroupsPerTeacher: 3.5,
  crossProgramRate: 0.04,
  unassignedGroupRate: 0.02,
  maxArrastres: NRO_MAX_ARRASTRES,
  maxAttempts: 6,
};

export function resolveSimulationOptions(partial: Partial<SimulationOptions> = {}): SimulationOptions {
  const o = { ...DEFAULT_SIMULATION_OPTIONS, ...partial };
  if (!Number.isInteger(o.groupCapacity) || o.groupCapacity < 1) throw new Error('--group-capacity debe ser un entero >= 1');
  if (!Number.isInteger(o.groupCapacityMin) || o.groupCapacityMin < 1 || o.groupCapacityMin > o.groupCapacity) throw new Error('--group-capacity-min debe estar entre 1 y --group-capacity');
  if (!(o.targetGroupsPerTeacher >= 1 && o.targetGroupsPerTeacher <= o.maxGroupsPerTeacher)) throw new Error('--target-groups-per-teacher debe estar entre 1 y --max-groups-per-teacher');
  if (!Number.isInteger(o.maxGroupsPerTeacher) || o.maxGroupsPerTeacher < 1) throw new Error('--max-groups-per-teacher debe ser un entero >= 1');
  if (!(o.crossProgramRate >= 0 && o.crossProgramRate < 0.5)) throw new Error('--cross-program-rate debe estar en [0, 0.5)');
  if (!(o.unassignedGroupRate >= 0 && o.unassignedGroupRate <= 1)) throw new Error('--unassigned-group-rate debe estar en [0, 1]');
  return o;
}
