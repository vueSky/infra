import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { AgentTool, ToolContext } from '../agent.types';
import { ToolRegistry } from '../tool-registry';

function normalizeBaseUrl(url: string) {
  return url.trim().replace(/\/+$/, '');
}

function parseAllowlist() {
  return String(process.env.AGENT_HTTP_ALLOWLIST ?? '')
    .split(',')
    .map((item) => normalizeBaseUrl(item))
    .filter(Boolean);
}

@Injectable()
export class HttpRequestTool implements AgentTool, OnModuleInit {
  requiresSideEffectsApproval(args: Record<string, unknown>) {
    const method = String(args.method ?? 'GET').toUpperCase();
    return method !== 'GET';
  }

  definition = {
    name: 'http_request',
    description:
      'Call an allowlisted external HTTP endpoint. Supports GET, POST, PUT, PATCH, DELETE.',
    parameters: {
      type: 'object' as const,
      properties: {
        method: {
          type: 'string',
          description: 'HTTP method.',
          enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
        },
        url: {
          type: 'string',
          description: 'Absolute request URL. Must match AGENT_HTTP_ALLOWLIST.',
        },
        headers: {
          type: 'object',
          description: 'Optional JSON object of request headers.',
        },
        body: {
          type: 'string',
          description: 'Optional raw request body; usually JSON string.',
        },
      },
      required: ['method', 'url'],
    },
  };

  constructor(private readonly registry: ToolRegistry) {}

  onModuleInit() {
    this.registry.register(this);
  }

  async execute(args: Record<string, unknown>, _context: ToolContext) {
    const method = String(args.method ?? 'GET').toUpperCase();
    const url = String(args.url ?? '').trim();
    const headers = this.normalizeHeaders(args.headers);
    const body = args.body == null ? undefined : String(args.body);
    const allowlist = parseAllowlist();

    if (!url) throw new BadRequestException('url is required');
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      throw new BadRequestException(`Unsupported method: ${method}`);
    }
    if (allowlist.length === 0) {
      throw new BadRequestException('AGENT_HTTP_ALLOWLIST is not configured');
    }
    if (
      !allowlist.some(
        (allowed) =>
          url === allowed || url.startsWith(`${allowed}/`) || url.startsWith(`${allowed}?`),
      )
    ) {
      throw new BadRequestException(`URL is not allowlisted: ${url}`);
    }

    const response = await fetch(url, {
      method,
      headers,
      body: method === 'GET' || body == null ? undefined : body,
    });
    const responseText = await response.text();

    return JSON.stringify(
      {
        ok: response.ok,
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        body: responseText.length > 4000 ? `${responseText.slice(0, 4000)}...` : responseText,
      },
      null,
      2,
    );
  }

  private normalizeHeaders(input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
    const headers = Object.entries(input as Record<string, unknown>).reduce<Record<string, string>>(
      (acc, [key, value]) => {
        if (value != null) acc[key] = String(value);
        return acc;
      },
      {},
    );
    return Object.keys(headers).length > 0 ? headers : undefined;
  }
}
