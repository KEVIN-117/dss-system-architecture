import { StudentRiskList } from '@dss-monorepo/academic-analytics/predictions';

/** Dropout risk list of the director's career; Prediction Service applies the academic scope (EXP-006). */
export default function DirectorRiskListPage() {
  return <StudentRiskList portalName="Dirección de carrera" />;
}
