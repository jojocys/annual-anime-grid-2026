import { Body, Controller, Get, HttpCode, Injectable, Logger, Module, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { PrismaService } from '../../common/prisma.service';
import { CurrentUser, type AuthUser } from '../../common/decorators';
import { BangumiModule } from '../bangumi/bangumi.module';
import { BangumiService } from '../bangumi/bangumi.service';
import { BangumiClient } from '../bangumi/bangumi.client';

/**
 * "Sedai" (世代) — year × anime matrix.
 *
 * One row per year. Every anime in our DB shows up; the user's `watched`
 * records light the cell green. Click-to-toggle uses the existing
 * `PATCH /me/anime-records/:subjectId` endpoint. This module adds:
 *  - GET  /me/sedai                — read the grid for the current user
 *  - POST /me/sedai/sync-to-bangumi — push locally-marked watched → Bangumi
 */

interface SedaiCell {
  id: number;
  name: string;
  name_cn: string | null;
  name_en: string | null;
  cover: string | null;
  watched: boolean;
}

interface SedaiRow {
  year: number;
  items: SedaiCell[];
  watched_count: number;
  total: number;
}

export interface SedaiPayload {
  years: SedaiRow[];
  watched_total: number;
  total: number;
  generated_at: string;
}

export interface SyncToBangumiResult {
  bound: boolean;
  total: number;
  synced: number;
  not_found: number;
  errors: { subject_id: number; reason: string }[];
}

@Injectable()
class SedaiService {
  private readonly logger = new Logger('Sedai');

  constructor(
    private readonly prisma: PrismaService,
    private readonly bangumi: BangumiService,
    private readonly client: BangumiClient,
  ) {}

  async listForUser(userId: string): Promise<SedaiPayload> {
    // All anime with a known airdate, ordered most-popular-first within each year.
    const subjects = await this.prisma.animeSubject.findMany({
      where: { air_date: { not: null } },
      select: {
        id: true, name: true, name_cn: true, name_en: true, cover: true, air_date: true,
        bangumi_voters: true, site_voters: true,
      },
      orderBy: [{ air_date: 'asc' }, { bangumi_voters: 'desc' }, { site_voters: 'desc' }],
    });

    const watched = await this.prisma.userAnimeRecord.findMany({
      where: { user_id: userId, status: 'watched' },
      select: { subject_id: true },
    });
    const watchedSet = new Set(watched.map((r) => r.subject_id));

    const byYear = new Map<number, SedaiCell[]>();
    for (const s of subjects) {
      const y = s.air_date?.getUTCFullYear();
      if (y == null) continue;
      const arr = byYear.get(y) ?? [];
      arr.push({
        id: s.id, name: s.name, name_cn: s.name_cn ?? null, name_en: s.name_en ?? null,
        cover: s.cover ?? null, watched: watchedSet.has(s.id),
      });
      byYear.set(y, arr);
    }

    const years: SedaiRow[] = Array.from(byYear.entries())
      .map(([year, items]) => ({
        year,
        items,
        watched_count: items.reduce((n, i) => n + (i.watched ? 1 : 0), 0),
        total: items.length,
      }))
      .sort((a, b) => a.year - b.year);

    return {
      years,
      watched_total: years.reduce((n, y) => n + y.watched_count, 0),
      total: years.reduce((n, y) => n + y.total, 0),
      generated_at: new Date().toISOString(),
    };
  }

  /**
   * Push every locally-marked "watched" record to Bangumi. Bangumi's existing
   * collection on the same subject gets overwritten with type=2. Rating /
   * progress are intentionally not touched (per scope: status-only sync).
   *
   * Bangumi recommends ≤1 req/sec/token; BangumiClient.setCollection respects
   * the same Redis throttle, so 1k records ≈ 1k seconds. Caller treats this
   * as a foreground action; revisit if it becomes painful (move to BullMQ).
   */
  async syncToBangumi(userId: string): Promise<SyncToBangumiResult> {
    const token = await this.bangumi.getValidAccessToken(userId);
    if (!token) return { bound: false, total: 0, synced: 0, not_found: 0, errors: [] };

    const watched = await this.prisma.userAnimeRecord.findMany({
      where: { user_id: userId, status: 'watched' },
      select: { subject_id: true, rating: true },
    });

    let synced = 0;
    let notFound = 0;
    const errors: { subject_id: number; reason: string }[] = [];

    for (const r of watched) {
      try {
        const ok = await this.client.setCollection(token, r.subject_id, 2);
        if (ok) synced++;
        else notFound++;
      } catch (e: any) {
        const reason = String(e?.message ?? 'unknown').slice(0, 120);
        errors.push({ subject_id: r.subject_id, reason });
        this.logger.warn(`subject ${r.subject_id} sync failed: ${reason}`);
      }
    }

    return { bound: true, total: watched.length, synced, not_found: notFound, errors };
  }
}

@ApiTags('sedai')
@Controller('me/sedai')
class SedaiController {
  constructor(private readonly svc: SedaiService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.listForUser(u.id);
  }

  // Reverse sync is expensive (1 req/sec/token); keep one in-flight per user.
  @Throttle({ default: { limit: 1, ttl: 60_000 } })
  @HttpCode(200)
  @Post('sync-to-bangumi')
  syncToBangumi(@CurrentUser() u: AuthUser) {
    return this.svc.syncToBangumi(u.id);
  }
}

@Module({
  imports: [BangumiModule],
  controllers: [SedaiController],
  providers: [SedaiService],
})
export class SedaiModule {}
