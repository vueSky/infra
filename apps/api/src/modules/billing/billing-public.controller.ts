import { Body, Controller, Headers, Post } from '@nestjs/common';
import { BillingService } from './billing.service';

@Controller('billing')
export class BillingPublicController {
  constructor(private readonly billing: BillingService) {}

  @Post('notify/alipay')
  async alipayNotify(
    @Body() body: Record<string, string>,
    @Headers('content-type') _contentType?: string,
  ) {
    const ok = await this.billing.handleAlipayNotification(body ?? {});
    return ok ? 'success' : 'failure';
  }
}
