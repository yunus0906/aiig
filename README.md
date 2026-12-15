# AI 图片风格生成平台（V1）

选一个风格、上传照片或直接写描述，服务端调用可配置的图片模型生成图片。前台只面向访客（无用户体系），后台由管理员配置 Provider、风格与限制。

## 项目介绍

### 核心能力

三种生成模式：

1. **风格生成**：参考图 + 风格 Prompt，适合一键套用预设风格。
2. **纯文生图**：只写描述，不依赖参考图。
3. **图生图**：参考图 + 自定义描述。

前台：

- 首页风格网格（2/3/4/5/6 列响应式），选中态勾选图标，能力不足时禁用并标注原因
- 上传 JPG/PNG/WEBP，拖拽或点选，XHR 显示进度、可取消、可重试；服务端魔数 + sharp 双校验并重编码去 EXIF
- Prompt 4 行自适应输入、字数提示、清空并聚焦
- 生成状态机（排队/生成中/完成/失败），1s→2s→3s 轮询，页面隐藏暂停，10 分钟超时后可继续查询
- 结果图原始比例展示、灯箱 1x/2x、保存、重新生成、复制链接
- 刷新或关闭页面后用 `?task=` 与 `localStorage` 恢复最近任务
- `/image/[id]` 独立查看页：仅本人（或管理员）可看，`noindex`，按 iOS/Android/桌面给保存提示

后台：

- `/admin` 仪表盘：Provider/风格/今日生成/Worker 心跳四张卡、配置检查清单、最近 10 条任务
- `/admin/records`：状态/模式/风格/日期/关键词筛选，分页，详情可看输入输出图、Prompt 快照、上游任务 ID、失败原因，支持删除（进行中 409）
- `/admin/styles`：新增、编辑、启停、排序、封面上传（900×1200 + 480×640）
- `/admin/config`：多 Provider、默认切换、Token AES-256-GCM 加密存储、连接测试、能力面板
- `/admin/settings`：站点文案、上传与 Prompt 限制、生成配额、保留天数、内容黑名单、隐私提示、Mock 开关

### 技术栈

| 层级 | 选型 |
| --- | --- |
| Web | Next.js 16（App Router + Turbopack）、React 19、TypeScript 5.9 |
| 样式与组件 | Tailwind CSS 4、Radix UI 原语、lucide-react |
| 数据 | Prisma 6、PostgreSQL 16 |
| 图片处理 | sharp（重编码、裁剪、格式转换）、file-type（魔数校验） |
| 对象存储 | S3 兼容存储（AWS S3 / MinIO / R2） |
| 运行时 | Node ≥22、pnpm 12，Web 与 Worker 独立进程 |

### 系统架构

```text
Browser
  │
  ▼
Next.js 单体 Web（页面 + /api/*） ──► PostgreSQL（任务队列、配置、记录）
  │                                        ▲
  │ 图片读写                                │ FOR UPDATE SKIP LOCKED
  ▼                                        │
S3 对象存储 ◄──────── Worker（消费者，可多实例）──► 图片 Provider（OpenAI Images / 自定义 HTTP / Mock）
```

- 任务写入数据库队列后由 Worker 领取，`SKIP LOCKED` 保证多实例不重复执行。
- 图片只写 S3，不做本地磁盘兜底；私有图片统一经 `/api/media/{key}` 鉴权访问。
- Web 与 Worker 共用同一镜像、同一份数据库与 S3 配置，可分别横向扩容。

### 目录结构

```text
src/
  app/(site)/        前台首页
  app/image/[id]/    独立图片查看页
  app/admin/         后台页面（仪表盘、记录、风格、配置、设置、登录）
  app/api/           前台与后台接口
  components/        站点、后台与 UI 基础组件
  hooks/             轮询等客户端逻辑
  lib/               auth / providers / generation / storage / settings 等业务模块
  worker/            队列消费者入口
prisma/              Schema、迁移、种子数据
scripts/             管理员初始化、重置密码、数据清理
tests/               单元测试与 Playwright E2E
docs/                需求、工作项与实现状态
```

