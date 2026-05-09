# Infra MVP 启动指南

## 前置依赖

- Node.js ≥ 20
- pnpm ≥ 9（`npm i -g pnpm`）
- Docker（用于 Postgres + pgvector + Redis）
- 一个 OpenAI 兼容的 LLM API Key（OpenAI / DeepSeek / Kimi / 通义 / 自部署 vLLM 均可）

## 1. 配置环境变量

```bash
cp .env.example .env
```

编辑 `.env`，至少填好：

- `LLM_API_KEY` —— 你的 LLM Key
- `LLM_BASE_URL` —— OpenAI 用默认；国产模型替换为兼容地址
- `LLM_CHAT_MODEL` / `LLM_EMBEDDING_MODEL` / `LLM_EMBEDDING_DIM`
- `JWT_SECRET` —— 任意随机串

> Embedding 维度必须与所选模型一致（`text-embedding-3-small` 是 1536）。

## 2. 启动基础设施

```bash
pnpm infra:up         # docker compose up -d
```

会启动：
- `infra-postgres`（pgvector/pgvector:pg16）端口 5432
- `infra-redis` 端口 6379

停止：`pnpm infra:down`

## 3. 安装依赖

```bash
pnpm install
```

安装后会自动执行 Prisma Client 生成。

## 4. 初始化数据库表

```bash
pnpm db:push
```

这会根据 `apps/api/prisma/schema.prisma` 创建/更新 PostgreSQL 表结构。API 启动时会自动：
1. 启用 `vector` 扩展
2. 确保 `document_chunks.embedding` 是 `vector(N)`
3. 创建 ivfflat 余弦索引

## 5. 启动开发服务

```bash
pnpm dev
```

- API: http://localhost:3001/api
- Web: http://localhost:3000

## 6. 体验流程

1. 打开 http://localhost:3000/login → 注册账号
2. 进入 /knowledge → 上传一份 .txt / .md / .pdf
3. 进入 /chat → 勾选「启用知识库检索」→ 提问
4. 如需体验 Agent / Function Calling：
   - 在 `.env` 配置 `AGENT_MAX_STEPS`
   - 如需创建 Linear 工单，配置 `LINEAR_API_KEY` 与 `LINEAR_TEAM_ID`
   - 如需发送 Slack，配置 `SLACK_WEBHOOK_URL`
   - 如需调用受控外部 API，配置 `AGENT_HTTP_ALLOWLIST`
   - 默认只允许只读工具；创建工单、发 Slack、写 HTTP、触发同步等副作用动作，会先出现在执行轨迹中，必须逐条确认后才会执行
5. 回到 /chat → 勾选「启用 Agent 执行模式（工具调用 / 多步任务）」→ 尝试：
   - `帮我总结最近上传的文档重点`
   - `列出当前 workspace 的数据源并同步 github 数据源`
   - `根据这段内容创建一个 Linear 工单`
   - `把这段周报发到 Slack`
6. 在 /usage 查看 Token 用量与成本估算
7. 在 /billing 查看当前工作区套餐、额度、订单；`BILLING_PROVIDER=manual` 时可用“模拟支付成功”走通订阅升级流程
8. 如需接支付宝：
   - 将 `BILLING_PROVIDER` 改为 `alipay`
   - 配置 `ALIPAY_APP_ID`、`ALIPAY_APP_PRIVATE_KEY`、`ALIPAY_PUBLIC_KEY`
   - 配置 `ALIPAY_NOTIFY_URL` 为公网可访问的 `https://.../api/billing/notify/alipay`
   - 配置 `ALIPAY_RETURN_URL` 为前端 `/billing` 页面

## 目录结构

```
Infra/
├── apps/
│   ├── api/                    # NestJS 后端
│   │   └── src/
│   │       ├── main.ts
│   │       ├── app.module.ts
│   │       ├── common/         # JWT 守卫、用户装饰器
│   │       └── modules/
│   │           ├── auth/       # 注册/登录/JWT
│   │           ├── users/
│   │           ├── llm/        # Provider 抽象（默认 OpenAI 兼容）
│   │           ├── chat/       # SSE 流式对话 + RAG
│   │           ├── agent/      # Tool registry + agent loop + BullMQ runs
│   │           ├── knowledge/  # 上传/分片/Embedding/pgvector 检索
│   │           └── usage/      # Token & 成本记录
│   └── web/                    # Next.js 14 + Tailwind
│       └── app/
│           ├── login/
│           ├── chat/           # 流式渲染 + RAG 开关
│           ├── knowledge/
│           └── usage/
├── docker-compose.yml          # pgvector + redis
├── .env.example
├── pnpm-workspace.yaml
└── package.json
```

## API 简表

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register` | 注册 → 返回 JWT |
| POST | `/api/auth/login` | 登录 → 返回 JWT |
| GET  | `/api/auth/me` | 当前用户 |
| GET  | `/api/chat/conversations` | 会话列表 |
| GET  | `/api/chat/conversations/:id/messages` | 消息历史 |
| POST | `/api/chat/messages` | **SSE** 流式发送消息；支持 `useRag` / `useAgent`，副作用工具会返回待确认动作 |
| GET  | `/api/knowledge/documents` | 文档列表 |
| POST | `/api/knowledge/documents` | 上传文档（multipart/form-data） |
| DELETE | `/api/knowledge/documents/:id` | 删除 |
| POST | `/api/agents/runs` | 提交异步 Agent 任务；默认只读 |
| POST | `/api/agents/approvals/:approvalId/execute` | 确认并执行一个待确认 Agent 动作 |
| GET | `/api/agents/runs/:jobId` | 查询异步 Agent 任务状态 |
| GET  | `/api/usage/summary` | 用量汇总 |
| GET  | `/api/billing/plans` | 套餐列表 |
| GET  | `/api/billing/summary` | 当前工作区订阅与额度 |
| POST | `/api/billing/checkout` | 创建订阅订单 |
| POST | `/api/billing/orders/:id/pay-mock` | 模拟支付成功 |
| POST | `/api/billing/orders/:id/sync` | 主动向支付渠道同步订单状态 |
| POST | `/api/billing/orders/:id/cancel` | 取消待支付订单；支付宝模式下会先请求关单 |
| POST | `/api/billing/orders/:id/refund` | 对已支付订单发起退款 |
| POST | `/api/billing/notify/alipay` | 支付宝异步通知 |

## 后续扩展路线

- 多 Provider 路由（Claude / Gemini / 国产）—— `LlmService.provider` 已预留
- 异步任务（BullMQ + Redis）—— 已用于文档处理和 Agent runs，可继续扩展多步 workflow
- 评估系统（response 质量打分 / A-B 模型对比）
- 内容审核（接入安全治理层）
- Migrations（关闭 `synchronize`，改用 `typeorm migration:generate`）
- HNSW 索引（数据量增长后替换 ivfflat）

## 私有部署 / 合规

企业 PoC 和私有化交付见：`docs/LOCAL_DEPLOYMENT_COMPLIANCE_COOKBOOK.md`

## 内网穿透

在家访问本机服务见：`docs/TUNNEL_ACCESS.md`
