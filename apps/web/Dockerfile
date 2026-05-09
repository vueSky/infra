# syntax=docker/dockerfile:1.7

# ---------- base ----------
FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate

# ---------- builder ----------
FROM base AS builder
WORKDIR /repo

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/package.json
# 注意：postinstall 会触发 @infra/api 的 prisma generate，
# 这里只装 web 子包及其依赖即可，避免拉 api 依赖
COPY apps/api/package.json apps/api/package.json

RUN pnpm install --frozen-lockfile --ignore-scripts

COPY apps/web ./apps/web

# Next 在 build 时把 NEXT_PUBLIC_* 内联到 client bundle，必须在这一步注入
ARG NEXT_PUBLIC_API_BASE
ENV NEXT_PUBLIC_API_BASE=${NEXT_PUBLIC_API_BASE}

WORKDIR /repo/apps/web
RUN pnpm build

# ---------- runner ----------
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# Next.js standalone 输出（已含必要的 node_modules 子集）
COPY --from=builder /repo/apps/web/.next/standalone ./
COPY --from=builder /repo/apps/web/.next/static ./apps/web/.next/static
# 可选：项目目前没用 public/ 静态资源，跳过

EXPOSE 3000
# standalone 入口在 apps/web/server.js（保持 monorepo 路径）
CMD ["node", "apps/web/server.js"]
