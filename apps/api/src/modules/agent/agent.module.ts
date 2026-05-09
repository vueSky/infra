import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../../prisma/prisma.module';
import { ConnectorModule } from '../connector/connector.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { LlmModule } from '../llm/llm.module';
import { AGENT_RUN_QUEUE } from './agent.constants';
import { AgentController } from './agent.controller';
import { AgentProcessor } from './agent.processor';
import { AgentService } from './agent.service';
import { ToolRegistry } from './tool-registry';
import { CreateLinearIssueTool } from './tools/create-linear-issue.tool';
import { GetWorkspaceMetricsTool } from './tools/get-workspace-metrics.tool';
import { HttpRequestTool } from './tools/http-request.tool';
import { ListDataSourcesTool } from './tools/list-data-sources.tool';
import { ListWorkspaceDocumentsTool } from './tools/list-workspace-documents.tool';
import { PostToSlackWebhookTool } from './tools/post-to-slack-webhook.tool';
import { ReadDocumentTool } from './tools/read-document.tool';
import { SearchKnowledgeTool } from './tools/search-knowledge.tool';
import { SyncDataSourceTool } from './tools/sync-data-source.tool';

@Module({
  imports: [
    BullModule.registerQueue({
      name: AGENT_RUN_QUEUE,
      defaultJobOptions: {
        attempts: 1,
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 100 },
      },
    }),
    PrismaModule,
    LlmModule,
    KnowledgeModule,
    ConnectorModule,
  ],
  controllers: [AgentController],
  providers: [
    ToolRegistry,
    AgentService,
    AgentProcessor,
    GetWorkspaceMetricsTool,
    ListDataSourcesTool,
    ListWorkspaceDocumentsTool,
    ReadDocumentTool,
    SearchKnowledgeTool,
    SyncDataSourceTool,
    CreateLinearIssueTool,
    PostToSlackWebhookTool,
    HttpRequestTool,
  ],
  exports: [AgentService, ToolRegistry],
})
export class AgentModule {}
