import * as React from 'react';
import { AdminPermissionsPage } from '../components/AdminPermissionsPage';
import { ADMIN_PERMISSIONS, AdminPortalLayout } from '../components/AdminPortalLayout';

export default function PermissionsRoute() {
  return (
    <AdminPortalLayout access={ADMIN_PERMISSIONS.roles}>
      <React.Suspense>
        <AdminPermissionsPage />
      </React.Suspense>
    </AdminPortalLayout>
  );
}
