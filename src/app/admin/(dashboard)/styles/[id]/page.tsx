import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireAdminPage } from '@/lib/auth/guard';
import { findStyle, toAdminStyle } from '@/lib/styles/service';
import { StyleForm } from '@/components/admin/style-form';

export const metadata: Metadata = { title: '编辑风格' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditStylePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();

  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const style = await findStyle(id);
  if (!style) notFound();

  return <StyleForm initial={toAdminStyle(style)} />;
}