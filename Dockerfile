# syntax=docker/dockerfile:1
# AI 图片风格生成平台 · 生产镜像（W19 §5）

FROM node:22-bookworm-slim AS base
RUN corepack enable \
 && apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack prepare pnpm@12.29.0 --activate && pnpm install --frozen-lockfile

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV SKIP_ENV_VALIDATION=1
RUN corepack prepare pnpm@12.29.0 --activate \
 && pnpm prisma generate \
 && pnpm build \
 && pnpm build:worker \
 && pnpm build:scripts

FROM base AS runner
ENV NODE_ENV=production
RUN groupadd -r app && useradd -r -g app app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY prisma ./prisma
RUN corepack prepare pnpm@12.29.0 --activate \
 && pnpm install --prod --frozen-lockfile \
 && pnpm prisma generate
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/next.config.ts ./next.config.ts
RUN chown -R app:app /app
USER app
EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["pnpm", "start"]