import { Module } from '@nestjs/common';
import { BangumiController } from './bangumi.controller';
import { BangumiService } from './bangumi.service';
import { BangumiClient } from './bangumi.client';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [BangumiController],
  providers: [BangumiService, BangumiClient],
  exports: [BangumiService, BangumiClient],
})
export class BangumiModule {}
