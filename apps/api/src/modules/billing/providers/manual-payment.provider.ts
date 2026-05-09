import { Injectable } from '@nestjs/common';
import {
  CreateCheckoutSessionInput,
  CreateCheckoutSessionResult,
  PaymentProvider,
  QueryRefundInput,
  QueryRefundResult,
  RefundTradeInput,
  RefundTradeResult,
} from './payment-provider.types';

@Injectable()
export class ManualPaymentProvider implements PaymentProvider {
  readonly name = 'manual';

  async createCheckoutSession(input: CreateCheckoutSessionInput): Promise<CreateCheckoutSessionResult> {
    return {
      providerOrderId: `manual_${input.orderId}`,
      checkoutUrl: `/billing?order=${input.orderId}&plan=${input.planCode}`,
    };
  }

  async refundTrade(input: RefundTradeInput): Promise<RefundTradeResult> {
    return {
      success: true,
      providerRefundId: input.refundRequestId,
      refundedAmount: (input.amountCents / 100).toFixed(2),
      raw: {
        refund_request_id: input.refundRequestId,
        amount_cents: input.amountCents,
      },
    };
  }

  async queryRefundTrade(input: QueryRefundInput): Promise<QueryRefundResult> {
    return {
      success: true,
      refundStatus: 'REFUND_SUCCESS',
      raw: {
        refund_request_id: input.refundRequestId,
      },
    };
  }
}
