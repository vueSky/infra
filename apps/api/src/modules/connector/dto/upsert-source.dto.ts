import { IsIn, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';

export class UpsertSourceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @IsIn(['url', 'github'])
  type!: 'url' | 'github';

  /** url: { url, sitemapUrl?, maxPages? } | github: { repo, branch?, paths?, token? } */
  @IsObject()
  config!: Record<string, unknown>;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10080)
  syncIntervalMinutes?: number = 0;
}
