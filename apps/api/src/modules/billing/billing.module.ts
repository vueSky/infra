import { Global, Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { BillingPublicController } from './billing-public.controller';
import { BillingService } from './billing.service';
import { AlipayPagePaymentProvider } from './providers/alipay-page-payment.provider';
import { ManualPaymentProvider } from './providers/manual-payment.provider';

@Global()
@Module({
  controllers: [BillingController, BillingPublicController],
  providers: [BillingService, ManualPaymentProvider, AlipayPagePaymentProvider],
  exports: [BillingService],
})
export class BillingModule {}
