import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { join } from 'path';

import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { LlmModule } from './modules/llm/llm.module';
import { ChatModule } from './modules/chat/chat.module';
import { KnowledgeModule } from './modules/knowledge/knowledge.module';
import { UsageModule } from './modules/usage/usage.module';
import { HealthModule } from './modules/health/health.module';
import { WorkspaceModule } from './modules/workspace/workspace.module';
import { PromptModule } from './modules/prompt/prompt.module';
import { ConnectorModule } from './modules/connector/connector.module';
import { AgentModule } from './modules/agent/agent.module';
import { RagEvalModule } from './modules/rag-eval/rag-eval.module';
import { BullBoardAppModule } from './modules/bull-board/bull-board.module';
import { BillingModule } from './modules/billing/billing.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [join(process.cwd(), '../../.env'), join(process.cwd(), '.env')],
    }),
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST ?? 'localhost',
        port: Number(process.env.REDIS_PORT ?? 6379),
      },
    }),
    PrismaModule,
    BillingModule,
    WorkspaceModule,
    AuthModule,
    UsersModule,
    LlmModule,
    PromptModule,
    ChatModule,
    KnowledgeModule,
    ConnectorModule,
    AgentModule,
    RagEvalModule,
    UsageModule,
    HealthModule,
    BullBoardAppModule,
  ],
})
export class AppModule {}
