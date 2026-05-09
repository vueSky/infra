export const AGENT_RUN_QUEUE = 'agent-run';

export interface AgentRunJobData {
  userId: string;
  workspaceId: string;
  prompt: string;
}