### 主要接口

| 接口 | 说明 |
| --- | --- |
| `POST /api/upload` | 上传参考图，校验类型与尺寸后写入 S3 |
| `POST /api/generate` | 创建生成任务（支持 `idempotencyKey` 幂等） |
| `GET /api/generate/{id}` | 查询任务状态与结果 |
| `GET /api/styles` | 公开风格列表（不含 Prompt） |
| `GET /api/config/public` | 前台公共配置（站点文案、上传与 Prompt 限制） |
| `GET /api/media/{key}` | 图片鉴权代理（风格封面公开，输入/输出按访客归属） |
| `GET /api/download/{taskId}` | 结果图下载（`Content-Disposition: attachment`） |
| `GET /api/health` | 健康检查（数据库可用返回 200，否则 503） |
| `/api/admin/*` | 后台登录、配置、风格、记录、设置、统计 |

### 相关文档

- 实现状态、偏离与已知限制：[`docs/implementation-status.md`](docs/implementation-status.md)
- 产品需求：[`docs/ai-image-generator-prd.md`](docs/ai-image-generator-prd.md)
- 工作项与接口约束：[`docs/work-items/`](docs/work-items/)

## 本地开发

### 环境要求

- Node.js ≥ 22
- pnpm 12（`corepack enable` 后按 `packageManager` 自动匹配）
- PostgreSQL 16
- S3 兼容对象存储（可用 MinIO）

### 1. 启动依赖服务（可选）

如本机没有 PostgreSQL / S3，可用开发编排启动：

```bash
docker compose -f docker-compose.dev.yml up -d
```

启动后：

- PostgreSQL：`127.0.0.1:5432`，库 `aiig`，用户 `aiig`，密码 `aiig`
- MinIO：API `127.0.0.1:9000`，控制台 `127.0.0.1:9001`（`aiigminio` / `aiigminio123`）
- 已自动创建私有 bucket `aiig`

也可以直接连接外部 PostgreSQL 与 S3，跳过此步。

### 2. 安装依赖与配置环境变量

```bash
pnpm install
cp .env.example .env
```

Windows PowerShell 可用 `Copy-Item .env.example .env`。然后至少填写：

```dotenv
APP_URL=http://localhost:3000
APP_SECRET=            # openssl rand -base64 48
DATABASE_URL=postgresql://aiig:aiig@127.0.0.1:5432/aiig?schema=public
TOKEN_ENCRYPTION_KEY=  # openssl rand -base64 32
STORAGE_BUCKET=aiig
STORAGE_ENDPOINT=http://127.0.0.1:9000
STORAGE_ACCESS_KEY=aiigminio
STORAGE_SECRET_KEY=aiigminio123
STORAGE_FORCE_PATH_STYLE=true
ADMIN_INITIAL_USERNAME=admin
ADMIN_INITIAL_PASSWORD=change-me-please
```

使用 MinIO 时 `STORAGE_FORCE_PATH_STYLE=true`；AWS S3/R2 按实际网关要求设置。

### 3. 初始化数据库与管理员

```bash
pnpm db:generate
pnpm db:deploy          # 已有迁移；开发期改 Schema 用 pnpm db:migrate
pnpm db:seed            # 13 条默认系统设置
pnpm admin:init         # 读取 ADMIN_INITIAL_* 创建管理员
```

管理员创建成功后，建议从 `.env` 移除 `ADMIN_INITIAL_PASSWORD`。忘记密码可用：

```bash
pnpm admin:reset-password   # 读取 ADMIN_RESET_USERNAME / ADMIN_RESET_PASSWORD
```

### 4. 启动开发服务

```bash
pnpm dev          # http://localhost:3000
pnpm worker:dev   # 另开终端，启动任务消费者
```

