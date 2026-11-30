import * as React from 'react';
import { AdminAcademicClosuresPage } from '../components/AdminAcademicClosuresPage';
import { ADMIN_PERMISSIONS, AdminPortalLayout } from '../components/AdminPortalLayout';

export default function AcademicClosuresRoute() {
  return (
    <AdminPortalLayout access={ADMIN_PERMISSIONS.closures}>
      <React.Suspense>
        <AdminAcademicClosuresPage />
      </React.Suspense>
    </AdminPortalLayout>
  );
}
