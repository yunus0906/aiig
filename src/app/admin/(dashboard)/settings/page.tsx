import { toSettingsView } from '@/lib/admin/settings';
import { getSettings } from '@/lib/settings';
import { SettingsForm } from '@/components/admin/settings-form';

export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage() {
  const settings = await getSettings();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">系统设置</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          站点文案、上传与生成限制都在这里调整，保存后前台立即生效。
        </p>
      </div>

      <SettingsForm initial={toSettingsView(settings)} />
    </div>
  );
}