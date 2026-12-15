# AI 图片风格生成平台（V1）

选一个风格、上传照片或直接写描述，服务端调用可配置的图片模型生成图片。前台只面向访客（无用户体系），后台由管理员配置 Provider、风格与限制。

- 技术栈：Next.js 16（App Router + Turbopack）、React 19、TypeScript 5.9、Tailwind CSS 4、Prisma 6 + PostgreSQL 16、S3 兼容对象存储
- 架构：单体 Web（页面 + API）+ 独立 Worker（数据库队列、`FOR UPDATE SKIP LOCKED`），图片只写 S3
- 生成模式：风格生成（参考图 + 风格 Prompt）、纯文生图、图生图（参考图 + 自定义描述）
- 后台：登录、Provider 配置与连接测试、风格管理、仪表盘、生成记录、系统设置
- 详细实现与工作项对照见 [`docs/implementation-status.md`](docs/implementation-status.md)，接口与约束以 `docs/work-items/` 为准

## 功能清单

**前台**

- 首页风格网格（2/3/4/5/6 列响应式），选中态有勾选图标，能力不足时禁用并标注原因
- 上传 JPG/PNG/WEBP，拖拽或点选，XHR 显示进度、可取消、可重试；服务端魔数 + sharp 双校验并重编码去 EXIF
- Prompt 输入 4 行自适应、字数提示、清空并聚焦
- 生成状态机（排队/生成中/完成/失败），1s→2s→3s 轮询，页面隐藏暂停，10 分钟超时后可继续查询
- 结果图原始比例展示、灯箱 1x/2x、保存、重新生成、复制链接
- 刷新或关闭页面后用 `?task=` 与 `localStorage` 恢复最近任务
- `/image/[id]` 独立查看页：仅本人（或管理员）可看，`noindex`，按 iOS/Android/桌面给保存提示

**后台**

- `/admin` 仪表盘：Provider/风格/今日生成/Worker 心跳四张卡、配置检查清单、最近 10 条任务
- `/admin/records`：状态/模式/风格/日期/关键词筛选，分页，详情可看输入输出图、Prompt 快照、上游任务 ID、失败原因，支持删除（进行中 409）
- `/admin/styles`：新增、编辑、启停、排序、封面上传（900×1200 + 480×640）
- `/admin/config`：多 Provider、默认切换、Token AES-256-GCM 加密存储、连接测试、能力面板
- `/admin/settings`：站点文案、上传与 Prompt 限制、生成配额、保留天数、内容黑名单、隐私提示、Mock 开关

## 本地开发

前置：Node ≥22、pnpm 12、PostgreSQL 16、S3 兼容存储（MinIO 可用 `docker-compose.dev.yml`）。

```bash
pnpm install
cp .env.example .env          # 填写数据库与 S3
pnpm prisma migrate deploy    # 或 db:migrate 开发迁移
pnpm db:seed                  # 13 条默认设置
pnpm admin:init               # 用 ADMIN_INITIAL_* 创建管理员
pnpm dev                      # http://localhost:3000
pnpm worker:dev               # 另开终端：生成任务消费者
```

健康检查：`GET /api/health`。后台入口：`/admin/login`。

### 环境变量

完整清单见 `.env.example`，必填项：

| 变量 | 说明 |
| --- | --- |
| `APP_URL` | 站点地址，CSRF 同源校验使用 |
| `APP_SECRET` | ≥48 字节随机串（`openssl rand -base64 48`） |
| `DATABASE_URL` | PostgreSQL 连接串 |
| `TOKEN_ENCRYPTION_KEY` | base64 32 字节（`openssl rand -base64 32`），丢失则 Provider Token 不可恢复 |
| `STORAGE_ENDPOINT` / `STORAGE_BUCKET` / `STORAGE_ACCESS_KEY` / `STORAGE_SECRET_KEY` | S3 必填 |
| `STORAGE_FORCE_PATH_STYLE` | MinIO/R2 设 `true` |
| `WORKER_CONCURRENCY` | Worker 并发，默认 2 |

`MOCK_MODE=true` 用于本地演示；生产必须为 `false`，后台 Mock 开关在生产环境不可修改。

## AI Provider

后台「AI 配置」支持三种适配器：

1. **OpenAI Images**（首选）：Base URL 默认 `https://api.openai.com/v1`，模型如 `gpt-image-1`；按模型能力决定是否支持图生图。
2. **自定义 HTTP**：在 `extraConfig` 中配置请求模板与响应解析路径，所有出站请求经过 SSRF 校验（拒绝私网、云元数据、重定向）。
3. **Mock**：内置演示适配器，不访问外部网络，返回真实 PNG。

