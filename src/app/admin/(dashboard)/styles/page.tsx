import type { Metadata } from 'next';

import { requireAdminPage } from '@/lib/auth/guard';
import { findDefaultProviderRow, resolveProviderConfig } from '@/lib/providers/config';
import { capabilityPayloadFor } from '@/lib/providers/descriptors';
import { listAllStyles, toAdminStyle } from '@/lib/styles/service';
import { StyleListManager } from '@/components/admin/style-list-manager';

export const metadata: Metadata = { title: '风格管理' };
export const dynamic = 'force-dynamic';

export default async function AdminStylesPage() {
  await requireAdminPage();

  const [rows, provider] = await Promise.all([listAllStyles(), findDefaultProviderRow()]);

  let hasProvider = Boolean(provider);
  let supportsImageToImage = true;

  if (provider) {
    try {
      resolveProviderConfig(provider);
      supportsImageToImage = capabilityPayloadFor(
        provider.adapterType,
        provider.defaultModel,
      ).supportsImageToImage;
    } catch {
      hasProvider = false;
    }
  }

  return (
    <StyleListManager
      initialStyles={rows.map(toAdminStyle)}
      hasProvider={hasProvider}
      supportsImageToImage={supportsImageToImage}
    />
  );
}