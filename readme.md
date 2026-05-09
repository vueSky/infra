

```mermaid
flowchart TB
    U[用户 / 客户端<br/>Web / App / 小程序] --> API[API Gateway<br/>鉴权 / 限流 / 路由]

    API --> APP[业务服务层<br/>用户系统 / 订单 / 权限 / 计费]
    API --> AGENT[AI 编排层<br/>Agent / Workflow / Prompt 管理]

    AGENT --> MODEL[模型层<br/>OpenAI / Claude / Gemini / 本地模型]
    AGENT --> RAG[RAG 检索层<br/>知识库 / Embedding / 向量检索]
    AGENT --> TOOL[工具调用层<br/>搜索 / 数据库 / API / 插件]

    RAG --> VDB[向量数据库<br/>Pinecone / Milvus / Weaviate / pgvector]
    RAG --> DOC[文档处理<br/>PDF / Word / 网页 / OCR / 分片]

    APP --> DB[业务数据库<br/>PostgreSQL / MySQL]
    APP --> CACHE[缓存<br/>Redis]
    APP --> MQ[消息队列<br/>Kafka / RabbitMQ / SQS]

    AGENT --> LOG[观测与评估<br/>日志 / Trace / 成本 / 质量评估]
    MODEL --> LOG
    RAG --> LOG

    LOG --> OPS[运维监控<br/>Prometheus / Grafana / Sentry]

    API --> SAFE[安全治理<br/>内容审核 / 数据脱敏 / 权限控制]
    SAFE --> AGENT
```

核心分层可以这样理解：

**1. 用户层**：Web、App、小程序、企业后台。
**2. API 层**：负责鉴权、限流、接口路由。
**3. 业务层**：账号、会员、订单、套餐、权限。
**4. AI 编排层**：Prompt、Agent、Workflow、多模型路由。
**5. 模型层**：GPT、Claude、Gemini、开源模型。
**6. RAG 知识库层**：文档解析、分片、Embedding、向量检索。
**7. 工具层**：调用搜索、数据库、第三方 API。
**8. 数据层**：PostgreSQL、Redis、对象存储、向量库。
**9. 观测层**：日志、成本、响应时间、效果评估。
**10. 安全层**：数据脱敏、内容审核、权限隔离。

创业早期推荐最小版本：

```mermaid
flowchart LR
    User[用户] --> Web[前端]
    Web --> Backend[后端 API]
    Backend --> LLM[大模型 API]
    Backend --> DB[PostgreSQL]
    Backend --> Redis[Redis]
    Backend --> Vector[pgvector / 向量库]
    Backend --> Logs[日志与成本监控]
```

这版适合 MVP，后面再加 Agent、Workflow、评估系统和多模型路由。
