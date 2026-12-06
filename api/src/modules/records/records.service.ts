import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Recommendation, Visibility, WatchStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { VisibilityService } from '../../common/visibility.service';
import { SubjectsService } from '../subjects/subjects.service';

export interface RecordInput {
  status?: WatchStatus;
  rating?: number | null;
  progress?: number;
  visibility?: Visibility;
  tags?: string[];
  started_at?: Date | null;
  finished_at?: Date | null;
  rewatch_count?: number;
  recommend?: Recommendation | null;
}

export interface ListFilters {
  status?: WatchStatus;
  year?: string;
  tag?: string;
  studio?: string;
  kind?: string;
  source?: string;
  q?: string;
  visibility?: Visibility;
}

@Injectable()
export class RecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vis: VisibilityService,
    private readonly subjects: SubjectsService,
  ) {}

  async findMine(userId: string, subjectId: number) {
    return this.prisma.userAnimeRecord.findUnique({
      where: { user_id_subject_id: { user_id: userId, subject_id: subjectId } },
    });
  }

  async listMine(userId: string, filters: ListFilters, page = 1, pageSize = 50) {
    const where: Prisma.UserAnimeRecordWhereInput = { user_id: userId };
    if (filters.status) where.status = filters.status;
    if (filters.tag) where.tags = { has: filters.tag };
    if (filters.source) where.source = filters.source;
    if (filters.year || filters.studio || filters.kind || filters.q) {
      where.subject = {
        AND: [
          filters.year ? { air_date: { gte: new Date(`${filters.year}-01-01`), lte: new Date(`${filters.year}-12-31`) } } : {},
          filters.studio ? { studios: { some: { studio: filters.studio } } } : {},
          filters.kind ? { kind: filters.kind as any } : {},
          filters.q ? {
            OR: [
              { name: { contains: filters.q, mode: 'insensitive' } },
              { name_cn: { contains: filters.q, mode: 'insensitive' } },
              { name_en: { contains: filters.q, mode: 'insensitive' } },
            ],
          } : {},
        ],
      };
    }
    const safePage = Math.max(1, page);
    const safePageSize = Math.min(Math.max(1, pageSize), 1000);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.userAnimeRecord.count({ where }),
      this.prisma.userAnimeRecord.findMany({
        where,
        orderBy: { updated_at: 'desc' },
        include: { subject: { include: { studios: true, tags: true } } },
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
      }),
    ]);
    return { total, page: safePage, pageSize: safePageSize, items: rows };
  }

  async filterOptions(userId: string) {
    const rows = await this.prisma.userAnimeRecord.findMany({
      where: { user_id: userId },
      select: {
        subject: {
          select: {
            air_date: true,
            kind: true,
            studios: { select: { studio: true } },
          },
        },
      },
    });

    const years = new Set<string>();
    const kinds = new Set<string>();
    const studios = new Set<string>();

    for (const row of rows) {
      const subject = row.subject;
      const year = subject.air_date?.getFullYear();
      if (year) years.add(String(year));
      if (subject.kind) kinds.add(subject.kind);
      subject.studios.forEach((s) => {
        if (s.studio) studios.add(s.studio);
      });
    }

    return {
      years: Array.from(years).sort((a, b) => Number(b) - Number(a)),
      kinds: Array.from(kinds).sort(),
      studios: Array.from(studios).sort((a, b) => a.localeCompare(b)),
    };
  }

  async listByUser(targetId: string, viewerId: string | undefined) {
    const isFriend = viewerId ? await this.vis.areFriends(targetId, viewerId) : false;
    const visibilityIn: Visibility[] = ['public'];
    if (viewerId === targetId) visibilityIn.push('friends', 'private');
    else if (isFriend) visibilityIn.push('friends');
    return this.prisma.userAnimeRecord.findMany({
      where: { user_id: targetId, visibility: { in: visibilityIn } },
      include: { subject: true },
      orderBy: { updated_at: 'desc' },
      take: 200,
    });
  }

  async upsert(userId: string, subjectId: number, input: RecordInput) {
    if (input.rating != null && (input.rating < 0 || input.rating > 10)) throw new ForbiddenException('rating_out_of_range');
    if (input.rating != null && (input.rating * 2) % 1 !== 0) throw new ForbiddenException('rating_step_invalid');
    const exists = await this.prisma.animeSubject.findUnique({ where: { id: subjectId }, select: { id: true } });
    if (!exists) throw new NotFoundException('subject_not_found');
    // rating 0 (or null) means "clear my rating" — never store 0, it would pollute site_score.
    const rating = input.rating === undefined ? undefined : input.rating || null;
    const record = await this.prisma.userAnimeRecord.upsert({
      where: { user_id_subject_id: { user_id: userId, subject_id: subjectId } },
      create: {
        user_id: userId, subject_id: subjectId,
        status: input.status ?? 'wish',
        rating: rating ?? null,
        progress: input.progress ?? 0,
        visibility: input.visibility ?? 'public',
        tags: input.tags ?? [],
        started_at: input.started_at ?? undefined,
        finished_at: input.finished_at ?? undefined,
        rewatch_count: input.rewatch_count ?? 0,
        recommend: input.recommend ?? undefined,
        source: 'manual',
      },
      update: {
        status: input.status,
        rating,
        progress: input.progress,
        visibility: input.visibility,
        tags: input.tags,
        started_at: input.started_at ?? undefined,
        finished_at: input.finished_at ?? undefined,
        rewatch_count: input.rewatch_count,
        recommend: input.recommend ?? undefined,
      },
    });
    // Ratings feed the public site score (P0-3): keep it in sync on every write.
    await this.subjects.recomputeScore(subjectId);
    return record;
  }

  async setVisibility(userId: string, subjectId: number, v: Visibility) {
    return this.prisma.userAnimeRecord.update({
      where: { user_id_subject_id: { user_id: userId, subject_id: subjectId } },
      data: { visibility: v },
    });
  }

  async remove(userId: string, subjectId: number) {
    await this.prisma.userAnimeRecord.delete({
      where: { user_id_subject_id: { user_id: userId, subject_id: subjectId } },
    });
    await this.subjects.recomputeScore(subjectId);
    return { ok: true };
  }
}
