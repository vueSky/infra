import { Module } from '@nestjs/common';
import { OnModuleInit } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { CONNECTOR_SYNC_QUEUE } from './connector.constants';
import { ConnectorController } from './connector.controller';
import { ConnectorService } from './connector.service';
import { ConnectorSyncProcessor } from './connector.processor';
import { GithubConnector } from './connectors/github.connector';
import { UrlConnector } from './connectors/url.connector';

@Module({
  imports: [
    KnowledgeModule,
    BullModule.registerQueue({
      name: CONNECTOR_SYNC_QUEUE,
      defaultJobOptions: {
        attempts: 1,
        removeOnComplete: { count: 50 },
        removeOnFail: { count: 100 },
      },
    }),
  ],
  controllers: [ConnectorController],
  providers: [ConnectorService, ConnectorSyncProcessor, UrlConnector, GithubConnector],
  exports: [ConnectorService],
})
export class ConnectorModule implements OnModuleInit {
  constructor(private readonly connectors: ConnectorService) {}

  async onModuleInit() {
    await this.connectors.bootstrapSchedules();
  }
}
