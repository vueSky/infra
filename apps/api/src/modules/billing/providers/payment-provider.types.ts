export interface CreateCheckoutSessionInput {
  orderId: string;
  planCode: string;
  amountCents: number;
  subject: string;
}

export interface CreateCheckoutSessionResult {
  providerOrderId: string;
  checkoutUrl: string | null;
}

export interface QueryTradeInput {
  orderId: string;
  providerOrderId?: string | null;
}

export interface QueryTradeResult {
  success: boolean;
  tradeStatus?: string;
  providerTradeNo?: string;
  buyerPayAmount?: string;
  raw: Record<string, unknown>;
}

export interface CloseTradeInput {
  orderId: string;
  providerOrderId?: string | null;
}

export interface CloseTradeResult {
  success: boolean;
  raw: Record<string, unknown>;
}

export interface RefundTradeInput {
  orderId: string;
  providerOrderId?: string | null;
  refundRequestId: string;
  amountCents: number;
  reason?: string;
}

export interface RefundTradeResult {
  success: boolean;
  providerRefundId?: string;
  refundedAmount?: string;
  raw: Record<string, unknown>;
}

export interface QueryRefundInput {
  orderId: string;
  providerOrderId?: string | null;
  refundRequestId: string;
}

export interface QueryRefundResult {
  success: boolean;
  refundStatus?: string;
  refundedAmount?: string;
  raw: Record<string, unknown>;
}

export interface PaymentProvider {
  readonly name: string;
  createCheckoutSession(input: CreateCheckoutSessionInput): Promise<CreateCheckoutSessionResult>;
  queryTrade?(input: QueryTradeInput): Promise<QueryTradeResult>;
  closeTrade?(input: CloseTradeInput): Promise<CloseTradeResult>;
  refundTrade?(input: RefundTradeInput): Promise<RefundTradeResult>;
  queryRefundTrade?(input: QueryRefundInput): Promise<QueryRefundResult>;
}
