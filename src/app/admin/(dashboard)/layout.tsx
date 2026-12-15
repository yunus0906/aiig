import type { Metadata } from 'next';

import { AdminShell } from '@/components/admin/admin-shell';
import { requireAdminPage } from '@/lib/auth/guard';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AdminDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await requireAdminPage();

  return <AdminShell username={admin.username}>{children}</AdminShell>;
}