import * as React from 'react';
import { AdminClientsPage } from '../components/AdminClientsPage';
import { ADMIN_PERMISSIONS, AdminPortalLayout } from '../components/AdminPortalLayout';

export default function ClientsRoute() {
  return (
    <AdminPortalLayout access={ADMIN_PERMISSIONS.clients}>
      <React.Suspense>
        <AdminClientsPage />
      </React.Suspense>
    </AdminPortalLayout>
  );
}
