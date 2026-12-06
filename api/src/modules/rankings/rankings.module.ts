import { Module, Controller, Get, Query, Injectable } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Cron, CronExpression } from '@nestjs/schedule';
import { CharacterGender, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { Public } from '../../common/decorators';

/** Minimum raters before a subject enters the score ranking (spec §2.4: avoid small-sample bias). */
const MIN_SCORE_VOTERS = 3;

export type AnimeMetric = 'bangumi' | 'score' | 'popular' | 'favorites';
export type CharacterSort = 'bangumi' | 'votes';
const ANIME_METRICS: AnimeMetric[] = ['bangumi', 'score', 'popular', 'favorites'];
const GENDERS = ['all', 'male', 'female', 'other'] as const;

@Injectable()
class RankingsService {
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService) {}

  async animeRanking(metric: AnimeMetric, period = 'all') {
    const cacheKey = `rk:anime:${metric}:${period}`;
    const cached = await this.redis.getJSON<any>(cacheKey);
    if (cached) return cached;
    // Postgres sorts NULLs first on DESC by default — always push them last (P0-3).
    const query: Record<AnimeMetric, { where: Prisma.AnimeSubjectWhereInput; orderBy: Prisma.AnimeSubjectOrderByWithRelationInput }> = {
      // Bangumi's own ranking (bangumi.tv/anime/browser?sort=rank) — the default until site ratings accumulate.
      bangumi: { where: { bangumi_rank: { gt: 0 } }, orderBy: { bangumi_rank: 'asc' } },
      score: { where: { site_voters: { gte: MIN_SCORE_VOTERS } }, orderBy: { site_score: { sort: 'desc', nulls: 'last' } } },
      popular: { where: { site_voters: { gt: 0 } }, orderBy: { site_voters: { sort: 'desc', nulls: 'last' } } },
      favorites: { where: { favorites: { gt: 0 } }, orderBy: { favorites: { sort: 'desc', nulls: 'last' } } },
    };
    const items = await this.prisma.animeSubject.findMany({
      ...query[metric], take: 100, include: { studios: true, tags: true },
    });
    const result = {
      rankings: items.map((s, i) => ({
        rank: i + 1, subject: s,
        score: s.site_score ?? null, voters: s.site_voters ?? 0,
      })),
      source_count: items.length,
      generated_at: new Date().toISOString(),
    };
    await this.redis.setJSON(cacheKey, result, 3600); // 1h
    return result;
  }

  async characterRanking(gender: (typeof GENDERS)[number] = 'all', sort: CharacterSort = 'bangumi') {
    const cacheKey = `rk:char:${gender}:${sort}`;
    const cached = await this.redis.getJSON<any>(cacheKey);
    if (cached) return cached;
    const where: Prisma.CharacterWhereInput =
      gender === 'all' ? {} : gender === 'other' ? { gender: { in: ['other', 'unknown'] } } : { gender };
    const items = await this.prisma.character.findMany({
      where: sort === 'bangumi' ? { ...where, bangumi_collects: { gt: 0 } } : { ...where, votes_total: { gt: 0 } },
      orderBy: sort === 'bangumi' ? { bangumi_collects: { sort: 'desc', nulls: 'last' } } : { votes_total: 'desc' },
      take: 100,
      include: {
        subjects: {
          take: 1,
          include: { subject: { select: { id: true, name: true, name_cn: true } } },
        },
      },
    });
    const result = {
      gender, sort,
      rankings: items.map((c, i) => ({
        rank: i + 1,
        character: c,
        votes: c.votes_total,
        collects: c.bangumi_collects ?? 0,
        subject: c.subjects[0]?.subject ?? null,
      })),
      source_count: items.length,
      generated_at: new Date().toISOString(),
    };
    await this.redis.setJSON(cacheKey, result, 600);
    return result;
  }

  /** Per spec §4.7 — periodic snapshot to avoid scanning the votes table at request time. */
  @Cron(CronExpression.EVERY_HOUR)
  async snapshotAnime() {
    const all = await this.prisma.animeSubject.findMany({
      where: { site_voters: { gte: MIN_SCORE_VOTERS } },
      orderBy: { site_score: { sort: 'desc', nulls: 'last' } },
      select: { id: true, site_score: true, site_voters: true },
      take: 200,
    });
    const period = `hour-${new Date().toISOString().slice(0, 13)}`;
    const data = all.map((s, i) => ({
      period, metric: 'score' as const, subject_id: s.id, rank: i + 1,
      value: s.site_score ?? 0, voters: s.site_voters ?? 0,
    }));
    if (data.length) await this.prisma.animeRankingSnapshot.createMany({ data, skipDuplicates: true });
  }

  /** Per spec — character ranks computed at minute/hour scale. We do hourly. */
  @Cron(CronExpression.EVERY_HOUR)
  async snapshotCharacter() {
    const period = `hour-${new Date().toISOString().slice(0, 13)}`;
    for (const g of ['male', 'female', 'other'] as CharacterGender[]) {
      const where: Prisma.CharacterWhereInput = g === 'other' ? { gender: { in: ['other', 'unknown'] } } : { gender: g };
      const xs = await this.prisma.character.findMany({ where: { ...where, votes_total: { gt: 0 } }, orderBy: { votes_total: 'desc' }, take: 200 });
      if (!xs.length) continue;
      await this.prisma.characterVoteSnapshot.createMany({
        data: xs.map((c, i) => ({ period, gender: g, character_id: c.id, votes: c.votes_total, rank: i + 1 })),
        skipDuplicates: true,
      });
    }
  }
}

@ApiTags('rankings')
@Controller('rankings')
class RankingsController {
  constructor(private readonly svc: RankingsService) {}

  @Public()
  @Get('anime')
  anime(@Query('sort') sort?: string) {
    return this.svc.animeRanking(ANIME_METRICS.includes(sort as AnimeMetric) ? (sort as AnimeMetric) : 'bangumi');
  }

  @Public()
  @Get('characters')
  characters(@Query('gender') gender?: string, @Query('sort') sort?: string) {
    const g = GENDERS.includes(gender as never) ? (gender as (typeof GENDERS)[number]) : 'all';
    return this.svc.characterRanking(g, sort === 'votes' ? 'votes' : 'bangumi');
  }
}

@Module({ controllers: [RankingsController], providers: [RankingsService] })
export class RankingsModule {}
