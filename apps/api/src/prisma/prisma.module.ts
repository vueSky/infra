import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { PrismaBootstrap } from './prisma.bootstrap';

@Global()
@Module({
  providers: [PrismaService, PrismaBootstrap],
  exports: [PrismaService],
})
export class PrismaModule {}
