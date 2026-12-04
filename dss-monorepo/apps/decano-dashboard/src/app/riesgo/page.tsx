import { StudentRiskList } from '@dss-monorepo/academic-analytics/predictions';

/** Dropout risk list of the dean's faculty; Prediction Service applies the academic scope (EXP-006). */
export default function DeanRiskListPage() {
  return <StudentRiskList portalName="Decanato" />;
}
