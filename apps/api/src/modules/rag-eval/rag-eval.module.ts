import { Module } from '@nestjs/common';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { RagEvalController } from './rag-eval.controller';
import { RagEvalService } from './rag-eval.service';

@Module({
  imports: [KnowledgeModule],
  controllers: [RagEvalController],
  providers: [RagEvalService],
})
export class RagEvalModule {}
