import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';
import { AuthUser, CurrentUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { Workspace, WorkspaceContext, WorkspaceContextGuard } from '../../common/workspace.guard';
import { BillingService } from '../billing/billing.service';
import { AGENT_RUN_QUEUE, AgentRunJobData } from './agent.constants';
import { AgentService } from './agent.service';

class CreateAgentRunDto {
  @IsString()
  @MinLength(1)
  prompt!: string;
}

@ApiTags('Agent')
@ApiBearerAuth('access-token')
@ApiHeader({ name: 'X-Workspace-Id', required: true, description: '当前工作区 ID' })
@Controller('agents')
@UseGuards(JwtAuthGuard, WorkspaceContextGuard)
export class AgentController {
  constructor(
    @InjectQueue(AGENT_RUN_QUEUE) private readonly agentQueue: Queue<AgentRunJobData>,
    private readonly agent: AgentService,
    private readonly billing: BillingService,
  ) {}

  @ApiOperation({ summary: '提交异步 Agent 任务' })
  @Post('runs')
  async createRun(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Body() dto: CreateAgentRunDto,
  ) {
    await this.billing.assertFeatureEnabled(ws.id, 'agent');
    const job = await this.agentQueue.add('run', {
      userId: user.id,
      workspaceId: ws.id,
      prompt: dto.prompt,
    });
    return { jobId: String(job.id), status: 'queued' };
  }

  @ApiOperation({ summary: '查询异步 Agent 任务状态' })
  @Get('runs/:jobId')
  async getRun(@Param('jobId') jobId: string) {
    const job = await this.agentQueue.getJob(jobId);
    if (!job) {
      return { jobId, status: 'missing' };
    }
    const [state, result, failedReason] = await Promise.all([
      job.getState(),
      job.returnvalue,
      job.failedReason,
    ]);
    return {
      jobId,
      status: state,
      result: result ?? null,
      error: failedReason || null,
    };
  }

  @ApiOperation({ summary: '确认并执行一个待确认 Agent 动作' })
  @Post('approvals/:approvalId/execute')
  executeApproval(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Param('approvalId') approvalId: string,
  ) {
    return this.agent.executePendingApproval(user.id, ws.id, approvalId);
  }
}
