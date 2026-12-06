import { Injectable, NotFoundException } from '@nestjs/common';
import { Locale, Visibility } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { VisibilityService } from '../../common/visibility.service';

export interface UpdatePrefsDto {
  locale?: Locale;
  timezone?: string;
  default_visibility?: Visibility;
  privacy_overrides?: Record<string, Visibility>;
  bio?: string;
  region?: string;
  birthday?: Date;
  nickname?: string;
  avatar?: string;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vis: VisibilityService,
  ) {}

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        bangumi_account: { select: { bangumi_uid: true, sync_freq: true, last_synced_at: true, expires_at: true } },
        subscription_pref: true,
      },
    });
    if (!user) throw new NotFoundException();
    const { password_hash, ...safe } = user;
    return { ...safe, joined_at: user.created_at };
  }

  async profile(userId: string, viewerId?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, nickname: true, avatar: true, bio: true, region: true, locale: true, timezone: true,
        bangumi_uid: true, default_visibility: true, created_at: true, level: true, deleted_at: true,
      },
    });
    if (!user || user.deleted_at) throw new NotFoundException();
    const isFriend = viewerId ? await this.vis.areFriends(userId, viewerId) : false;
    const { deleted_at, created_at, ...safe } = user;
    return { ...safe, created_at, joined_at: created_at, is_friend: isFriend };
  }

  async updatePrefs(userId: string, dto: UpdatePrefsDto) {
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        locale: dto.locale,
        timezone: dto.timezone,
        default_visibility: dto.default_visibility,
        privacy_overrides: dto.privacy_overrides as any,
        bio: dto.bio,
        region: dto.region,
        birthday: dto.birthday,
        nickname: dto.nickname,
        avatar: dto.avatar,
      },
      select: { id: true, nickname: true, avatar: true, locale: true, timezone: true, default_visibility: true, privacy_overrides: true },
    });
  }

  async deleteAccount(userId: string, mode: 'hard' | 'anonymize') {
    if (mode === 'hard') {
      await this.prisma.user.delete({ where: { id: userId } });
      return { ok: true };
    }
    // Anonymize: keep public comments under "User#deleted" but unlink everything else
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: {
          email: `deleted-${userId}@anonymized.invalid`,
          nickname: `User#${userId.slice(0, 6)}`,
          password_hash: 'DELETED',
          avatar: null, bio: null, region: null, birthday: null,
          deleted_at: new Date(),
        },
      }),
      this.prisma.refreshToken.updateMany({ where: { user_id: userId }, data: { revoked_at: new Date() } }),
      this.prisma.bangumiAccount.deleteMany({ where: { user_id: userId } }),
    ]);
    return { ok: true };
  }

  async exportData(userId: string) {
    const [user, records, reviews, grids, polls, votes, comments, friendships, conversations, notifications] = await this.prisma.$transaction([
      this.prisma.user.findUnique({ where: { id: userId } }),
      this.prisma.userAnimeRecord.findMany({ where: { user_id: userId } }),
      this.prisma.userAnimeReview.findMany({ where: { user_id: userId } }),
      this.prisma.showcaseGrid.findMany({ where: { user_id: userId }, include: { items: true } }),
      this.prisma.poll.findMany({ where: { creator_id: userId }, include: { options: true } }),
      this.prisma.pollVote.findMany({ where: { user_id: userId } }),
      this.prisma.subjectComment.findMany({ where: { user_id: userId } }),
      this.prisma.friendship.findMany({ where: { OR: [{ user_id: userId }, { friend_id: userId }] } }),
      this.prisma.conversationMember.findMany({ where: { user_id: userId } }),
      this.prisma.notification.findMany({ where: { user_id: userId } }),
    ]);
    if (!user) throw new NotFoundException();
    const { password_hash, ...safe } = user;
    return { exported_at: new Date().toISOString(), user: safe, records, reviews, grids, polls, votes, comments, friendships, conversations, notifications };
  }
}
