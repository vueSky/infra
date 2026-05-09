import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AlipayPagePaymentProvider } from './providers/alipay-page-payment.provider';
import { ManualPaymentProvider } from './providers/manual-payment.provider';

type QuotaSubject = 'members' | 'documents' | 'dataSources' | 'tokens';
type FeatureKey = 'rag' | 'prompts' | 'agent' | 'ragEvals' | 'prioritySupport';

const DEFAULT_PLANS = [
  {
    code: 'free',
    name: '免费版',
    description: '适合个人试用与轻量验证',
    priceMonthlyCents: 0,
    currency: 'CNY',
    tokenQuotaMonthly: 200_000,
    documentQuota: 20,
    memberQuota: 1,
    dataSourceQuota: 2,
    features: {
      rag: true,
      prompts: true,
      agent: false,
      ragEvals: false,
      prioritySupport: false,
    },
  },
  {
    code: 'pro',
    name: '专业版',
    description: '适合小团队日常协作与知识库使用',
    priceMonthlyCents: 9_900,
    currency: 'CNY',
    tokenQuotaMonthly: 3_000_000,
    documentQuota: 500,
    memberQuota: 10,
    dataSourceQuota: 20,
    features: {
      rag: true,
      prompts: true,
      agent: true,
      ragEvals: true,
      prioritySupport: false,
    },
  },
  {
    code: 'team',
    name: '团队版',
    description: '适合商业化部署与高频协作场景',
    priceMonthlyCents: 29_900,
    currency: 'CNY',
    tokenQuotaMonthly: 15_000_000,
    documentQuota: 5_000,
    memberQuota: 50,
    dataSourceQuota: 100,
    features: {
      rag: true,
      prompts: true,
      agent: true,
      ragEvals: true,
      prioritySupport: true,
    },
  },
] as const;

