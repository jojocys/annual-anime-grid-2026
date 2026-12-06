import { Module, Controller, Get, Query, Injectable } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../common/prisma.service';
import { CurrentUser, type AuthUser } from '../../common/decorators';

interface StatsFilters {
  from?: Date;
  to?: Date;
  status?: string;
}

/** Accumulator that tracks both occurrence count and rating sum for averaging. */
type Agg = { count: number; sum: number; rated: number };
function aggAdd(map: Map<string, Agg>, key: string, rating: number | null) {
  const a = map.get(key) ?? { count: 0, sum: 0, rated: 0 };
  a.count++;
  if (rating != null) { a.sum += rating; a.rated++; }
  map.set(key, a);
}
/** → [{ label, value: count }] sorted desc, optionally capped. */
function aggCount(map: Map<string, Agg>, top?: number) {
  const xs = Array.from(map.entries()).map(([label, a]) => ({ label, value: a.count }))
    .sort((x, y) => y.value - x.value);
  return top ? xs.slice(0, top) : xs;
}
/** → [{ label, value: avgRating, count }] for keys with enough rated samples. */
function aggRating(map: Map<string, Agg>, minRated = 1, top?: number) {
  const xs = Array.from(map.entries())
    .filter(([, a]) => a.rated >= minRated)
    .map(([label, a]) => ({ label, value: Number((a.sum / a.rated).toFixed(2)), count: a.count }))
    .sort((x, y) => y.value - x.value);
  return top ? xs.slice(0, top) : xs;
}

@Injectable()
class StatsService {
  constructor(private readonly prisma: PrismaService) {}

  async forUser(userId: string, filters: StatsFilters) {
    const where: any = { user_id: userId };
    if (filters.from || filters.to) {
      where.finished_at = {};
      if (filters.from) where.finished_at.gte = filters.from;
      if (filters.to) where.finished_at.lte = filters.to;
    }
    if (filters.status) where.status = filters.status;
    const records = await this.prisma.userAnimeRecord.findMany({
      where, include: { subject: { include: { studios: true, tags: true, staff: true } } },
    });

    const watched = records.filter((r) => r.status === 'watched');
    const ratings = records.map((r) => r.rating).filter((x): x is number => x != null);
    const avg = ratings.reduce((a, b) => a + b, 0) / Math.max(ratings.length, 1);
    const sortedR = [...ratings].sort((a, b) => a - b);
    const median = ratings.length ? (ratings.length % 2 ? sortedR[Math.floor(ratings.length / 2)] : (sortedR[ratings.length / 2 - 1] + sortedR[ratings.length / 2]) / 2) : 0;
    const variance = ratings.length ? ratings.reduce((a, b) => a + (b - avg) ** 2, 0) / Math.max(ratings.length - 1, 1) : 0;
    const std = Math.sqrt(variance);
    const totalEps = watched.reduce((acc, r) => acc + (r.subject.episodes ?? 0), 0);
    const totalMin = watched.reduce((acc, r) => acc + (r.subject.episodes ?? 0) * (r.subject.duration_min ?? 24), 0);

    // Score distribution
    const dist = Array(10).fill(0) as number[];
    ratings.forEach((r) => { dist[Math.max(0, Math.min(9, Math.round(r) - 1))]++; });

    // By year — count + avg personal score per air-year
    const yearAgg = new Map<string, Agg>();
    watched.forEach((r) => {
      const y = r.subject.air_date?.toISOString().slice(0, 4);
      if (y) aggAdd(yearAgg, y, r.rating);
    });

    // By studio — count + avg personal score per studio
    const studioAgg = new Map<string, Agg>();
    watched.forEach((r) => {
      r.subject.studios?.forEach((s) => aggAdd(studioAgg, s.studio, r.rating));
    });

    // By tag — count + avg personal score per tag (occurrence-based)
    const tagAgg = new Map<string, Agg>();
    watched.forEach((r) => {
      r.subject.tags?.forEach((t) => aggAdd(tagAgg, t.tag_key, r.rating));
    });
    // Weighted tag cloud (kept for the existing TagCloud component)
    const tagMap = new Map<string, number>();
    watched.forEach((r) => {
      r.subject.tags?.forEach((t) => tagMap.set(t.tag_key, (tagMap.get(t.tag_key) ?? 0) + t.weight));
    });

    // Staff cloud
    const staffMap = new Map<string, number>();
    watched.forEach((r) => {
      r.subject.staff?.forEach((s) => staffMap.set(`${s.role}:${s.name}`, (staffMap.get(`${s.role}:${s.name}`) ?? 0) + 1));
    });

    // Heat 12x31
    const heat: number[][] = Array.from({ length: 12 }, () => Array(31).fill(0));
    records.forEach((r) => {
      const d = r.finished_at;
      if (d) heat[d.getMonth()][d.getDate() - 1]++;
    });

    // Scatter (mine vs bangumi avg)
    const scatter = watched
      .filter((r) => r.rating != null && r.subject.bangumi_score != null)
      .map((r) => ({ x: r.subject.bangumi_score!, y: r.rating!, label: r.subject.name_cn ?? r.subject.name }));

    // Scatter (air-year vs my score) — reveals how taste tracks across eras
    const scatterYear = watched
      .filter((r) => r.rating != null && r.subject.air_date != null)
      .map((r) => ({ x: r.subject.air_date!.getUTCFullYear(), y: r.rating!, label: r.subject.name_cn ?? r.subject.name }));

    return {
      totals: {
        watched: watched.length,
        episodes: totalEps,
        minutes: totalMin,
        wish: records.filter((r) => r.status === 'wish').length,
        watching: records.filter((r) => r.status === 'watching').length,
        on_hold: records.filter((r) => r.status === 'on_hold').length,
        dropped: records.filter((r) => r.status === 'dropped').length,
      },
      ratings: { avg, median, std, count: ratings.length },
      distribution: dist,
      // ---- year dimension ----
      yearly: Array.from(yearAgg.entries()).map(([k, a]) => ({ label: k, value: a.count })).sort((a, b) => a.label.localeCompare(b.label)),
      yearlyScore: Array.from(yearAgg.entries()).filter(([, a]) => a.rated > 0).map(([k, a]) => ({ label: k, value: Number((a.sum / a.rated).toFixed(2)), count: a.count })).sort((a, b) => a.label.localeCompare(b.label)),
      // ---- studio dimension ----
      studios: aggCount(studioAgg, 12),
      studiosRating: aggRating(studioAgg, 2, 12),
      // ---- tag dimension ----
      tagsCount: aggCount(tagAgg, 16),
      tagsRating: aggRating(tagAgg, 2, 12),
      tags: Array.from(tagMap.entries()).map(([k, v]) => ({ label: k, weight: v })),
      staff: Array.from(staffMap.entries()).map(([k, v]) => ({ label: k, value: v })).sort((a, b) => b.value - a.value).slice(0, 20),
      heatmap: heat,
      scatter,
      scatterYear,
      filters,
      source_count: records.length,
      generated_at: new Date().toISOString(),
    };
  }