至少保留一个默认配置；删除默认配置返回 409。Token 只以密文入库，接口只返回 `hasToken`。

## 图片存储

- S3 是唯一存储，不做本地磁盘兜底；bucket 必须私有。
- 私有图片统一走 `/api/media/{key}` 鉴权：`styles/**` 公开，`input|output/{visitorId}/**` 需访客 Cookie 或管理员会话。
- 上传 key 为 `input/{visitorId}/{fileId}.webp`，输出为 `output/{visitorId}/{taskId}.{ext}`。
- 部分 S3 网关不支持 `HEADObject`（返回 403），本项目自动降级为 `ListObjectsV2` 精确前缀查询，功能不受影响，代价是每次多一次 LIST 请求。

## Docker 部署

```bash
cp .env.example .env      # DATABASE_URL 主机名改成 db，填 POSTGRES_PASSWORD
docker compose build
docker compose up -d db
docker compose run --rm app pnpm prisma migrate deploy
docker compose run --rm app node dist/admin-init.js
docker compose up -d app worker
```

- `app` 启动时执行迁移，`worker` 只消费任务；两者共用同一镜像与同一 S3 配置。
- 镜像以非 root 用户 `app` 运行，`tini` 作为 PID 1 保证 Worker 优雅退出。
- 数据库不映射公网端口。
- 反向代理参考：

```nginx
client_max_body_size 55m;
proxy_read_timeout 120s;

location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
```

## 备份与清理

```bash
docker compose exec -T db pg_dump -U aiig -Fc aiig > backup-$(date +%F).dump
aws s3 sync s3://$STORAGE_BUCKET s3://$BACKUP_BUCKET/$(date +%F)/ --delete
```

- 数据库与 S3 必须一起备份，只备份其一会产生大量 404 图片。
- 每日清理：`docker compose exec -T app node dist/cleanup.js`；先跑 `--dry-run` 核对。
- 清理内容：过期会话、24 小时前的限流计数、180 天前的测试与审计日志、超过 `retention.days` 的终态任务与无引用输入图。

## 测试与验收

```bash
pnpm lint
pnpm typecheck
pnpm test          # 单元 + 组件
pnpm build
pnpm e2e           # Playwright（需先启动 dev + worker）
```

Playwright 浏览器首次需 `pnpm exec playwright install chromium`。若下载受限，可直接复用本机 Chrome：

```powershell
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH='C:\Program Files\Google\Chrome\Application\chrome.exe'
pnpm e2e
```

已覆盖：Prompt 组合、表单状态派生、任务状态机、下载文件名、加密、Provider 解析、上传处理、访客 Cookie、风格 Schema。

## 常见问题

| 现象 | 排查 |
| --- | --- |
| 后台 401 | 会话过期（12h），重新登录；确认 `APP_URL` 与访问地址一致 |
| 上传 503 | S3 凭据/网络/权限；看服务端日志中的 `storage` 错误 |
| 任务一直排队 | Worker 没启动或心跳异常；仪表盘 Worker 卡片会提示 |
| 图生图按钮禁用 | 当前默认 Provider 模型不支持参考图，换模型或改用文生图 |
| 保存图片无效 | iOS 需长按图片存相册；微信内需用系统浏览器打开 |
| 生成 429 | 触发每分钟/每日配额，等 `Retry-After` 或调后台设置 |
| 图片 404 | 任务被删除、超过保留期清理，或不属于当前访客 |

## 安全与隐私

- 管理员密码 argon2id；会话令牌只存 SHA-256；Cookie `HttpOnly + SameSite=Lax`（生产 `Secure`）
- 所有非 GET `/api/*` 校验同源 Origin，拒绝 `Origin: null`
- 上传只允许 JPG/PNG/WEBP，拒绝 SVG/GIF/HEIC；重编码去 EXIF/GPS
- 出站请求 SSRF 防护；日志脱敏 Token/Cookie/密码，不记录完整 Prompt
- 生产响应头含 CSP、HSTS、nosniff、DENY、Referrer-Policy、Permissions-Policy
- 默认 30 天保留期，上传提示与实际行为一致；不接第三方统计脚本

上线前务必：从 `.env` 删除 `ADMIN_INITIAL_PASSWORD`，确认 `MOCK_MODE=false`、`APP_URL` 为 HTTPS 域名、S3 bucket 私有。