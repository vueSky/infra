import { IsIn, IsOptional, IsString } from 'class-validator';

export class ManualWebhookDto {
  @IsString()
  orderId!: string;

  @IsOptional()
  @IsString()
  providerOrderId?: string;

  @IsIn(['paid', 'failed', 'canceled'])
  status!: 'paid' | 'failed' | 'canceled';
}
