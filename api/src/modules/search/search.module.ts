import { Module, Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../common/prisma.service';
import { Public } from '../../common/decorators';
import { CatalogModule } from '../catalog/catalog.module';
import { CatalogService } from '../catalog/catalog.service';

/** Worth asking Bangumi: 2+ chars, or a single CJK/kana character (e.g. "海"). */
function remoteSearchable(q: string) {
  return q.length >= 2 || /[぀-ヿ一-鿿]/.test(q);
}

/**
 * Local catalog first (PG `contains`; Meilisearch later), topped up with Bangumi's
 * own search so any anime can be found — subject pages import on first visit.
 */
@ApiTags('search')
@Controller('search')
class SearchController {
  constructor(private readonly prisma: PrismaService, private readonly catalog: CatalogService) {}

  @Public()
  @Get('subjects')
  async subjects(@Query('q') q = '', @Query('limit') limit = '10') {
    const max = Math.min(Number(limit) || 10, 50);
    const term = q.trim();
    if (!term) return [];
    const local = await this.prisma.animeSubject.findMany({
      where: {
        OR: [
          { name: { contains: term, mode: 'insensitive' } },
          { name_cn: { contains: term, mode: 'insensitive' } },
          { name_en: { contains: term, mode: 'insensitive' } },
          { aliases: { some: { alias: { contains: term, mode: 'insensitive' } } } },
        ],
      },
      take: max,
      orderBy: [{ bangumi_rank: { sort: 'asc', nulls: 'last' } }, { favorites: { sort: 'desc', nulls: 'last' } }],
      select: { id: true, name: true, name_cn: true, name_en: true, cover: true, air_date: true, bangumi_score: true },
    });
    if (local.length >= max || !remoteSearchable(term)) return local;

    const remote = await this.catalog.searchSubjects(term, max).catch(() => []);
    const seen = new Set(local.map((s) => s.id));
    return [...local, ...remote.filter((s) => !seen.has(s.id))].slice(0, max);
  }

  @Public()
  @Get('users')
  async users(@Query('q') q = '', @Query('limit') limit = '10') {
    const max = Math.min(Number(limit) || 10, 50);
    if (!q.trim()) return [];
    return this.prisma.user.findMany({
      where: {
        deleted_at: null,
        OR: [
          { nickname: { contains: q, mode: 'insensitive' } },
        ],
      },
      take: max,
      select: { id: true, nickname: true, avatar: true, bio: true },
    });
  }

  @Public()
  @Get('all')
  async all(@Query('q') q = '') {
    const [subjects, users] = await Promise.all([
      this.subjects(q, '6'),
      this.users(q, '6'),
    ]);
    return { subjects, users };
  }
}

@Module({ imports: [CatalogModule], controllers: [SearchController] })
export class SearchModule {}
