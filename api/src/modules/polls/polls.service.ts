import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Locale, Poll, PollCandidateType, PollMode, PollResultVisibility, PollStatus, Visibility } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { EncryptionService } from '../../common/encryption.service';
import { I18nService } from '../../common/i18n.service';
import { VisibilityService } from '../../common/visibility.service';

const NEW_ACCOUNT_MIN_HOURS = 24;
const PER_USER_DAILY_CREATE_LIMIT = 5;
const PER_IP_VOTE_PER_MIN = 30;

export interface CreatePollInput {
  title_i18n: Record<string, string>;
  description_i18n?: Record<string, string>;
  candidate_type: PollCandidateType;
  mode: PollMode;
  multi_max?: number;
  starts_at: Date;
  ends_at: Date;
  visibility: Visibility;
  result_visibility: PollResultVisibility;
  min_user_level?: number;
  options: { ref_type?: string; ref_id?: number; label: string; image_url?: string }[];
}

@Injectable()
export class PollsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly enc: EncryptionService,
    private readonly i18n: I18nService,
    private readonly vis: VisibilityService,
  ) {}

  async listPublic(category?: PollCandidateType | 'official' | 'free', viewerId?: string) {
    const where: any = { deleted_at: null };
    if (category === 'official') where.is_official = true;
    else if (category) { where.candidate_type = category === 'free' ? 'text' : category; where.is_official = false; }
    const visibilityOR: any[] = [{ visibility: 'public' as Visibility }];
    if (viewerId) {
      const friendIds = await this.vis.friendIds(viewerId);
      visibilityOR.push({ creator_id: viewerId });
      if (friendIds.length) {
        visibilityOR.push({ visibility: 'friends' as Visibility, creator_id: { in: friendIds } });
      }
    }
    where.OR = visibilityOR;
    return this.prisma.poll.findMany({
      where, orderBy: { created_at: 'desc' }, take: 50,
      include: { creator: { select: { id: true, nickname: true, avatar: true } }, options: true },
    });
  }

  /** Lazily advance the status machine (P0-6): pending→running once started, →ended past the deadline. */
  private async syncStatus<T extends Poll>(poll: T): Promise<T> {
    const now = new Date();
    let next: PollStatus | null = null;
    if (poll.status === 'pending' && poll.starts_at <= now) next = 'running';
    if (poll.status !== 'ended' && poll.ends_at < now) next = 'ended';
    if (!next || next === poll.status) return poll;
    await this.prisma.poll.update({ where: { id: poll.id }, data: { status: next } });
    return { ...poll, status: next };
  }

  async detail(id: string, viewerId?: string) {
    const found = await this.prisma.poll.findUnique({
      where: { id },
      include: { creator: { select: { id: true, nickname: true, avatar: true } }, options: { orderBy: { order: 'asc' } } },
    });
    if (!found || found.deleted_at) throw new NotFoundException();
    const ok = await this.vis.canSee(found.visibility, { ownerId: found.creator_id, viewerId });
    if (!ok) throw new ForbiddenException();
    const p = await this.syncStatus(found);

    const myVote = viewerId
      ? await this.prisma.pollVote.findUnique({ where: { poll_id_user_id: { poll_id: id, user_id: viewerId } } })
      : null;

    // Result visibility is enforced server-side (P0-7): strip counts when not yet visible.
    const showResults =
      p.result_visibility === 'always' ||
      p.status === 'ended' ||
      (p.result_visibility === 'after_vote' && !!myVote) ||
      viewerId === p.creator_id;

    return {
      ...p,
      options: showResults ? p.options : p.options.map((o) => ({ ...o, votes: null as number | null })),
      total_votes: showResults ? p.total_votes : null,
      my_vote: myVote ? { option_ids: myVote.option_ids, rank_order: myVote.rank_order } : null,
      results_visible: showResults,
    };
  }

  async create(userId: string, dto: CreatePollInput, locale: Locale) {
    if (dto.options.length === 0 || dto.options.length > 50) throw new BadRequestException('option_count_oob');
    if (dto.ends_at <= dto.starts_at) throw new BadRequestException('time_invalid');

    // Account level gate: spec says creators can require level. Server still enforces a global daily limit.
    const dailyKey = `pollcreate:${userId}:${new Date().toISOString().slice(0, 10)}`;
    const c = await this.redis.hit(dailyKey, 86400);
    if (c > PER_USER_DAILY_CREATE_LIMIT) throw new ForbiddenException('daily_limit');

    return this.prisma.poll.create({
      data: {
        creator_id: userId,
        title_i18n: dto.title_i18n as any,
        description_i18n: dto.description_i18n as any,
        candidate_type: dto.candidate_type,
        mode: dto.mode,
        multi_max: dto.multi_max,
        starts_at: dto.starts_at, ends_at: dto.ends_at,
        visibility: dto.visibility, result_visibility: dto.result_visibility,
        min_user_level: dto.min_user_level ?? 0,
        status: dto.starts_at <= new Date() ? 'running' : 'pending',
        options: {
          create: dto.options.map((o, i) => ({
            ref_type: o.ref_type, ref_id: o.ref_id, label: o.label, image_url: o.image_url, order: i + 1,
          })),
        },
      },
      include: { options: true },
    });
  }

  async vote(userId: string, pollId: string, optionIds: string[], rankOrder: number[] | undefined, ip: string, ua: string, locale: Locale) {
    const found = await this.prisma.poll.findUnique({ where: { id: pollId }, include: { options: true } });
    if (!found || found.deleted_at) throw new NotFoundException();
    const poll = await this.syncStatus(found);
    const now = new Date();
    const canSee = await this.vis.canSee(poll.visibility, { ownerId: poll.creator_id, viewerId: userId });
    if (!canSee) throw new ForbiddenException('poll_not_visible');
    if (poll.status === 'pending' || poll.starts_at > now) throw new ForbiddenException('not_started');
    if (poll.status === 'ended' || poll.ends_at < now) throw new ForbiddenException('ended');

    // §2.4.1 anti-abuse
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ForbiddenException('user_not_found');
    const ageH = (Date.now() - user.created_at.getTime()) / 3_600_000;
    if (ageH < NEW_ACCOUNT_MIN_HOURS && poll.visibility === 'public') {
      throw new ForbiddenException(this.i18n.t('poll.new_account_blocked', locale));
    }
    if (poll.min_user_level > 0 && user.level < poll.min_user_level) throw new ForbiddenException('level_too_low');

    const ipHits = await this.redis.hit(`vote:ip:${ip}`, 60);
    if (ipHits > PER_IP_VOTE_PER_MIN) throw new ForbiddenException(this.i18n.t('common.rate_limited', locale));

    // Mode validation
    if (optionIds.length === 0) throw new BadRequestException('option_required');
    if (new Set(optionIds).size !== optionIds.length) throw new BadRequestException('duplicate_options');
    if (poll.mode === 'single' && optionIds.length !== 1) throw new BadRequestException('single_one_option');
    if (poll.mode === 'multi' && optionIds.length > (poll.multi_max ?? 1)) throw new BadRequestException('multi_max_exceeded');
    if (poll.mode === 'rank' && rankOrder?.length !== optionIds.length) throw new BadRequestException('rank_order_required');

    const validIds = new Set(poll.options.map((o) => o.id));
    if (!optionIds.every((id) => validIds.has(id))) throw new BadRequestException('option_invalid');

    const ip_hash = this.enc.hash(ip);
    const device_hash = this.enc.hash(ua);

    return this.prisma.$transaction(async (tx) => {
      // Replace previous vote (allow change before deadline)
      const existing = await tx.pollVote.findUnique({ where: { poll_id_user_id: { poll_id: pollId, user_id: userId } } });
      if (existing) {
        // Revert previous counts
        await tx.pollOption.updateMany({
          where: { id: { in: existing.option_ids } },
          data: { votes: { decrement: 1 } },
        });
        await tx.pollVote.delete({ where: { id: existing.id } });
        await tx.poll.update({ where: { id: pollId }, data: { total_votes: { decrement: 1 } } });
      }
      const v = await tx.pollVote.create({
        data: { poll_id: pollId, user_id: userId, option_ids: optionIds, rank_order: rankOrder ?? [], ip_hash, device_hash },
      });
      await tx.pollOption.updateMany({ where: { id: { in: optionIds } }, data: { votes: { increment: 1 } } });
      await tx.poll.update({ where: { id: pollId }, data: { total_votes: { increment: 1 } } });
      return v;
    });
  }

  async withdraw(userId: string, pollId: string) {
    const poll = await this.prisma.poll.findUnique({ where: { id: pollId } });
    if (!poll || poll.deleted_at) throw new NotFoundException();
    // Votes are final once the poll closes (P0-6): no post-deadline result tampering.
    if (poll.status === 'ended' || poll.ends_at < new Date()) throw new ForbiddenException('ended');
    const v = await this.prisma.pollVote.findUnique({ where: { poll_id_user_id: { poll_id: pollId, user_id: userId } } });
    if (!v) return { ok: true };
    await this.prisma.$transaction([
      this.prisma.pollOption.updateMany({ where: { id: { in: v.option_ids } }, data: { votes: { decrement: 1 } } }),
      this.prisma.pollVote.delete({ where: { id: v.id } }),
      this.prisma.poll.update({ where: { id: pollId }, data: { total_votes: { decrement: 1 } } }),
    ]);
    return { ok: true };
  }

  async close(adminId: string, pollId: string) {
    return this.prisma.poll.update({ where: { id: pollId }, data: { status: 'ended', ends_at: new Date() } });
  }

  async softDelete(adminId: string, pollId: string) {
    return this.prisma.poll.update({ where: { id: pollId }, data: { deleted_at: new Date() } });
  }
}
