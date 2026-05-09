import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { AgentService } from '../agent.service';
import { AgentTool, ToolContext } from '../agent.types';
import { ToolRegistry } from '../tool-registry';

@Injectable()
export class ReadDocumentTool implements AgentTool, OnModuleInit {
  definition = {
    name: 'read_document',
    description: 'Read document chunks from a workspace document by documentId.',
    parameters: {
      type: 'object' as const,
      properties: {
        documentId: {
          type: 'string',
          description: 'Workspace document ID.',
        },
        maxChunks: {
          type: 'number',
          description: 'Maximum number of chunks to read, 1-20.',
        },
      },
      required: ['documentId'],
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
    const documentId = String(args.documentId ?? '').trim();
    if (!documentId) throw new BadRequestException('documentId is required');
    const maxChunks = Number(args.maxChunks ?? 8);
    return JSON.stringify(
      await this.agent.readDocument(context.workspaceId, documentId, maxChunks),
      null,
      2,
    );
  }
}
