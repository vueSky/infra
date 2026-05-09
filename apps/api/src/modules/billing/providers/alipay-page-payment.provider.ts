import { Injectable } from '@nestjs/common';
import { createSign, createVerify } from 'crypto';
import {
  CloseTradeInput,
  CloseTradeResult,
  CreateCheckoutSessionInput,
  CreateCheckoutSessionResult,
  PaymentProvider,
  QueryRefundInput,
  QueryRefundResult,
  QueryTradeInput,
  QueryTradeResult,
  RefundTradeInput,
  RefundTradeResult,
} from './payment-provider.types';

@Injectable()
export class AlipayPagePaymentProvider implements PaymentProvider {
  readonly name = 'alipay';

  private readonly gatewayUrl =
    process.env.ALIPAY_GATEWAY_URL?.trim() || 'https://openapi.alipay.com/gateway.do';
  private readonly appId = process.env.ALIPAY_APP_ID?.trim() || '';
  private readonly notifyUrl = process.env.ALIPAY_NOTIFY_URL?.trim() || '';
  private readonly returnUrl =
    process.env.ALIPAY_RETURN_URL?.trim() || `${process.env.NEXT_PUBLIC_APP_BASE_URL ?? 'http://localhost:3002'}/billing`;
  private readonly appPrivateKey = this.normalizePem(process.env.ALIPAY_APP_PRIVATE_KEY);
  private readonly alipayPublicKey = this.normalizePem(process.env.ALIPAY_PUBLIC_KEY);

  isConfigured() {
    return Boolean(
      this.appId &&
      this.notifyUrl &&
      this.returnUrl &&
      this.appPrivateKey &&
      this.alipayPublicKey,
    );
  }

  async createCheckoutSession(input: CreateCheckoutSessionInput): Promise<CreateCheckoutSessionResult> {
    const bizContent = JSON.stringify({
      out_trade_no: input.orderId,
      product_code: 'FAST_INSTANT_TRADE_PAY',
      total_amount: (input.amountCents / 100).toFixed(2),
      subject: input.subject,
    });

    const params: Record<string, string> = {
      app_id: this.appId,
      method: 'alipay.trade.page.pay',
      format: 'JSON',
      charset: 'utf-8',
      sign_type: 'RSA2',
      timestamp: this.formatDate(new Date()),
      version: '1.0',
      notify_url: this.notifyUrl,
      return_url: this.returnUrl,
      biz_content: bizContent,
    };
    const sign = this.sign(params);
    const url = `${this.gatewayUrl}?${new URLSearchParams({ ...params, sign }).toString()}`;

    return {
      providerOrderId: input.orderId,
      checkoutUrl: url,
    };
  }

  verifyNotification(params: Record<string, string>) {
    const sign = params.sign;
    if (!sign || !this.alipayPublicKey) return false;
    const unsigned = { ...params };
    delete unsigned.sign;
    delete unsigned.sign_type;
    const content = this.buildSignContent(unsigned);
    const verifier = createVerify('RSA-SHA256');
    verifier.update(content, 'utf8');
    verifier.end();
    return verifier.verify(this.alipayPublicKey, sign, 'base64');
  }

  async queryTrade(input: QueryTradeInput): Promise<QueryTradeResult> {
    const response = await this.callOpenApi('alipay.trade.query', {
      out_trade_no: input.orderId,
      trade_no: input.providerOrderId ?? undefined,
    });
    return {
      success: response.code === '10000',
      tradeStatus: response.trade_status,
      providerTradeNo: response.trade_no,
      buyerPayAmount: response.buyer_pay_amount,
      raw: response,
    };
  }

  async closeTrade(input: CloseTradeInput): Promise<CloseTradeResult> {
    const response = await this.callOpenApi('alipay.trade.close', {
      out_trade_no: input.orderId,
      trade_no: input.providerOrderId ?? undefined,
    });
    return {
      success: response.code === '10000',
      raw: response,
    };
  }

  async refundTrade(input: RefundTradeInput): Promise<RefundTradeResult> {
    const response = await this.callOpenApi('alipay.trade.refund', {
      out_trade_no: input.orderId,
      trade_no: input.providerOrderId ?? undefined,
      refund_amount: (input.amountCents / 100).toFixed(2),
      refund_reason: input.reason || undefined,
      out_request_no: input.refundRequestId,
    });
    return {
      success: response.code === '10000',
      providerRefundId: response.out_request_no || input.refundRequestId,
      refundedAmount: response.refund_fee,
      raw: response,
    };
  }

  async queryRefundTrade(input: QueryRefundInput): Promise<QueryRefundResult> {
    const response = await this.callOpenApi('alipay.trade.fastpay.refund.query', {
      out_trade_no: input.orderId,
      trade_no: input.providerOrderId ?? undefined,
      out_request_no: input.refundRequestId,
    });
    return {
      success: response.code === '10000',
      refundStatus: response.refund_status,
      refundedAmount: response.total_amount,
      raw: response,
    };
  }

  private sign(params: Record<string, string>) {
    const signer = createSign('RSA-SHA256');
    signer.update(this.buildSignContent(params), 'utf8');
    signer.end();
    return signer.sign(this.appPrivateKey, 'base64');
  }

  private buildSignContent(params: Record<string, string>) {
    return Object.keys(params)
      .filter((key) => params[key] !== undefined && params[key] !== '')
      .sort()
      .map((key) => `${key}=${params[key]}`)
      .join('&');
  }

  private async callOpenApi(method: string, bizContent: Record<string, string | undefined>) {
    const params: Record<string, string> = {
      app_id: this.appId,
      method,
      format: 'JSON',
      charset: 'utf-8',
      sign_type: 'RSA2',
      timestamp: this.formatDate(new Date()),
      version: '1.0',
      biz_content: JSON.stringify(
        Object.fromEntries(Object.entries(bizContent).filter(([, value]) => value)),
      ),
    };
    const sign = this.sign(params);
    const body = new URLSearchParams({ ...params, sign });
    const res = await fetch(this.gatewayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const json = await res.json() as Record<string, Record<string, unknown>>;
    return (json[`${method.replace(/\./g, '_')}_response`] ?? {}) as Record<string, string>;
  }

  private formatDate(date: Date) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  private normalizePem(value?: string) {
    return value?.replace(/\\n/g, '\n').trim() || '';
  }
}
