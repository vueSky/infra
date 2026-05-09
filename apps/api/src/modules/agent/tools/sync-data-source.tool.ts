import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { AgentService } from '../agent.service';
import { AgentTool, ToolContext } from '../agent.types';
import { ToolRegistry } from '../tool-registry';

@Injectable()
export class SyncDataSourceTool implements AgentTool, OnModuleInit {
  requiresSideEffectsApproval = true;
  definition = {
    name: 'sync_data_source',
    description: 'Trigger an internal data-source sync job by sourceId.',
    parameters: {
      type: 'object' as const,
      properties: {
        sourceId: {
          type: 'string',
          description: 'Data source ID in the current workspace.',
        },
      },
      required: ['sourceId'],
    },
  };

  constructor(
    private readonly registry: ToolRegistry,
    private readonly agent: AgentService,
  ) {}

  onModuleInit() {
    this.registry.register(this);
  }

  async execute(args: Record<string, unknown>, context: ToolContext) {
    const sourceId = String(args.sourceId ?? '').trim();
    if (!sourceId) throw new BadRequestException('sourceId is required');
    return JSON.stringify(
      await this.agent.syncSource(context.userId, context.workspaceId, sourceId),
      null,
      2,
    );
  }
}