@Injectable()
export class BillingService implements OnModuleInit {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly manualProvider: ManualPaymentProvider,
    private readonly alipayProvider: AlipayPagePaymentProvider,
  ) {}

  async onModuleInit() {
    await this.seedPlans();
    await this.bootstrapFreeSubscriptions();
  }

  listPlans() {
    return this.prisma.plan.findMany({
      where: { isActive: true },
      orderBy: { priceMonthlyCents: 'asc' },
    });
  }

  async getWorkspaceBilling(workspaceId: string) {
    await this.ensureWorkspaceSubscription(workspaceId);
    const [subscription, usage, orders] = await Promise.all([
      this.getActiveSubscription(workspaceId),
      this.getCurrentUsage(workspaceId),
      this.listOrders(workspaceId),
    ]);
    if (!subscription) throw new NotFoundException('工作区订阅不存在');

    return {
      subscription: this.formatSubscription(subscription),
      usage,
      recentOrders: orders.slice(0, 10),
    };
  }

  listOrders(workspaceId: string) {
    return this.prisma.paymentOrder.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      include: { plan: true, refunds: { orderBy: { createdAt: 'desc' } } },
    }).then((rows) =>
      rows.map((row) => ({
        id: row.id,
        planCode: row.plan.code,
        planName: row.plan.name,
        amountCents: row.amountCents,
        currency: row.currency,
        status: row.status,
        provider: row.provider,
        providerOrderId: row.providerOrderId,
        checkoutUrl: row.checkoutUrl,
        paidAt: row.paidAt,
        expiresAt: row.expiresAt,
        refundedAmountCents: row.refunds
          .filter((refund) => refund.status === 'succeeded')
          .reduce((sum, refund) => sum + refund.amountCents, 0),
        latestRefundStatus: row.refunds[0]?.status ?? null,
        refunds: row.refunds.map((refund) => ({
          id: refund.id,
          amountCents: refund.amountCents,
          status: refund.status,
          reason: refund.reason,
          provider: refund.provider,
          refundRequestId: refund.refundRequestId,
          refundedAt: refund.refundedAt,
          createdAt: refund.createdAt,
          error: refund.error,
        })),
        createdAt: row.createdAt,
      })),
    );
  }

  async getOrder(workspaceId: string, orderId: string) {
    const order = await this.prisma.paymentOrder.findFirst({
      where: { id: orderId, workspaceId },
      include: { plan: true, refunds: { orderBy: { createdAt: 'desc' } } },
    });
    if (!order) throw new NotFoundException('订单不存在');
    return {
      id: order.id,
      planCode: order.plan.code,
      planName: order.plan.name,
      amountCents: order.amountCents,
      currency: order.currency,
      status: order.status,
      provider: order.provider,
      providerOrderId: order.providerOrderId,
      checkoutUrl: order.checkoutUrl,
      paidAt: order.paidAt,
      expiresAt: order.expiresAt,
      refundedAmountCents: order.refunds
        .filter((refund) => refund.status === 'succeeded')
        .reduce((sum, refund) => sum + refund.amountCents, 0),
      refunds: order.refunds.map((refund) => ({
        id: refund.id,
        amountCents: refund.amountCents,
        status: refund.status,
        reason: refund.reason,
        provider: refund.provider,
        refundRequestId: refund.refundRequestId,
        refundedAt: refund.refundedAt,
        createdAt: refund.createdAt,
        error: refund.error,
      })),
      createdAt: order.createdAt,
    };
  }

  async syncOrder(workspaceId: string, orderId: string) {
    const order = await this.prisma.paymentOrder.findFirst({
      where: { id: orderId, workspaceId },
      include: { plan: true },
    });
    if (!order) throw new NotFoundException('订单不存在');
    if (order.status !== 'pending') return this.getOrder(workspaceId, orderId);
    if (order.provider !== 'alipay') return this.getOrder(workspaceId, orderId);

    const result = await this.alipayProvider.queryTrade?.({
      orderId: order.id,
      providerOrderId: order.providerOrderId,
    });
    if (!result) return this.getOrder(workspaceId, orderId);

    await this.recordEvent(workspaceId, 'payment_query_polled', {
      orderId: order.id,
      tradeStatus: result.tradeStatus ?? null,
      providerTradeNo: result.providerTradeNo ?? null,
    }, order.id);

    if (result.success && ['TRADE_SUCCESS', 'TRADE_FINISHED'].includes(result.tradeStatus ?? '')) {
      await this.handleManualWebhook(workspaceId, {
        orderId: order.id,
        status: 'paid',
        providerOrderId: result.providerTradeNo ?? order.providerOrderId ?? undefined,
      });
    }

    return this.getOrder(workspaceId, orderId);
  }

  listEvents(workspaceId: string) {
    return this.prisma.billingEvent.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  async checkout(userId: string, workspaceId: string, planCode: string) {
    const plan = await this.prisma.plan.findUnique({
      where: { code: planCode.trim().toLowerCase() },
    });
    if (!plan || !plan.isActive) throw new NotFoundException('套餐不存在');

    await this.ensureWorkspaceSubscription(workspaceId);
    const current = await this.getActiveSubscription(workspaceId);
    if (!current) throw new NotFoundException('当前订阅不存在');
    if (current.plan.code === plan.code && current.status === 'active') {
      throw new BadRequestException('当前工作区已在使用该套餐');
    }

    if (plan.priceMonthlyCents === 0) {
      const subscription = await this.activatePlan(workspaceId, plan.id, {
        provider: 'manual',
        reason: 'downgrade_to_free',
        actorUserId: userId,
      });
      return { mode: 'activated', subscription: this.formatSubscription(subscription) };
    }

    const draftOrderId = randomUUID();
    const provider = this.resolvePaymentProvider();
    const session = await provider.createCheckoutSession({
      orderId: draftOrderId,
      planCode: plan.code,
      amountCents: plan.priceMonthlyCents,
      subject: `Infra ${plan.name} 订阅`,
    });

    const order = await this.prisma.paymentOrder.create({
      data: {
        id: draftOrderId,
        workspaceId,
        planId: plan.id,
        subscriptionId: current.id,
        amountCents: plan.priceMonthlyCents,
        currency: plan.currency,
        status: 'pending',
        provider: provider.name,
        providerOrderId: session.providerOrderId,
        checkoutUrl: session.checkoutUrl,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
      include: { plan: true },
    });

    await this.recordEvent(workspaceId, 'checkout_created', {
      actorUserId: userId,
      orderId: order.id,
      planCode: plan.code,
      amountCents: order.amountCents,
    }, order.id);

    return {
      mode: 'pending_payment',
      order: {
        id: order.id,
        planCode: order.plan.code,
        planName: order.plan.name,
        amountCents: order.amountCents,
        currency: order.currency,
        provider: order.provider,
        checkoutUrl: order.checkoutUrl,
        expiresAt: order.expiresAt,
        status: order.status,
      },
    };
  }

  async handleAlipayNotification(payload: Record<string, string>) {
    if (this.alipayProvider.name !== 'alipay' || !this.alipayProvider.isConfigured()) {
      return false;
    }
    if (!this.alipayProvider.verifyNotification(payload)) {
      return false;
    }

    const orderId = payload.out_trade_no;
    const tradeStatus = payload.trade_status;
    if (!orderId || !tradeStatus) return false;
    if (!['TRADE_SUCCESS', 'TRADE_FINISHED'].includes(tradeStatus)) return true;

    const order = await this.prisma.paymentOrder.findFirst({
      where: { id: orderId },
      include: { plan: true },
    });
    if (!order) return false;

    const paidAmount = Number(payload.total_amount ?? '0');
    if (Math.abs(paidAmount - order.amountCents / 100) > 0.001) {
      await this.recordEvent(order.workspaceId, 'payment_amount_mismatch', {
        orderId: order.id,
        expected: order.amountCents,
        got: payload.total_amount,
      }, order.id);
      return false;
    }

    if (order.status === 'paid') return true;
    await this.handleManualWebhook(order.workspaceId, {
      orderId: order.id,
      status: 'paid',
      providerOrderId: payload.trade_no ?? payload.out_trade_no,
    });
    return true;
  }

  async payMock(workspaceId: string, orderId: string) {
    if (this.resolvePaymentProvider().name !== 'manual') {
      throw new BadRequestException('当前支付提供方不是 manual，不能使用模拟支付');
    }
    return this.handleManualWebhook(workspaceId, { orderId, status: 'paid' });
  }

  async cancelOrder(workspaceId: string, orderId: string) {
    const order = await this.prisma.paymentOrder.findFirst({
      where: { id: orderId, workspaceId },
    });
    if (!order) throw new NotFoundException('订单不存在');
    if (order.status !== 'pending') {
      throw new BadRequestException('仅待支付订单可取消');
    }
    if (order.provider === 'alipay') {
      const closed = await this.alipayProvider.closeTrade?.({
        orderId: order.id,
        providerOrderId: order.providerOrderId,
      });
      await this.recordEvent(workspaceId, 'payment_close_requested', {
        orderId: order.id,
        success: closed?.success ?? false,
      }, order.id);
      if (!closed?.success) {
        throw new BadRequestException('支付宝关单失败，请稍后重试');
      }
    }
    const updated = await this.prisma.paymentOrder.update({
      where: { id: order.id },
      data: { status: 'canceled' },
    });
    await this.recordEvent(workspaceId, 'order_canceled', {
      orderId: order.id,
      provider: order.provider,
    }, order.id);
    return {
      id: updated.id,
      status: updated.status,
    };
  }

  async refundOrder(
    userId: string,
    workspaceId: string,
    orderId: string,
    amountCents?: number,
    reason?: string,
  ) {
    const order = await this.prisma.paymentOrder.findFirst({
      where: { id: orderId, workspaceId },
      include: { refunds: true, plan: true },
    });
    if (!order) throw new NotFoundException('订单不存在');
    if (order.status !== 'paid') throw new BadRequestException('仅已支付订单可退款');

    const refundedAmountCents = order.refunds
      .filter((refund) => refund.status === 'succeeded')
      .reduce((sum, refund) => sum + refund.amountCents, 0);
    const refundableAmountCents = order.amountCents - refundedAmountCents;
    if (refundableAmountCents <= 0) {
      throw new BadRequestException('该订单已无可退款余额');
    }

    const targetAmount = amountCents ?? refundableAmountCents;
    if (targetAmount <= 0 || targetAmount > refundableAmountCents) {
      throw new BadRequestException(`退款金额无效，当前最多可退 ${refundableAmountCents} 分`);
    }

    const refundRequestId = randomUUID();
    const provider = this.getProviderByName(order.provider);
    const created = await this.prisma.paymentRefund.create({
      data: {
        workspaceId,
        orderId: order.id,
        amountCents: targetAmount,
        status: 'pending',
        reason: (reason ?? '').trim(),
        provider: order.provider,
        refundRequestId,
      },
    });

    await this.recordEvent(workspaceId, 'refund_created', {
      actorUserId: userId,
      orderId: order.id,
      refundId: created.id,
      amountCents: targetAmount,
    }, order.id);

    try {
      const result = await provider.refundTrade?.({
        orderId: order.id,
        providerOrderId: order.providerOrderId,
        refundRequestId,
        amountCents: targetAmount,
        reason: (reason ?? '').trim() || undefined,
      });
      if (!result?.success) {
        throw new Error('退款失败');
      }

      const updated = await this.prisma.paymentRefund.update({
        where: { id: created.id },
        data: {
          status: 'succeeded',
          providerRefundId: result.providerRefundId ?? refundRequestId,
          refundedAt: new Date(),
          raw: result.raw as Prisma.InputJsonValue,
        },
      });

      await this.recordEvent(workspaceId, 'refund_succeeded', {
        actorUserId: userId,
        orderId: order.id,
        refundId: updated.id,
        amountCents: updated.amountCents,
      }, order.id);

      return {
        id: updated.id,
        orderId: order.id,
        status: updated.status,
        amountCents: updated.amountCents,
        refundRequestId,
        refundedAt: updated.refundedAt,
      };
    } catch (e) {
      const message = (e as Error).message;
      await this.prisma.paymentRefund.update({
        where: { id: created.id },
        data: {
          status: 'failed',
          error: message,
        },
      });
      await this.recordEvent(workspaceId, 'refund_failed', {
        actorUserId: userId,
        orderId: order.id,
        refundId: created.id,
        error: message,
      }, order.id);
      throw new BadRequestException(message);
    }
  }

  async syncRefund(workspaceId: string, refundId: string) {
    const refund = await this.prisma.paymentRefund.findFirst({
      where: { id: refundId, workspaceId },
      include: { order: true },
    });
    if (!refund) throw new NotFoundException('退款记录不存在');
    if (refund.provider !== 'alipay' || refund.status !== 'pending') {
      return this.getRefundView(refund);
    }

    const result = await this.alipayProvider.queryRefundTrade?.({
      orderId: refund.orderId,
      providerOrderId: refund.order.providerOrderId,
      refundRequestId: refund.refundRequestId,
    });
    if (!result) return this.getRefundView(refund);

    await this.recordEvent(workspaceId, 'refund_query_polled', {
      refundId: refund.id,
      refundStatus: result.refundStatus ?? null,
    }, refund.orderId);

    if (result.success && result.refundStatus === 'REFUND_SUCCESS') {
      const updated = await this.prisma.paymentRefund.update({
        where: { id: refund.id },
        data: {
          status: 'succeeded',
          refundedAt: refund.refundedAt ?? new Date(),
          raw: result.raw as Prisma.InputJsonValue,
        },
      });
      return this.getRefundView(updated);
    }

    if (result.success && result.refundStatus === 'REFUND_FAIL') {
      const updated = await this.prisma.paymentRefund.update({
        where: { id: refund.id },
        data: {
          status: 'failed',
          error: '支付宝退款失败',
          raw: result.raw as Prisma.InputJsonValue,
        },
      });
      return this.getRefundView(updated);
    }

    return this.getRefundView(refund);
  }

  async handleManualWebhook(
    workspaceId: string,
    payload: { orderId: string; status: 'paid' | 'failed' | 'canceled'; providerOrderId?: string },
  ) {
    const order = await this.prisma.paymentOrder.findFirst({
      where: { id: payload.orderId, workspaceId },
      include: { plan: true },
    });
    if (!order) throw new NotFoundException('订单不存在');
    if (order.status !== 'pending') return { orderId: order.id, status: order.status };

    if (payload.status === 'paid') {
      const subscription = await this.activatePlan(workspaceId, order.planId, {
        provider: order.provider,
        providerSubscriptionId: payload.providerOrderId ?? order.providerOrderId ?? order.id,
        actorUserId: 'webhook',
        reason: 'payment_paid',
      });
      await this.prisma.paymentOrder.update({
        where: { id: order.id },
        data: {
          status: 'paid',
          paidAt: new Date(),
          providerOrderId: payload.providerOrderId ?? order.providerOrderId,
          subscriptionId: subscription.id,
        },
      });
      await this.recordEvent(workspaceId, 'payment_paid', {
        orderId: order.id,
        planCode: order.plan.code,
      }, order.id);
      return { orderId: order.id, status: 'paid', subscription: this.formatSubscription(subscription) };
    }

    await this.prisma.paymentOrder.update({
      where: { id: order.id },
      data: { status: payload.status },
    });
    await this.recordEvent(workspaceId, `payment_${payload.status}`, {
      orderId: order.id,
      planCode: order.plan.code,
    }, order.id);
    return { orderId: order.id, status: payload.status };
  }

  async cancelSubscription(userId: string, workspaceId: string) {
    const subscription = await this.getActiveSubscription(workspaceId);
    if (!subscription) throw new NotFoundException('订阅不存在');
    if (subscription.plan.code === 'free') throw new BadRequestException('免费版无需取消');

    const updated = await this.prisma.workspaceSubscription.update({
      where: { id: subscription.id },
      data: {
        cancelAtPeriodEnd: true,
        canceledAt: new Date(),
      },
      include: { plan: true },
    });
    await this.recordEvent(workspaceId, 'subscription_canceled', {
      actorUserId: userId,
      subscriptionId: updated.id,
      planCode: updated.plan.code,
    });
    return this.formatSubscription(updated);
  }

  async ensureWithinQuota(
    workspaceId: string,
    subject: QuotaSubject,
    delta = 1,
    opts: { estimatedTokens?: number } = {},
  ) {
    await this.ensureWorkspaceSubscription(workspaceId);
    const [subscription, usage] = await Promise.all([
      this.getActiveSubscription(workspaceId),
      this.getCurrentUsage(workspaceId),
    ]);
    if (!subscription) throw new NotFoundException('订阅不存在');

    const plan = subscription.plan;
    const target = {
      members: { used: usage.members.used, quota: plan.memberQuota, label: '成员数' },
      documents: { used: usage.documents.used, quota: plan.documentQuota, label: '文档数' },
      dataSources: { used: usage.dataSources.used, quota: plan.dataSourceQuota, label: '数据源数' },
      tokens: { used: usage.tokens.used, quota: plan.tokenQuotaMonthly, label: '月度 Token' },
    }[subject];
    const projected = subject === 'tokens'
      ? usage.tokens.used + (opts.estimatedTokens ?? delta)
      : target.used + delta;
    if (projected > target.quota) {
      throw new ForbiddenException(`${target.label}已达套餐上限，请升级订阅`);
    }
  }

  async assertFeatureEnabled(workspaceId: string, feature: FeatureKey) {
    const subscription = await this.ensureWorkspaceSubscription(workspaceId);
    const features = this.toFeatureMap(subscription.plan.features);
    if (!features[feature]) {
      throw new ForbiddenException(`当前套餐未开通 ${feature} 能力，请升级订阅`);
    }
  }

  async ensureWorkspaceSubscription(workspaceId: string) {
    const existing = await this.getActiveSubscription(workspaceId);
    if (existing) return existing;

    const freePlan = await this.prisma.plan.findUnique({ where: { code: 'free' } });
    if (!freePlan) throw new NotFoundException('默认免费套餐不存在');

    return this.prisma.workspaceSubscription.create({
      data: {
        workspaceId,
        planId: freePlan.id,
        status: 'active',
        billingCycle: 'monthly',
        currentPeriodStart: new Date(),
        currentPeriodEnd: this.addDays(new Date(), 30),
        provider: 'system',
      },
      include: { plan: true },
    });
  }

  private async getActiveSubscription(workspaceId: string) {
    return this.prisma.workspaceSubscription.findFirst({
      where: {
        workspaceId,
        status: { in: ['active', 'canceled', 'past_due'] },
      },
      orderBy: [{ currentPeriodEnd: 'desc' }, { createdAt: 'desc' }],
      include: { plan: true },
    });
  }

  private async activatePlan(
    workspaceId: string,
    planId: string,
    opts: {
      provider: string;
      providerSubscriptionId?: string;
      actorUserId: string;
      reason: string;
    },
  ) {
    const now = new Date();
    const subscription = await this.prisma.$transaction(async (tx) => {
      await tx.workspaceSubscription.updateMany({
        where: { workspaceId, status: { in: ['active', 'past_due'] } },
        data: { status: 'expired', updatedAt: now },
      });

      return tx.workspaceSubscription.create({
        data: {
          workspaceId,
          planId,
          status: 'active',
          billingCycle: 'monthly',
          startedAt: now,
          currentPeriodStart: now,
          currentPeriodEnd: this.addDays(now, 30),
          cancelAtPeriodEnd: false,
          canceledAt: null,
          provider: opts.provider,
          providerSubscriptionId: opts.providerSubscriptionId,
        },
        include: { plan: true },
      });
    });

    await this.recordEvent(workspaceId, 'subscription_activated', {
      actorUserId: opts.actorUserId,
      subscriptionId: subscription.id,
      planCode: subscription.plan.code,
      reason: opts.reason,
    });
    return subscription;
  }

  private async getCurrentUsage(workspaceId: string) {
    const subscription = await this.getActiveSubscription(workspaceId);
    if (!subscription) throw new NotFoundException('订阅不存在');

    const [documentCount, memberCount, dataSourceCount, tokenAgg] = await Promise.all([
      this.prisma.document.count({ where: { workspaceId } }),
      this.prisma.workspaceMember.count({ where: { workspaceId } }),
      this.prisma.dataSource.count({ where: { workspaceId } }),
      this.prisma.usageLog.aggregate({
        where: {
          workspaceId,
          createdAt: { gte: subscription.currentPeriodStart },
        },
        _sum: { totalTokens: true, costUsd: true },
      }),
    ]);

    return {
      periodStart: subscription.currentPeriodStart,
      periodEnd: subscription.currentPeriodEnd,
      documents: { used: documentCount, quota: subscription.plan.documentQuota },
      members: { used: memberCount, quota: subscription.plan.memberQuota },
      dataSources: { used: dataSourceCount, quota: subscription.plan.dataSourceQuota },
      tokens: {
        used: tokenAgg._sum.totalTokens ?? 0,
        quota: subscription.plan.tokenQuotaMonthly,
        costUsd: tokenAgg._sum.costUsd ?? 0,
      },
    };
  }

  private formatSubscription(subscription: {
    id: string;
    status: string;
    billingCycle: string;
    startedAt: Date;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    cancelAtPeriodEnd: boolean;
    canceledAt: Date | null;
    provider: string;
    plan: {
      code: string;
      name: string;
      description: string;
      currency: string;
      priceMonthlyCents: number;
      tokenQuotaMonthly: number;
      documentQuota: number;
      memberQuota: number;
      dataSourceQuota: number;
      features: Prisma.JsonValue;
    };
  }) {
    return {
      id: subscription.id,
      status: subscription.status,
      billingCycle: subscription.billingCycle,
      startedAt: subscription.startedAt,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      canceledAt: subscription.canceledAt,
      provider: subscription.provider,
      plan: {
        code: subscription.plan.code,
        name: subscription.plan.name,
        description: subscription.plan.description,
        currency: subscription.plan.currency,
        priceMonthlyCents: subscription.plan.priceMonthlyCents,
        tokenQuotaMonthly: subscription.plan.tokenQuotaMonthly,
        documentQuota: subscription.plan.documentQuota,
        memberQuota: subscription.plan.memberQuota,
        dataSourceQuota: subscription.plan.dataSourceQuota,
        features: subscription.plan.features,
      },
    };
  }

  private async seedPlans() {
    for (const plan of DEFAULT_PLANS) {
      await this.prisma.plan.upsert({
        where: { code: plan.code },
        create: {
          ...plan,
          features: plan.features as Prisma.InputJsonValue,
        },
        update: {
          name: plan.name,
          description: plan.description,
          priceMonthlyCents: plan.priceMonthlyCents,
          currency: plan.currency,
          tokenQuotaMonthly: plan.tokenQuotaMonthly,
          documentQuota: plan.documentQuota,
          memberQuota: plan.memberQuota,
          dataSourceQuota: plan.dataSourceQuota,
          features: plan.features as Prisma.InputJsonValue,
          isActive: true,
        },
      });
    }
  }

  private async bootstrapFreeSubscriptions() {
    const workspaces = await this.prisma.workspace.findMany({ select: { id: true } });
    for (const workspace of workspaces) {
      try {
        await this.ensureWorkspaceSubscription(workspace.id);
      } catch (e) {
        this.logger.warn(`bootstrap subscription skipped for ${workspace.id}: ${(e as Error).message}`);
      }
    }
  }

  private async recordEvent(
    workspaceId: string,
    type: string,
    payload: Record<string, unknown>,
    orderId?: string,
  ) {
    await this.prisma.billingEvent.create({
      data: {
        workspaceId,
        orderId: orderId ?? null,
        type,
        payload: payload as Prisma.InputJsonValue,
      },
    });
  }

  private addDays(date: Date, days: number) {
    return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
  }

  private resolvePaymentProvider() {
    const provider = (process.env.BILLING_PROVIDER ?? 'manual').trim().toLowerCase();
    return this.getProviderByName(provider);
  }

  private getProviderByName(provider: string) {
    if (provider === 'alipay') {
      if (!this.alipayProvider.isConfigured()) {
        throw new BadRequestException('支付宝支付未完成配置，请检查 ALIPAY_* 环境变量');
      }
      return this.alipayProvider;
    }
    return this.manualProvider;
  }

  private toFeatureMap(value: Prisma.JsonValue): Record<string, boolean> {
    return (value && typeof value === 'object' ? value : {}) as Record<string, boolean>;
  }

  private getRefundView(refund: {
    id: string;
    orderId?: string;
    amountCents: number;
    status: string;
    reason: string;
    provider: string;
    refundRequestId: string;
    refundedAt: Date | null;
    createdAt?: Date;
    error?: string | null;
  }) {
    return {
      id: refund.id,
      orderId: refund.orderId,
      amountCents: refund.amountCents,
      status: refund.status,
      reason: refund.reason,
      provider: refund.provider,
      refundRequestId: refund.refundRequestId,
      refundedAt: refund.refundedAt,
      createdAt: refund.createdAt,
      error: refund.error ?? null,
    };
  }
}
