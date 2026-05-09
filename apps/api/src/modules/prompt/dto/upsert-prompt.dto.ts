import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpsertPromptDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(8000)
  systemPrompt!: string;
}
