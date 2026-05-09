import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { AgentTool, ToolContext } from '../agent.types';
import { ToolRegistry } from '../tool-registry';

interface LinearIssueResponse {
  data?: {
    issueCreate?: {
      success: boolean;
      issue?: {
        id: string;
        identifier: string;
        title: string;
        url: string;
      } | null;
    };
  };
  errors?: Array<{ message?: string }>;
}

@Injectable()
export class CreateLinearIssueTool implements AgentTool, OnModuleInit {
  requiresSideEffectsApproval = true;
  definition = {
    name: 'create_linear_issue',
    description: 'Create a Linear issue using the configured Linear API key and team ID.',
    parameters: {
      type: 'object' as const,
      properties: {
        title: { type: 'string', description: 'Issue title.' },
        description: { type: 'string', description: 'Issue description in markdown.' },
        teamId: {
          type: 'string',
          description: 'Optional Linear team ID. Falls back to LINEAR_TEAM_ID.',
        },
        priority: {
          type: 'number',
          description: 'Optional priority, usually 0-4.',
        },
      },
      required: ['title'],
    },
  };

  constructor(private readonly registry: ToolRegistry) {}

  onModuleInit() {
    this.registry.register(this);
  }

  async execute(args: Record<string, unknown>, _context: ToolContext) {
    const apiKey = process.env.LINEAR_API_KEY;
    const teamId = String(args.teamId ?? process.env.LINEAR_TEAM_ID ?? '').trim();
    const title = String(args.title ?? '').trim();
    const description = String(args.description ?? '').trim();
    const priority = args.priority == null ? undefined : Number(args.priority);

    if (!apiKey) throw new BadRequestException('LINEAR_API_KEY is not configured');
    if (!teamId) throw new BadRequestException('teamId is required or set LINEAR_TEAM_ID');
    if (!title) throw new BadRequestException('title is required');

    const query = `
      mutation IssueCreate($input: IssueCreateInput!) {
        issueCreate(input: $input) {
          success
          issue {
            id
            identifier
            title
            url
          }
        }
      }
    `;

    const variables = {
      input: {
        teamId,
        title,
        description: description || undefined,
        priority: Number.isFinite(priority) ? priority : undefined,
      },
    };

    const response = await fetch('https://api.linear.app/graphql', {
      method: 'POST',
      headers: {
        Authorization: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    });
    const payload = (await response.json()) as LinearIssueResponse;

    if (!response.ok) {
      throw new Error(`Linear API ${response.status}: ${JSON.stringify(payload)}`);
    }
    if (payload.errors?.length) {
      throw new Error(payload.errors.map((item) => item.message || 'Unknown Linear error').join('; '));
    }
    if (!payload.data?.issueCreate?.success || !payload.data.issueCreate.issue) {
      throw new Error('Linear issueCreate returned unsuccessful result');
    }

    return JSON.stringify(payload.data.issueCreate.issue, null, 2);
  }
}