- 前台：`http://localhost:3000`
- 后台：`http://localhost:3000/admin/login`
- 健康检查：`GET http://localhost:3000/api/health`

没有可用的图片 Provider 时，可设置 `MOCK_MODE=true` 使用内置 Mock 适配器演示（返回真实 PNG，不访问外部网络）。生产环境必须为 `false`。

启动后在后台「AI 配置」创建 Provider 并设为默认，再在「风格管理」创建风格，即可在前台生成。

### 5. 环境变量说明

必填：

| 变量 | 说明 |
| --- | --- |
| `APP_URL` | 站点完整地址，用于 CSRF 同源校验与绝对 URL，不带末尾斜杠 |
| `APP_SECRET` | 随机串（建议 `openssl rand -base64 48`） |
| `DATABASE_URL` | PostgreSQL 连接串 |
| `TOKEN_ENCRYPTION_KEY` | base64 编码的 32 字节密钥，丢失则 Provider Token 不可恢复 |
| `STORAGE_BUCKET` / `STORAGE_ENDPOINT` / `STORAGE_ACCESS_KEY` / `STORAGE_SECRET_KEY` | S3 必填 |
| `POSTGRES_PASSWORD` | 仅 `docker-compose.yml` 初始化数据库使用，需与 `DATABASE_URL` 一致 |

常用可选：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `SESSION_TTL_HOURS` | `12` | 管理员会话有效期 |
| `STORAGE_REGION` | `auto` | S3 区域 |
| `STORAGE_FORCE_PATH_STYLE` | `false` | MinIO/R2 设为 `true` |
| `STORAGE_PUBLIC_BASE_URL` | 空 | 仅用于风格封面的 CDN 地址，不配置则统一走 `/api/media` |
| `WORKER_CONCURRENCY` | `2` | 单 Worker 并发任务数（1–10） |
| `WORKER_POLL_INTERVAL_MS` | `2000` | 队列轮询间隔 |
| `WORKER_LOCK_TIMEOUT_MS` | `900000` | 任务锁超时，需大于 `MAX_TASK_SECONDS + 60` |
| `MAX_TASK_SECONDS` | `600` | 单个任务最大执行时长 |
| `MOCK_MODE` | `false` | 本地演示开关，生产禁止 |
| `LOG_LEVEL` / `TZ` | `info` / `Asia/Shanghai` | 日志级别与时区 |

完整清单见 [`.env.example`](.env.example)。

### 6. 常用命令

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 启动 Next.js 开发服务器 |
| `pnpm worker:dev` | 以 watch 模式启动 Worker |
| `pnpm build` | 构建 Next.js |
| `pnpm build:prod` | 构建 Web + Worker + 脚本（生产产物） |
| `pnpm start` | 启动生产 Web |
| `pnpm worker:start` | 运行 `dist/worker.js` |
| `pnpm lint` / `pnpm typecheck` | ESLint / TypeScript 检查 |
| `pnpm test` / `pnpm test:watch` | 单元与组件测试（Vitest） |
| `pnpm test:integration` | 数据库集成测试（需 `RUN_INTEGRATION=1`） |
| `pnpm security:check` | 对运行中的应用执行安全快速检查 |
| `pnpm e2e` | Playwright 端到端测试 |
| `pnpm db:studio` | Prisma Studio |
| `pnpm db:reset` | 重置数据库并重新迁移 |
| `pnpm cleanup` | 清理过期数据，可加 `--dry-run` |

