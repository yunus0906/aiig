import type { Metadata } from 'next';

import { requireAdminPage } from '@/lib/auth/guard';
import { StyleForm } from '@/components/admin/style-form';

export const metadata: Metadata = { title: '新增风格' };
export const dynamic = 'force-dynamic';

export default async function NewStylePage() {
  await requireAdminPage();
  return <StyleForm />;
}