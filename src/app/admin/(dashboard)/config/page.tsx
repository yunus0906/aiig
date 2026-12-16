import type { Metadata } from 'next';

import { requireAdminPage } from '@/lib/auth/guard';
import { listProviderConfigs, toProviderConfigView } from '@/lib/providers/config';
import {
  adapterTypeOptions,
  capabilityPayloadFor,
  modelSuggestionsFor,
} from '@/lib/providers/descriptors';
import { providerTypeOptions } from '@/lib/providers/provider-types';
import {
  ProviderConfigManager,
  type AdapterOption,
  type ProviderConfigItem,
} from '@/components/admin/provider-config-manager';

export const metadata: Metadata = { title: 'AI 配置' };
export const dynamic = 'force-dynamic';

export default async function AdminConfigPage() {
  await requireAdminPage();

  const rows = await listProviderConfigs();

  const configs = rows.map(toProviderConfigView) as ProviderConfigItem[];
  const adapters: AdapterOption[] = adapterTypeOptions().map((meta) => {
    const capability = capabilityPayloadFor(meta.value, meta.recommendedModel);
    return {
      value: meta.value,
      label: meta.label,
      description: meta.description,
      recommendedModel: meta.recommendedModel,
      modelSuggestions: modelSuggestionsFor(meta.value),
      capabilities: {
        supportsTextToImage: capability.supportsTextToImage,
        supportsImageToImage: capability.supportsImageToImage,
      },
    };
  });

  return (
    <ProviderConfigManager
      initialConfigs={configs}
      adapters={adapters}
      providerTypes={providerTypeOptions()}
    />
  );
}