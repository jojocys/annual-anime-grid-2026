import { Controller, Get, Header, Module, UseGuards } from '@nestjs/common';
import { collectDefaultMetrics, Registry } from 'prom-client';
import { AdminGuard } from '../../common/guards/admin.guard';

const registry = new Registry();
collectDefaultMetrics({ register: registry, prefix: 'anilist_cl_' });

@Controller()
class MetricsController {
  @UseGuards(AdminGuard)
  @Get('metrics')
  @Header('content-type', 'text/plain; version=0.0.4; charset=utf-8')
  async metrics() { return registry.metrics(); }
}

@Module({ controllers: [MetricsController] })
export class MetricsModule {}
