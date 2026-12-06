import { Module, Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { Public } from '../../common/decorators';

@ApiTags('seasons')
@Controller('seasons')
class SeasonsController {
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService) {}

  @Public()
  @Get()
  async list() {
    return this.prisma.animeSeason.findMany({ orderBy: [{ year: 'desc' }, { season: 'asc' }] });
  }

  @Public()
  @Get(':id/broadcasts')
  async broadcasts(@Param('id') id: string) {
    const cacheKey = `season:${id}:broadcasts`;
    const cached = await this.redis.getJSON<any>(cacheKey);
    if (cached) return cached;
    const result = await this.prisma.animeBroadcast.findMany({
      where: { season_id: id },
      include: {
        subject: {
          include: { studios: true, tags: true },
        },
      },
      orderBy: [{ weekday: 'asc' }, { time_jst: 'asc' }],
    });
    await this.redis.setJSON(cacheKey, result, 6 * 3600); // 6h cache per spec
    return result;
  }
}

@Module({ controllers: [SeasonsController] })
export class SeasonsModule {}
