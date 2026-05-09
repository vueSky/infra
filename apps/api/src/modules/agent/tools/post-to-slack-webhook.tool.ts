import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { AgentTool, ToolContext } from '../agent.types';
import { ToolRegistry } from '../tool-registry';

@Injectable()
export class PostToSlackWebhookTool implements AgentTool, OnModuleInit {
  requiresSideEffectsApproval = true;
  definition = {
    name: 'post_to_slack_webhook',
    description: 'Send a message to Slack using the configured incoming webhook URL.',
    parameters: {
      type: 'object' as const,
      properties: {
        text: { type: 'string', description: 'Slack message text.' },
      },
      required: ['text'],
    },
  };

  constructor(private readonly registry: ToolRegistry) {}

  onModuleInit() {
    this.registry.register(this);
  }

  async execute(args: Record<string, unknown>, _context: ToolContext) {
    const webhookUrl = process.env.SLACK_WEBHOOK_URL;
    const text = String(args.text ?? '').trim();

    if (!webhookUrl) throw new BadRequestException('SLACK_WEBHOOK_URL is not configured');
    if (!text) throw new BadRequestException('text is required');

    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const body = await response.text();
    if (!response.ok) {
      throw new Error(`Slack webhook ${response.status}: ${body}`);
    }

    return JSON.stringify({ ok: true, response: body || 'ok' }, null, 2);
  }
}
