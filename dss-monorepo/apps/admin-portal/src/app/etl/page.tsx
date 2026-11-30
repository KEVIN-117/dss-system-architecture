import * as React from 'react';
import { AdminLoadManagerPage } from '../components/AdminLoadManagerPage';
import { ADMIN_PERMISSIONS, AdminPortalLayout } from '../components/AdminPortalLayout';

export default function LoadManagerRoute() {
  return (
    <AdminPortalLayout access={ADMIN_PERMISSIONS.etl}>
      <React.Suspense>
        <AdminLoadManagerPage />
      </React.Suspense>
    </AdminPortalLayout>
  );
}
