import { Injectable } from '@nestjs/common';
import { AgentTool, ToolDefinition } from './agent.types';

@Injectable()
export class ToolRegistry {
  private readonly tools = new Map<string, AgentTool>();

  register(tool: AgentTool) {
    this.tools.set(tool.definition.name, tool);
  }

  get(name: string): AgentTool | undefined {
    return this.tools.get(name);
  }

  all(): AgentTool[] {
    return Array.from(this.tools.values());
  }

  definitions(): ToolDefinition[] {
    return this.all().map((t) => t.definition);
  }

  toOpenAITools(): Array<{ type: 'function'; function: ToolDefinition }> {
    return this.definitions().map((d) => ({ type: 'function', function: d }));
  }
}
