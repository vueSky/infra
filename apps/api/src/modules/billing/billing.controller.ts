import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { Workspace, WorkspaceContext, WorkspaceContextGuard } from '../../common/workspace.guard';
import { BillingService } from './billing.service';
import { CheckoutDto } from './dto/checkout.dto';
import { ManualWebhookDto } from './dto/manual-webhook.dto';
import { RefundOrderDto } from './dto/refund-order.dto';

@ApiTags('Billing')
@ApiBearerAuth('access-token')
@ApiHeader({ name: 'X-Workspace-Id', required: true, description: '当前工作区 ID' })
@Controller('billing')
@UseGuards(JwtAuthGuard, WorkspaceContextGuard)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @ApiOperation({ summary: '可购买套餐列表' })
  @Get('plans')
  plans() {
    return this.billing.listPlans();
  }

  @ApiOperation({ summary: '当前工作区的订阅与额度使用情况' })
  @Get('summary')
  summary(@Workspace() ws: WorkspaceContext) {
    return this.billing.getWorkspaceBilling(ws.id);
  }

  @ApiOperation({ summary: '当前工作区历史订单' })
  @Get('orders')
  orders(@Workspace() ws: WorkspaceContext) {
    return this.billing.listOrders(ws.id);
  }

  @ApiOperation({ summary: '订单详情' })
  @Get('orders/:id')
  order(@Workspace() ws: WorkspaceContext, @Param('id') id: string) {
    return this.billing.getOrder(ws.id, id);
  }

  @ApiOperation({ summary: '主动向支付渠道同步订单状态' })
  @Post('orders/:id/sync')
  syncOrder(@Workspace() ws: WorkspaceContext, @Param('id') id: string) {
    return this.billing.syncOrder(ws.id, id);
  }

  @ApiOperation({ summary: '当前工作区计费事件' })
  @Get('events')
  events(@Workspace() ws: WorkspaceContext) {
    return this.billing.listEvents(ws.id);
  }

  @ApiOperation({ summary: '创建一个套餐订阅订单' })
  @Post('checkout')
  checkout(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Body() dto: CheckoutDto,
  ) {
    return this.billing.checkout(user.id, ws.id, dto.planCode);
  }

  @ApiOperation({ summary: '模拟支付成功（MVP 本地联调）' })
  @Post('orders/:id/pay-mock')
  payMock(@Workspace() ws: WorkspaceContext, @Param('id') id: string) {
    return this.billing.payMock(ws.id, id);
  }

  @ApiOperation({ summary: '取消一个待支付订单' })
  @Post('orders/:id/cancel')
  cancelOrder(@Workspace() ws: WorkspaceContext, @Param('id') id: string) {
    return this.billing.cancelOrder(ws.id, id);
  }

  @ApiOperation({ summary: '对已支付订单发起退款' })
  @Post('orders/:id/refund')
  refundOrder(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
    @Body() dto: RefundOrderDto,
  ) {
    return this.billing.refundOrder(user.id, ws.id, id, dto.amountCents, dto.reason);
  }

  @ApiOperation({ summary: '主动向支付渠道同步退款状态' })
  @Post('refunds/:id/sync')
  syncRefund(@Workspace() ws: WorkspaceContext, @Param('id') id: string) {
    return this.billing.syncRefund(ws.id, id);
  }

  @ApiOperation({ summary: '取消当前订阅（期末生效）' })
  @Post('cancel')
  cancel(@CurrentUser() user: AuthUser, @Workspace() ws: WorkspaceContext) {
    return this.billing.cancelSubscription(user.id, ws.id);
  }

  @ApiOperation({ summary: '手工 webhook 回写订单状态（MVP）' })
  @Post('webhook/manual')
  manualWebhook(@Workspace() ws: WorkspaceContext, @Body() dto: ManualWebhookDto) {
    return this.billing.handleManualWebhook(ws.id, dto);
  }
}
