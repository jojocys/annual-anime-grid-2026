import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { CatalogService } from '../catalog/catalog.service';

const SUBJECT_CACHE_TTL = 6 * 3600; // 6h, per spec
const REFRESH_AFTER_MS = 7 * 86_400_000;
const ROLE_ORDER: Record<string, number> = { 主角: 0, 配角: 1 };

@Injectable()
export class SubjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly catalog: CatalogService,
  ) {}

  private load(id: number) {
    return this.prisma.animeSubject.findUnique({
      where: { id },
      include: {
        aliases: true,
        tags: { orderBy: { weight: 'desc' } },
        studios: true,
        staff: true,
        characters: { include: { character: true } },
        broadcasts: true,
      },
    });
  }

  async detail(id: number) {
    const cacheKey = `subject:${id}`;
    const cached = await this.redis.getJSON<any>(cacheKey);
    if (cached) return cached;

    let subject = await this.load(id);
    // Any Bangumi anime is reachable: import on first visit (or when we only hold partial data).
    if (!subject?.synced_at) {
      const result = await this.catalog.importSubject(id, { interactive: true }).catch(() => null);
      if (result === 'imported') subject = await this.load(id);
    } else if (Date.now() - subject.synced_at.getTime() > REFRESH_AFTER_MS) {
      this.catalog.runInBackground(`subject:${id}`, () => this.catalog.importSubject(id));
    }
    if (!subject) throw new NotFoundException();
    if (!subject.characters_synced_at) {
      this.catalog.runInBackground(`cast:${id}`, () => this.catalog.importSubjectCharacters(id));
    }

    const result = {
      ...subject,
      characters: [...subject.characters].sort((a, b) => (
        (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9) ||
        (b.character.bangumi_collects ?? 0) - (a.character.bangumi_collects ?? 0)
      )),
    };
    // Partial rows (Bangumi was unreachable) are served but not cached, so the next visit retries.
    if (subject.synced_at) await this.redis.setJSON(cacheKey, result, SUBJECT_CACHE_TTL);
    return result;
  }

  async list(opts: { kind?: string; year?: string; offset?: number; limit?: number }) {
    const where: any = {};
    if (opts.kind) where.kind = opts.kind;
    if (opts.year) where.air_date = { gte: new Date(`${opts.year}-01-01`), lte: new Date(`${opts.year}-12-31`) };
    const offset = opts.offset ?? 0;
    const limit = Math.min(opts.limit ?? 30, 100);
    const [total, items] = await this.prisma.$transaction([
      this.prisma.animeSubject.count({ where }),
      this.prisma.animeSubject.findMany({
        where, orderBy: { site_score: { sort: 'desc', nulls: 'last' } }, skip: offset, take: limit,
        include: { studios: true, tags: true },
      }),
    ]);
    return { total, items };
  }

  /** Recompute site score & voters from per-user records. */
  async recomputeScore(subjectId: number) {
    const result = await this.prisma.userAnimeRecord.aggregate({
      where: { subject_id: subjectId, rating: { not: null } },
      _avg: { rating: true },
      _count: { rating: true },
    });
    await this.prisma.animeSubject.update({
      where: { id: subjectId },
      data: { site_score: result._avg.rating ?? null, site_voters: result._count.rating },
    });
    await this.redis.client.del(`subject:${subjectId}`);
  }

  /** Public friend-circle "watched on this subject" sample for the subject page. */
  async friendsWatching(subjectId: number, viewerId: string, limit = 8) {
    const friendIds = await this.prisma.friendship.findMany({
      where: { status: 'accepted', OR: [{ user_id: viewerId }, { friend_id: viewerId }] },
      select: { user_id: true, friend_id: true },
    });
    const ids = friendIds.map((f) => (f.user_id === viewerId ? f.friend_id : f.user_id));
    return this.prisma.userAnimeRecord.findMany({
      where: { subject_id: subjectId, user_id: { in: ids }, visibility: { in: ['public', 'friends'] } },
      include: { user: { select: { id: true, nickname: true, avatar: true } } },
      take: limit,
    });
  }
}
