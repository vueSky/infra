# syntax=docker/dockerfile:1.7

# ---------- base ----------
FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat openssl
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"

# ---------- builder ----------
FROM base AS builder
WORKDIR /repo

# 仅复制 lockfile + workspace 元信息以最大化缓存层
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/package.json

# 装依赖时跳过 postinstall（root 的 postinstall 会触发 prisma generate，但 schema 还没拷进来）
RUN pnpm install --frozen-lockfile --ignore-scripts

# 拷源码并构建（schema 进来之后再 generate）
COPY apps/api ./apps/api
WORKDIR /repo/apps/api
RUN pnpm prisma:generate && pnpm build

# 抽出 prod 依赖到独立目录（pnpm deploy 自动剥离 devDeps）
WORKDIR /repo
RUN pnpm --filter @infra/api deploy --prod /out

# Prisma client 生成产物位于 pnpm hoisted 路径下，deploy 不会自动带过去
# 在 deploy 目录里重新 generate 一次（npx 临时下载 prisma cli）
COPY apps/api/prisma /out/prisma
RUN cd /out && npx -y prisma@5.22.0 generate --schema=prisma/schema.prisma

# ---------- runner ----------
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /out/package.json ./package.json
COPY --from=builder /out/node_modules ./node_modules
COPY --from=builder /out/dist ./dist
# Prisma schema：runtime 不强制需要，但保留以便 db push / migrate
COPY --from=builder /repo/apps/api/prisma ./prisma

EXPOSE 3001
CMD ["node", "dist/main.js"]