  /** Yearly Wrapped — returns a stylized payload. */
  async yearly(userId: string, year: number) {
    const start = new Date(`${year}-01-01`);
    const end = new Date(`${year + 1}-01-01`);
    const data = await this.forUser(userId, { from: start, to: end });
    const records = await this.prisma.userAnimeRecord.findMany({
      where: { user_id: userId, finished_at: { gte: start, lt: end }, status: 'watched' },
      include: { subject: true },
      orderBy: { rating: 'desc' },
    });
    return {
      year,
      total: records.length,
      top: records.slice(0, 5).map((r) => ({ subject: r.subject, rating: r.rating })),
      genre_top: data.tags.slice(0, 5),
      studio_top: data.studios.slice(0, 5),
      summary_text: `${year} 年你看完了 ${records.length} 部作品`,
    };
  }

  /** Snapshot per user for fast main-page loads. */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async snapshotAll() {
    const users = await this.prisma.user.findMany({ where: { deleted_at: null }, select: { id: true } });
    for (const u of users) {
      try {
        const s = await this.forUser(u.id, {});
        await this.prisma.userStatsSnapshot.upsert({
          where: { user_id: u.id },
          create: {
            user_id: u.id,
            total_watched: s.totals.watched,
            total_ep: s.totals.episodes,
            total_min: s.totals.minutes,
            avg_score: s.ratings.avg,
            median_score: s.ratings.median,
            std_score: s.ratings.std,
            by_tag: s.tags as any,
            by_studio: s.studios as any,
            by_year: s.yearly as any,
            yearly_heat: s.heatmap as any,
          },
          update: {
            total_watched: s.totals.watched, total_ep: s.totals.episodes, total_min: s.totals.minutes,
            avg_score: s.ratings.avg, median_score: s.ratings.median, std_score: s.ratings.std,
            by_tag: s.tags as any, by_studio: s.studios as any, by_year: s.yearly as any,
            yearly_heat: s.heatmap as any, computed_at: new Date(),
          },
        });
      } catch {}
    }
  }
}

@ApiTags('stats')
@Controller()
class StatsController {
  constructor(private readonly svc: StatsService) {}

  @Get('me/stats')
  mine(
    @CurrentUser() u: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status') status?: string,
  ) {
    return this.svc.forUser(u.id, {
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
      status,
    });
  }

  @Get('me/year-in-review')
  yearly(@CurrentUser() u: AuthUser, @Query('year') year = String(new Date().getFullYear())) {
    return this.svc.yearly(u.id, Number(year));
  }
}

@Module({ controllers: [StatsController], providers: [StatsService] })
export class StatsModule {}
