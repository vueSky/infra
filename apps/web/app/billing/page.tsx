'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown, ChevronRight, CreditCard, Coins, Files, Database, Users, Sparkles } from 'lucide-react';
import { ApiError, api, hasToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface Plan {
  id: string;
  code: string;
  name: string;
  description: string;
  priceMonthlyCents: number;
  currency: string;
  tokenQuotaMonthly: number;
  documentQuota: number;
  memberQuota: number;
  dataSourceQuota: number;
  features: Record<string, boolean>;
}

interface BillingSummary {
  subscription: {
    id: string;
    status: string;
    currentPeriodStart: string;
    currentPeriodEnd: string;
    cancelAtPeriodEnd: boolean;
    plan: Plan;
  };
  usage: {
    documents: { used: number; quota: number };
    members: { used: number; quota: number };
    dataSources: { used: number; quota: number };
    tokens: { used: number; quota: number; costUsd: number };
  };
  recentOrders: Order[];
}

interface BillingEvent {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

interface Order {
  id: string;
  planCode: string;
  planName: string;
  amountCents: number;
  currency: string;
  status: string;
  provider: string;
  checkoutUrl?: string | null;
  paidAt?: string | null;
  expiresAt?: string | null;
  refundedAmountCents?: number;
  latestRefundStatus?: string | null;
  refunds?: Array<{
    id: string;
    amountCents: number;
    status: string;
    reason: string;
    provider: string;
    refundRequestId: string;
    refundedAt?: string | null;
    createdAt: string;
    error?: string | null;
  }>;
  createdAt: string;
}

interface CheckoutResult {
  mode: 'activated' | 'pending_payment';
  subscription?: BillingSummary['subscription'];
  order?: {
    id: string;
    planCode: string;
    planName: string;
    amountCents: number;
    currency: string;
    provider: string;
    checkoutUrl?: string | null;
    expiresAt?: string | null;
    status: string;
  };
}

const statusVariant: Record<string, 'default' | 'secondary' | 'warning' | 'success' | 'destructive'> = {
  active: 'success',
  canceled: 'warning',
  expired: 'secondary',
  pending: 'warning',
  paid: 'success',
  failed: 'destructive',
};

function pct(used: number, quota: number) {
  if (!quota) return 0;
  return Math.min(100, Math.round((used / quota) * 100));
}

function formatMoney(cents: number, currency: string) {
  return `${currency} ${(cents / 100).toFixed(2)}`;
}

function refundVariant(status: string): 'secondary' | 'warning' | 'success' | 'destructive' {
  if (status === 'succeeded') return 'success';
  if (status === 'pending') return 'warning';
  if (status === 'failed') return 'destructive';
  return 'secondary';
}

function BillingPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const [cancelingOrderId, setCancelingOrderId] = useState<string | null>(null);
  const [refundingOrderId, setRefundingOrderId] = useState<string | null>(null);
  const [syncingRefundId, setSyncingRefundId] = useState<string | null>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [events, setEvents] = useState<BillingEvent[]>([]);
  const [notice, setNotice] = useState('');
  const [err, setErr] = useState('');
  const pollingRef = useRef<number | null>(null);

  async function refresh() {
    try {
      setErr('');
      const [plansRes, summaryRes, eventsRes] = await Promise.all([
        api<Plan[]>('/billing/plans'),
        api<BillingSummary>('/billing/summary'),
        api<BillingEvent[]>('/billing/events'),
      ]);
      setPlans(plansRes);
      setSummary(summaryRes);
      setEvents(eventsRes);
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    }
  }

  useEffect(() => {
    if (!hasToken()) {
      router.replace('/login');
      return;
    }
    refresh();
    const onWsChange = () => refresh();
    window.addEventListener('workspace-changed', onWsChange);
    return () => {
      window.removeEventListener('workspace-changed', onWsChange);
      if (pollingRef.current) window.clearInterval(pollingRef.current);
    };
  }, [router]);

  useEffect(() => {
    const orderId = searchParams.get('out_trade_no') || searchParams.get('order');
    const tradeNo = searchParams.get('trade_no');
    if (!orderId) return;

    setNotice(tradeNo ? `已从支付宝返回，正在确认订单 ${orderId} 的支付状态…` : `正在恢复订单 ${orderId} 状态…`);
    let ticks = 0;

    const poll = async () => {
      ticks += 1;
      try {
        const order = await api<Order>(`/billing/orders/${orderId}/sync`, { method: 'POST' });
        if (order.status === 'paid') {
          setNotice(`订单 ${orderId} 支付成功`);
          if (pollingRef.current) window.clearInterval(pollingRef.current);
          pollingRef.current = null;
          await refresh();
          return;
        }
        if (['failed', 'canceled'].includes(order.status) || ticks >= 12) {
          setNotice(`订单 ${orderId} 当前状态：${order.status}`);
          if (pollingRef.current) window.clearInterval(pollingRef.current);
          pollingRef.current = null;
          await refresh();
        }
      } catch (e: any) {
        if (ticks >= 12) {
          setErr(e.message);
          if (pollingRef.current) window.clearInterval(pollingRef.current);
          pollingRef.current = null;
        }
      }
    };

    void poll();
    pollingRef.current = window.setInterval(() => { void poll(); }, 3000);
    return () => {
      if (pollingRef.current) window.clearInterval(pollingRef.current);
      pollingRef.current = null;
    };
  }, [searchParams]);

  async function subscribe(planCode: string) {
    setBusyCode(planCode);
    setErr('');
    try {
      const result = await api<CheckoutResult>('/billing/checkout', {
        method: 'POST',
        json: { planCode },
      });
      if (result.mode === 'pending_payment' && result.order?.checkoutUrl) {
        window.location.href = result.order.checkoutUrl;
        return;
      }
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally {
      setBusyCode(null);
    }
  }

  async function payMock(orderId: string) {
    setPayingOrderId(orderId);
    setErr('');
    try {
      await api(`/billing/orders/${orderId}/pay-mock`, { method: 'POST' });
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally {
      setPayingOrderId(null);
    }
  }

  async function cancelOrder(orderId: string) {
    if (!confirm('确定取消该待支付订单？')) return;
    setCancelingOrderId(orderId);
    setErr('');
    try {
      await api(`/billing/orders/${orderId}/cancel`, { method: 'POST' });
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally {
      setCancelingOrderId(null);
    }
  }

  async function cancelSubscription() {
    if (!confirm('确定取消当前订阅？取消后将在当前周期结束后停止续费。')) return;
    setCanceling(true);
    setErr('');
    try {
      await api('/billing/cancel', { method: 'POST' });
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally {
      setCanceling(false);
    }
  }

  async function refundOrder(order: Order) {
    const refunded = order.refundedAmountCents ?? 0;
    const refundable = order.amountCents - refunded;
    if (refundable <= 0) {
      setErr('该订单已无可退款余额');
      return;
    }
    const input = window.prompt(
      `请输入退款金额，单位元。当前最多可退 ${formatMoney(refundable, order.currency)}，支持部分退款。`,
      (refundable / 100).toFixed(2),
    );
    if (input == null) return;
    const normalized = input.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
      setErr('退款金额格式不正确');
      return;
    }
    const amountCents = Math.round(Number(normalized) * 100);
    if (amountCents <= 0 || amountCents > refundable) {
      setErr(`退款金额超出可退范围，当前最多可退 ${formatMoney(refundable, order.currency)}`);
      return;
    }
    const reason = window.prompt('退款原因（可选）', '用户主动退款') ?? '用户主动退款';

    setRefundingOrderId(order.id);
    setErr('');
    try {
      await api(`/billing/orders/${order.id}/refund`, {
        method: 'POST',
        json: { amountCents, reason },
      });
      setNotice(`订单 ${order.id} 已提交退款 ${formatMoney(amountCents, order.currency)}`);
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally {
      setRefundingOrderId(null);
    }
  }

  async function syncRefund(refundId: string) {
    setSyncingRefundId(refundId);
    setErr('');
    try {
      await api(`/billing/refunds/${refundId}/sync`, { method: 'POST' });
      await refresh();
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      else setErr(e.message);
    } finally {
      setSyncingRefundId(null);
    }
  }

  const currentPlanCode = summary?.subscription.plan.code;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">订阅与计费</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            管理当前工作区套餐、额度、订单和续费状态
          </p>
        </div>
        {summary && (
          <div className="flex items-center gap-2">
            <Badge variant={statusVariant[summary.subscription.status] ?? 'secondary'}>
              {summary.subscription.plan.name}
            </Badge>
            <span className="text-sm text-muted-foreground">
              周期截止 {new Date(summary.subscription.currentPeriodEnd).toLocaleDateString()}
            </span>
          </div>
        )}
      </div>

      {err && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</p>}
      {notice && <p className="rounded-md bg-primary/10 px-3 py-2 text-sm text-primary">{notice}</p>}

      {summary && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>月度 Token</CardDescription>
              <CardTitle className="flex items-center gap-2 text-xl">
                <Coins className="h-5 w-5 text-amber-500" />
                {summary.usage.tokens.used.toLocaleString()} / {summary.usage.tokens.quota.toLocaleString()}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="h-2 rounded-full bg-muted">
                <div className="h-2 rounded-full bg-primary" style={{ width: `${pct(summary.usage.tokens.used, summary.usage.tokens.quota)}%` }} />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">本周期估算成本 ${summary.usage.tokens.costUsd.toFixed(4)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>文档额度</CardDescription>
              <CardTitle className="flex items-center gap-2 text-xl">
                <Files className="h-5 w-5 text-sky-500" />
                {summary.usage.documents.used} / {summary.usage.documents.quota}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>数据源额度</CardDescription>
              <CardTitle className="flex items-center gap-2 text-xl">
                <Database className="h-5 w-5 text-emerald-500" />
                {summary.usage.dataSources.used} / {summary.usage.dataSources.quota}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>成员额度</CardDescription>
              <CardTitle className="flex items-center gap-2 text-xl">
                <Users className="h-5 w-5 text-fuchsia-500" />
                {summary.usage.members.used} / {summary.usage.members.quota}
              </CardTitle>
            </CardHeader>
          </Card>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {plans.map((plan) => {
          const isCurrent = currentPlanCode === plan.code;
          return (
            <Card key={plan.id} className={isCurrent ? 'border-primary shadow-md' : ''}>
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg">{plan.name}</CardTitle>
                    <CardDescription className="mt-1">{plan.description}</CardDescription>
                  </div>
                  {isCurrent && <Badge variant="success">当前套餐</Badge>}
                </div>
                <div className="pt-2">
                  <div className="text-2xl font-semibold">
                    {plan.priceMonthlyCents === 0 ? '免费' : formatMoney(plan.priceMonthlyCents, plan.currency)}
                  </div>
                  <p className="text-xs text-muted-foreground">按月计费</p>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between"><span>月度 Token</span><span>{plan.tokenQuotaMonthly.toLocaleString()}</span></div>
                  <div className="flex items-center justify-between"><span>文档数</span><span>{plan.documentQuota}</span></div>
                  <div className="flex items-center justify-between"><span>成员数</span><span>{plan.memberQuota}</span></div>
                  <div className="flex items-center justify-between"><span>数据源数</span><span>{plan.dataSourceQuota}</span></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(plan.features).filter(([, enabled]) => enabled).map(([name]) => (
                    <Badge key={name} variant="secondary" className="gap-1">
                      <Sparkles className="h-3 w-3" />
                      {name}
                    </Badge>
                  ))}
                </div>
                <Button
                  className="w-full"
                  variant={isCurrent ? 'outline' : 'default'}
                  onClick={() => subscribe(plan.code)}
                  disabled={busyCode === plan.code || isCurrent}
                >
                  <CreditCard className="mr-1.5 h-4 w-4" />
                  {busyCode === plan.code ? '处理中…' : isCurrent ? '当前已启用' : '选择套餐'}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {summary && currentPlanCode !== 'free' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">续费设置</CardTitle>
            <CardDescription>
              {summary.subscription.cancelAtPeriodEnd ? '当前订阅已标记为到期取消' : '可在当前周期结束后停止续费'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={cancelSubscription} disabled={canceling || summary.subscription.cancelAtPeriodEnd}>
              {canceling ? '提交中…' : summary.subscription.cancelAtPeriodEnd ? '已取消续费' : '取消续费'}
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">订单记录</CardTitle>
          <CardDescription>当前版本使用内置模拟支付，用于本地联调商业流程</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>套餐</TableHead>
                <TableHead>金额</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>创建时间</TableHead>
                <TableHead className="w-[160px]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(summary?.recentOrders ?? []).map((order) => {
                const pendingRefund = order.refunds?.find((refund) => refund.status === 'pending');
                const hasRefunds = (order.refunds?.length ?? 0) > 0;
                const expanded = expandedOrderId === order.id;

                return [
                  <TableRow key={order.id}>
                    <TableCell className="font-medium">
                      <button
                        type="button"
                        onClick={() => setExpandedOrderId(expanded ? null : order.id)}
                        className="flex items-center gap-2 text-left"
                      >
                        {hasRefunds ? (
                          expanded ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <span className="h-4 w-4" />
                        )}
                        <span>{order.planName}</span>
                      </button>
                    </TableCell>
                    <TableCell>{formatMoney(order.amountCents, order.currency)}</TableCell>
                    <TableCell>
                      <Badge variant={statusVariant[order.status] ?? 'secondary'}>{order.status}</Badge>
                      {(order.refundedAmountCents ?? 0) > 0 && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          已退款 {formatMoney(order.refundedAmountCents ?? 0, order.currency)}
                        </p>
                      )}
                      {order.latestRefundStatus === 'pending' && (
                        <p className="mt-1 text-xs text-amber-600">有退款正在处理中</p>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{new Date(order.createdAt).toLocaleString()}</TableCell>
                    <TableCell>
                      {order.status === 'pending' ? (
                        order.provider === 'manual' ? (
                          <div className="flex gap-2">
                            <Button size="sm" onClick={() => payMock(order.id)} disabled={payingOrderId === order.id || cancelingOrderId === order.id}>
                              {payingOrderId === order.id ? '支付中…' : '模拟支付成功'}
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => cancelOrder(order.id)} disabled={cancelingOrderId === order.id || payingOrderId === order.id}>
                              {cancelingOrderId === order.id ? '取消中…' : '取消订单'}
                            </Button>
                          </div>
                        ) : order.checkoutUrl ? (
                          <div className="flex gap-2">
                            <Button size="sm" asChild>
                              <a href={order.checkoutUrl} target="_self">去支付宝支付</a>
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => cancelOrder(order.id)} disabled={cancelingOrderId === order.id}>
                              {cancelingOrderId === order.id ? '取消中…' : '取消订单'}
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">等待支付</span>
                        )
                      ) : (
                        order.status === 'paid' && (order.amountCents - (order.refundedAmountCents ?? 0)) > 0 ? (
                          <div className="flex gap-2">
                            <span className="self-center text-xs text-muted-foreground">
                              {order.paidAt ? `支付于 ${new Date(order.paidAt).toLocaleString()}` : '已支付'}
                            </span>
                            <Button size="sm" variant="outline" onClick={() => refundOrder(order)} disabled={refundingOrderId === order.id}>
                              {refundingOrderId === order.id ? '退款中…' : '退款'}
                            </Button>
                            {pendingRefund && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => syncRefund(pendingRefund.id)}
                                disabled={syncingRefundId === pendingRefund.id}
                              >
                                {syncingRefundId === pendingRefund.id ? '同步中…' : '同步退款'}
                              </Button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {order.paidAt ? `支付于 ${new Date(order.paidAt).toLocaleString()}` : '无可用操作'}
                          </span>
                        )
                      )}
                    </TableCell>
                  </TableRow>,
                  ...(expanded && hasRefunds ? [
                    <TableRow key={`${order.id}-refunds`}>
                      <TableCell colSpan={5} className="bg-muted/30">
                        <div className="space-y-2 py-1">
                          {order.refunds?.map((refund) => (
                            <div key={refund.id} className="rounded-md border bg-background p-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant={refundVariant(refund.status)}>{refund.status}</Badge>
                                <span className="text-sm font-medium">{formatMoney(refund.amountCents, order.currency)}</span>
                                <span className="text-xs text-muted-foreground">{new Date(refund.createdAt).toLocaleString()}</span>
                                {refund.status === 'pending' && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => syncRefund(refund.id)}
                                    disabled={syncingRefundId === refund.id}
                                  >
                                    {syncingRefundId === refund.id ? '同步中…' : '同步退款'}
                                  </Button>
                                )}
                              </div>
                              <p className="mt-2 text-xs text-muted-foreground">请求号：{refund.refundRequestId}</p>
                              {refund.reason && <p className="mt-1 text-xs text-muted-foreground">原因：{refund.reason}</p>}
                              {refund.refundedAt && (
                                <p className="mt-1 text-xs text-muted-foreground">完成于：{new Date(refund.refundedAt).toLocaleString()}</p>
                              )}
                              {refund.error && (
                                <p className="mt-1 text-xs text-destructive">失败原因：{refund.error}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      </TableCell>
                    </TableRow>,
                  ] : []),
                ];
              })}
              {(summary?.recentOrders ?? []).length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">暂无订单</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">计费事件</CardTitle>
          <CardDescription>用于排查订阅激活、取消续费和支付回写</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {events.length > 0 ? events.map((event) => (
            <div key={event.id} className="rounded-lg border p-3">
              <div className="flex items-center justify-between gap-3">
                <Badge variant="secondary">{event.type}</Badge>
                <span className="text-xs text-muted-foreground">{new Date(event.createdAt).toLocaleString()}</span>
              </div>
              <pre className="mt-2 whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs text-muted-foreground">
                {JSON.stringify(event.payload, null, 2)}
              </pre>
            </div>
          )) : (
            <p className="text-sm text-muted-foreground">暂无事件</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function BillingPage() {
  return (
    <Suspense fallback={<div className="text-muted-foreground">加载中…</div>}>
      <BillingPageContent />
    </Suspense>
  );
}
