import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { BullBoardModule } from '@bull-board/nestjs';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { KNOWLEDGE_INGEST_QUEUE } from '../knowledge/knowledge.constants';
import { CONNECTOR_SYNC_QUEUE } from '../connector/connector.constants';
import { AGENT_RUN_QUEUE } from '../agent/agent.constants';

@Module({
  imports: [
    BullModule.registerQueue(
      { name: KNOWLEDGE_INGEST_QUEUE },
      { name: CONNECTOR_SYNC_QUEUE },
      { name: AGENT_RUN_QUEUE },
    ),
    BullBoardModule.forRoot({
      route: '/admin/queues',
      adapter: ExpressAdapter,
    }),
    BullBoardModule.forFeature(
      { name: KNOWLEDGE_INGEST_QUEUE, adapter: BullMQAdapter },
      { name: CONNECTOR_SYNC_QUEUE, adapter: BullMQAdapter },
      { name: AGENT_RUN_QUEUE, adapter: BullMQAdapter },
    ),
  ],
})
export class BullBoardAppModule {}
