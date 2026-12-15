/**
 * 一键安全检查（W18 §13）。
 * 用法：pnpm security:check
 * 需先启动应用（默认 http://localhost:3000，可用 APP_URL 覆盖）。
 */
import 'dotenv/config';

type CheckResult = { name: string; ok: boolean; detail: string };

const baseUrl = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const isProduction = process.env.NODE_ENV === 'production';

async function request(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${baseUrl}${path}`, { ...init, redirect: 'manual' });
}

async function main(): Promise<void> {
  const results: CheckResult[] = [];
  const record = (name: string, ok: boolean, detail: string) => {
    results.push({ name, ok, detail });
  };

  try {
    const health = await request('/api/health');
    const healthBody = (await health.json().catch(() => null)) as
      | { success: boolean; data?: { database?: string } }
      | null;
    record(
      '健康检查',
      health.status === 200 && healthBody?.success === true && healthBody.data?.database === 'ok',
      `HTTP ${health.status}`,
    );

    const home = await request('/');
    const requiredHeaders = [
      'content-security-policy',
      'x-content-type-options',
      'x-frame-options',
      'referrer-policy',
      'permissions-policy',
    ];
    const missing = requiredHeaders.filter((name) => !home.headers.get(name));
    if (isProduction && !home.headers.get('strict-transport-security')) {
      missing.push('strict-transport-security');
    }
    record('安全响应头', missing.length === 0, missing.length ? `缺少 ${missing.join(', ')}` : '齐全');

    const admin = await request('/api/admin/session');
    const adminBody = (await admin.json().catch(() => null)) as
      | { error?: { code?: string } }
      | null;
    record(
      '管理接口未登录拦截',
      admin.status === 401 && adminBody?.error?.code === 'UNAUTHORIZED',
      `HTTP ${admin.status}`,
    );

    const csrf = await request('/api/admin/logout', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
    });
    const csrfBody = (await csrf.json().catch(() => null)) as
      | { error?: { code?: string } }
      | null;
    record(
      '跨源 POST 拦截',
      csrf.status === 403 && csrfBody?.error?.code === 'CSRF_FAILED',
      `HTTP ${csrf.status}`,
    );

    const traversal = await request('/api/media/..%2F..%2Fetc%2Fpasswd');
    record(
      '媒体路径穿越拦截',
      traversal.status === 400 || traversal.status === 404,
      `HTTP ${traversal.status}`,
    );

    const publicConfig = await request('/api/config/public');
    const publicText = await publicConfig.text();
    const leaked = ['token', 'baseUrl', 'defaultModel', 'providerConfigId'].filter((key) =>
      publicText.includes(key),
    );
    record(
      '公共配置无敏感字段',
      publicConfig.status === 200 && leaked.length === 0,
      leaked.length ? `发现 ${leaked.join(', ')}` : '通过',
    );

    if (isProduction) {
      record('生产 MOCK_MODE', process.env.MOCK_MODE !== 'true', String(process.env.MOCK_MODE));
      record(
        '生产管理员初始密码已移除',
        !process.env.ADMIN_INITIAL_PASSWORD,
        process.env.ADMIN_INITIAL_PASSWORD ? '仍在环境变量中' : '已移除',
      );
    }
  } catch (error) {
    record('连接应用', false, error instanceof Error ? error.message : '请求失败');
  }

  let failed = 0;
  for (const result of results) {
    if (!result.ok) failed += 1;
    const prefix = result.ok ? 'PASS' : 'FAIL';
    console.log(`[${prefix}] ${result.name}：${result.detail}`);
  }

  console.log(`\n安全检查完成：${results.length - failed}/${results.length} 通过。`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error('[security-check] 执行失败：', error);
  process.exitCode = 1;
});
