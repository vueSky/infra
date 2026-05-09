import { IsBoolean, IsOptional, IsString, IsUUID, MinLength } from 'class-validator';

export class SendMessageDto {
  @IsOptional()
  @IsUUID()
  conversationId?: string;

  @IsString()
  @MinLength(1)
  content!: string;

  @IsOptional()
  @IsBoolean()
  useRag?: boolean;

  /**
   * 重新生成：true 时不创建新的 user 消息，
   * 而是删除最后一条 assistant 消息后基于已有上下文重新流式生成。
   * conversationId 必填。
   */
  @IsOptional()
  @IsBoolean()
  regenerate?: boolean;

  /**
   * 仅在新建会话（conversationId 为空）时生效：
   * 把指定模板的 systemPrompt 复制到 conversation.systemPromptOverride。
   */
  @IsOptional()
  @IsUUID()
  promptTemplateId?: string;

  @IsOptional()
  @IsBoolean()
  useAgent?: boolean;
}
