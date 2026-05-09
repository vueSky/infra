import { Injectable, OnModuleInit } from '@nestjs/common';
import { AgentService } from '../agent.service';
import { AgentTool, ToolContext } from '../agent.types';
import { ToolRegistry } from '../tool-registry';

@Injectable()
export class GetWorkspaceMetricsTool implements AgentTool, OnModuleInit {
  definition = {
    name: 'get_workspace_metrics',
    description: 'Read workspace metrics from the internal database.',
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
    return JSON.stringify(await this.agent.getWorkspaceMetrics(context.workspaceId), null, 2);
  }
}
