import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { AgentService } from '../agent.service';
import { AgentTool, ToolContext } from '../agent.types';
import { ToolRegistry } from '../tool-registry';

@Injectable()
export class SearchKnowledgeTool implements AgentTool, OnModuleInit {
  definition = {
    name: 'search_knowledge',
    description: 'Search the workspace knowledge base for relevant chunks.',
    parameters: {
      type: 'object' as const,
      properties: {
        query: {
          type: 'string',
          description: 'Search query for semantic retrieval.',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results, 1-8.',
        },
      },
      required: ['query'],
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
    const query = String(args.query ?? '').trim();
    if (!query) throw new BadRequestException('query is required');
    const limit = Number(args.limit ?? 5);
    return JSON.stringify(await this.agent.searchKnowledge(context.workspaceId, query, limit), null, 2);
  }
}
