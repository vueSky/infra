# Infra 本地部署 / 合规 Cookbook

这份文档面向企业 PoC 和私有化交付，目标是让 Infra 可以在客户自有网络内跑起来，并能回答安全、数据边界、运维和审计问题。

## 1. 部署形态

推荐最小私有化拓扑：

- `apps/api`：NestJS API，负责鉴权、RAG、连接器同步、Agent 工具调用。
- `apps/web`：Next.js Web 控制台。
- `PostgreSQL + pgvector`：业务数据、文档元数据、向量索引。
- `Redis`：BullMQ 队列，处理文档入库、连接器同步、异步 Agent 任务。
- `LLM / Embedding Provider`：可用公网 OpenAI 兼容服务，也可替换为内网模型网关。

内网优先部署建议：

- Web/API/DB/Redis 都部署在客户 VPC 或内网 Kubernetes 集群。
- DB 和 Redis 不开放公网端口。
- API 只暴露给 Web 或客户 API Gateway。
- LLM 调用走客户允许的模型网关，禁止服务端直接访问未审批公网域名。

## 2. 环境变量清单

必填：

```bash
DATABASE_URL=postgresql://infra:infra@postgres:5432/infra?schema=public
REDIS_HOST=redis
REDIS_PORT=6379
JWT_SECRET=<random-strong-secret>
LLM_BASE_URL=<openai-compatible-endpoint>
LLM_API_KEY=<model-api-key>
LLM_CHAT_MODEL=<chat-model>
LLM_EMBEDDING_MODEL=<embedding-model>
LLM_EMBEDDING_DIM=<embedding-dimension>
NEXT_PUBLIC_API_BASE=<api-base-url>
```

Agent / 连接器可选：

```bash
AGENT_MAX_STEPS=6
AGENT_APPROVAL_TTL_MS=600000
AGENT_HTTP_ALLOWLIST=https://internal-api.example.com
LINEAR_API_KEY=
LINEAR_TEAM_ID=
SLACK_WEBHOOK_URL=
```

生产建议：

- `JWT_SECRET` 必须使用 32 字节以上随机值。
- 不要把 GitHub token、Linear token、Slack webhook 写入前端环境变量。
- `.env` 由 Secret Manager、Kubernetes Secret 或客户密钥系统注入。
- `AGENT_HTTP_ALLOWLIST` 必须显式列出允许调用的内部 API base URL。

## 3. 数据边界

系统内主要数据：

- 用户、工作区、成员关系：PostgreSQL。
- 会话消息：PostgreSQL。
- 文档元数据和分片文本：PostgreSQL。
- Embedding 向量：PostgreSQL `document_chunks.embedding`。
- 队列任务：Redis。
- 外部数据源配置：PostgreSQL `data_sources.config`。

注意事项：

- 当前 GitHub token 存在 `data_sources.config`，生产应改为 KMS 加密字段或独立 secret 引用。
- 文档分片文本是明文存储，企业场景应启用磁盘加密、数据库访问控制和备份加密。
- LLM Provider 会收到检索上下文和用户问题；如客户要求数据不出域，必须使用内网模型。

## 4. RAG 与连接器合规

RAG 当前策略：

- 文档入库后异步分片、Embedding、写入 pgvector。
- 检索时采用向量候选 + 关键词候选融合，并限制单文档返回数量，降低重复片段挤占上下文。
- Chat 回答会带引用编号，便于用户追溯来源。

连接器策略：

- URL 连接器支持单页面、PDF、纯文本和 sitemap 批量页面。
- GitHub 连接器支持指定 repo、branch、路径前缀和 token。
- 同步会基于 fingerprint 去重，内容不变不重复 embedding。
- 源端删除的文档会在同步后从本地清理。

企业交付建议：

- 为每个连接器配置最小权限 token。
- GitHub token 只给目标 repo 读取权限。
- sitemap 批量同步设置 `maxPages`，避免误抓全站。
- 对连接器出站域名做网络层 allowlist。

## 5. Agent 安全策略

Agent 工具分两类：

- 只读工具：查询 workspace 指标、列文档、读文档、搜索知识库、列数据源。
- 副作用工具：同步数据源、创建 Linear 工单、发 Slack、写 HTTP API。

默认策略：

- Chat Agent 遇到副作用工具只生成待确认动作。
- 前端展示工具名和参数，用户点击确认后才执行对应 `approvalId`。
- 待确认动作默认 10 分钟过期，由 `AGENT_APPROVAL_TTL_MS` 控制。
- 异步 Agent runs 默认只读，不直接执行副作用动作。

生产建议：

- 将 pending approvals 从内存迁移到数据库。
- 记录审批人、审批时间、工具名、参数摘要和执行结果。
- 对 `http_request` 的 `POST/PUT/PATCH/DELETE` 保持逐次确认。
- 对高风险工具增加 workspace owner 权限校验。

## 6. 备份与恢复

需要备份：

- PostgreSQL 全库。
- Redis 可选；队列任务可重放时不强依赖 Redis 持久化。
- `.env` / secret 配置。

推荐策略：

- PostgreSQL 每日全量备份 + WAL 增量。
- 备份文件加密并保留 7/30/90 天策略。
- 每月至少做一次恢复演练。
- 切换 Embedding 模型维度前，先备份并规划重建 `document_chunks`。

## 7. 企业验收清单

部署验收：

- Web/API 可在内网访问。
- DB/Redis 不暴露公网。
- 健康检查接口通过。
- 文档上传、连接器同步、RAG 问答闭环可用。

安全验收：

- 所有密钥通过 Secret 注入。
- LLM 出站域名符合客户审批。
- 连接器 token 最小权限。
- Agent 副作用动作需要逐条确认。
- HTTP 工具只允许访问 `AGENT_HTTP_ALLOWLIST`。

数据验收：

- 能说明哪些数据会进入 LLM。
- 能删除文档并级联删除分片。
- 能按 workspace 隔离检索范围。
- 能提供备份和恢复方案。

运维验收：

- API、Web、PostgreSQL、Redis 有日志。
- BullMQ 失败任务可观察。
- 文档入库失败会写入 `documents.error`。
- usage 页面可查看 token 和成本估算。

## 8. 当前生产化缺口

短期必须补：

- Secret 加密存储，尤其是 `data_sources.config.token`。
- Agent approvals 落库和审计日志。
- 连接器同步任务的失败重试和速率限制。
- RAG 评测集：固定问题、期望来源、召回命中率、回答引用准确率。

中期建议：

- 多租户级别的出站网络策略。
- 文档级权限继承到 chunk 检索。
- HNSW 索引替代 ivfflat。
- Admin 页面管理连接器、审批和同步日志。