### 7. 测试

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm security:check # 需先启动应用
pnpm e2e          # 需先启动 dev + worker
```

Playwright 浏览器首次需 `pnpm exec playwright install chromium`。若下载受限，可复用本机 Chrome：

```powershell
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH='C:\Program Files\Google\Chrome\Application\chrome.exe'
pnpm e2e
```

已覆盖：Prompt 组合、表单状态派生、任务状态机、下载文件名、Token 加密、Provider 解析、上传处理、访客 Cookie、风格 Schema。

### 8. 本地常见问题

| 现象 | 排查 |
| --- | --- |
| 启动报环境变量错误 | 按报错补齐 `.env`；`APP_SECRET` 至少 32 字节，`TOKEN_ENCRYPTION_KEY` 必须是 base64 32 字节 |
| 上传 503 | S3 凭据/网络/权限；MinIO 确认已建 bucket 且 `STORAGE_FORCE_PATH_STYLE=true` |
| 任务一直排队 | Worker 未启动；检查 `pnpm worker:dev` 终端与后台 Worker 心跳卡片 |
| 后台 401 | 会话过期（12h），重新登录；确认 `APP_URL` 与访问地址一致 |
| 图生图按钮禁用 | 当前默认 Provider 模型不支持参考图，换模型或改用文生图 |
| 生成 429 | 触发每分钟/每日配额，等待 `Retry-After` 或在后台设置中调整 |

## 线上部署

### 部署前准备

- 一台可运行 Docker 与 Docker Compose 的 Linux 服务器
- 已备案/解析的 HTTPS 域名（由 Nginx 等反向代理终结 TLS）
- 外部 PostgreSQL 16 或使用 Compose 内置 `db`
- 私有 S3 bucket（AWS S3、MinIO、R2 等均可）
- 独立保管 `TOKEN_ENCRYPTION_KEY`，不要与数据库备份放在一起

生产 `.env` 要点：

```dotenv
NODE_ENV=production
APP_URL=https://your-domain.com
APP_SECRET=            # 重新生成
DATABASE_URL=postgresql://aiig:强密码@db:5432/aiig?schema=public
POSTGRES_PASSWORD=     # 与上面密码一致，仅 Compose 使用
TOKEN_ENCRYPTION_KEY=  # 重新生成，妥善备份
STORAGE_BUCKET=
STORAGE_ENDPOINT=
STORAGE_ACCESS_KEY=
STORAGE_SECRET_KEY=
STORAGE_FORCE_PATH_STYLE=false
MOCK_MODE=false
ADMIN_INITIAL_USERNAME=admin
ADMIN_INITIAL_PASSWORD= # 初始化后删除
```

### Docker Compose 部署

```bash
cp .env.example .env      # 填写上述生产配置
docker compose build
docker compose up -d db
docker compose run --rm app pnpm prisma migrate deploy
docker compose run --rm app node dist/admin-init.js
docker compose up -d app worker
```

- `app` 启动时自动执行迁移并运行 `pnpm start`，`worker` 只消费任务。
- 两个服务使用同一镜像与同一份 S3 配置；`db` 不映射公网端口。
- 镜像以非 root 用户 `app` 运行，`tini` 作为 PID 1 保证 Worker 优雅退出。
- 管理员初始化完成后，从 `.env` 删除 `ADMIN_INITIAL_PASSWORD`。

查看状态与日志：

```bash
docker compose ps
docker compose logs -f app worker
curl -fsS https://your-domain.com/api/health
```

### 非 Docker 部署

```bash
pnpm install --frozen-lockfile
pnpm build:prod
pnpm prisma migrate deploy
node dist/admin-init.js
pnpm start                # Web，默认 3000
node dist/worker.js       # Worker，独立进程/服务
```

可用 systemd、Supervisor 或进程管理器托管 Web 与 Worker，并确保两者共用同一 `.env`。

### 反向代理（Nginx）

```nginx
client_max_body_size 55m;
proxy_read_timeout 120s;

