import { Injectable, OnModuleInit } from '@nestjs/common';
import { AgentService } from '../agent.service';
import { AgentTool, ToolContext } from '../agent.types';
import { ToolRegistry } from '../tool-registry';

@Injectable()
export class ListDataSourcesTool implements AgentTool, OnModuleInit {
  definition = {
    name: 'list_data_sources',
    description: 'List internal data sources available in the current workspace.',
    parameters: {
      type: 'object' as const,
      properties: {},
    },
  };

  constructor(
    private readonly registry: ToolRegistry,
    private readonly agent: AgentService,
  ) {}

  onModuleInit() {
    this.registry.register(this);
  }

  async execute(_: Record<string, unknown>, context: ToolContext) {
    return JSON.stringify(await this.agent.listDataSources(context.workspaceId), null, 2);
  }
}
