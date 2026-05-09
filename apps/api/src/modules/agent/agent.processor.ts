import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { AGENT_RUN_QUEUE, AgentRunJobData } from './agent.constants';
import { AgentService } from './agent.service';

@Processor(AGENT_RUN_QUEUE)
export class AgentProcessor extends WorkerHost {
  constructor(private readonly agent: AgentService) {
    super();
  }

  async process(job: Job<AgentRunJobData>) {
    if (job.name !== 'run') return null;
    return this.agent.runPrompt(job.data.userId, job.data.workspaceId, job.data.prompt);
  }
}