location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_set_header X-Forwarded-Proto $scheme;
}
```

上传接口按图片上限放宽请求体；如启用 CDN，只在 CSP `img-src` 中追加具体域名。

### 部署后初始化

1. 访问 `https://your-domain.com/admin/login` 登录。
2. 「AI 配置」创建 Provider（OpenAI Images 或自定义 HTTP），填写 Token 并执行连接测试，设为默认。
3. 确认能力面板显示模型是否支持参考图，决定前台可用的生成模式。
4. 「风格管理」创建并启用风格，上传封面。
5. 「系统设置」核对上传/Prompt 限制、配额、保留天数与隐私提示。
6. 前台完整走一遍上传 → 生成 → 保存 → 查看链路。

### 数据备份

```bash
docker compose exec -T db pg_dump -U aiig -Fc aiig > backup-$(date +%F).dump
aws s3 sync s3://$STORAGE_BUCKET s3://$BACKUP_BUCKET/$(date +%F)/ --delete
```

数据库与 S3 必须一起备份，只备份其一会产生大量 404 图片。`TOKEN_ENCRYPTION_KEY` 单独离线保管。

### 日常清理

```bash
docker compose exec -T app node dist/cleanup.js --dry-run   # 先核对
docker compose exec -T app node dist/cleanup.js
```

清理内容：过期会话、24 小时前的限流计数、180 天前的测试与审计日志、7 天前的 Worker 心跳、超过 `retention.days` 的终态任务、无引用输入图与未被风格引用的封面。建议配置每日定时任务：

```cron
0 4 * * * cd /path/to/aiig && docker compose exec -T app node dist/cleanup.js >> /var/log/aiig-cleanup.log 2>&1
```

### 上线检查清单

- [ ] `MOCK_MODE=false`，`.env` 中已删除 `ADMIN_INITIAL_PASSWORD`
- [ ] `APP_URL` 为 HTTPS 域名且与访问地址一致
- [ ] `APP_SECRET`、`TOKEN_ENCRYPTION_KEY` 已重新生成并备份
- [ ] S3 bucket 为私有，Web 与 Worker 的存储配置一致
- [ ] `WORKER_LOCK_TIMEOUT_MS > MAX_TASK_SECONDS + 60`
- [ ] 数据库与 S3 备份任务、清理定时任务已配置
- [ ] `/api/health` 返回 200，后台 Worker 心跳正常
- [ ] 真实 Provider 的文生图与图生图各成功一次
- [ ] 前台上传限制、配额、保留天数与隐私提示已核对

### 运维排查

| 现象 | 排查 |
| --- | --- |
| 后台 401 | 会话过期（12h），重新登录；确认 `APP_URL` 与访问地址一致 |
| 上传 503 | S3 凭据/网络/权限；看服务端日志中的 `storage` 错误 |
| 任务一直排队 | Worker 未启动或心跳异常；`docker compose ps` 与仪表盘 Worker 卡片 |
| 图生图按钮禁用 | 默认 Provider 模型不支持参考图，换模型或只开放文生图 |
| 保存图片无效 | iOS 需长按图片存相册；微信内需用系统浏览器打开 |
| 生成 429 | 触发每分钟/每日配额，等 `Retry-After` 或调后台设置 |
| 图片 404 | 任务被删除、超过保留期清理，或不属于当前访客 |
| 部分 S3 网关 403 | `HEADObject` 不可用时自动降级为 `ListObjectsV2` 精确前缀查询，功能不受影响，仅多一次 LIST 请求 |

### 安全与隐私

- 管理员密码 argon2id；会话令牌只存 SHA-256；Cookie `HttpOnly + SameSite=Lax`（生产 `Secure`）
- 所有非 GET `/api/*` 校验同源 Origin，拒绝 `Origin: null`
- 上传只允许 JPG/PNG/WEBP，拒绝 SVG/GIF/HEIC；重编码去 EXIF/GPS
- 出站请求 SSRF 防护；日志脱敏 Token/Cookie/密码，不记录完整 Prompt
- 生产响应头含 CSP、HSTS、nosniff、DENY、Referrer-Policy、Permissions-Policy
- 默认 30 天保留期，上传提示与实际行为一致；不接第三方统计脚本
