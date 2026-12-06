import { Injectable } from '@nestjs/common';
import { Visibility } from '@prisma/client';
import { PrismaService } from './prisma.service';

export interface VisibilityCtx {
  ownerId: string;
  viewerId?: string;     // undefined = guest
}

@Injectable()
export class VisibilityService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Spec §4.4: owner > public > friends > private.
   *
   * `friends` requires mutual `accepted` friendship and neither side blocked.
   */
  async canSee(visibility: Visibility, ctx: VisibilityCtx): Promise<boolean> {
    if (ctx.viewerId && ctx.viewerId === ctx.ownerId) return true;
    if (visibility === 'public') return true;
    if (visibility === 'private') return false;
    if (!ctx.viewerId) return false;
    return this.areFriends(ctx.ownerId, ctx.viewerId);
  }

  async areFriends(a: string, b: string): Promise<boolean> {
    if (a === b) return true;
    const f = await this.prisma.friendship.findFirst({
      where: {
        status: 'accepted',
        OR: [
          { user_id: a, friend_id: b },
          { user_id: b, friend_id: a },
        ],
      },
    });
    if (!f) return false;
    // Check no block in either direction
    const block = await this.prisma.friendship.findFirst({
      where: {
        status: 'blocked',
        OR: [
          { user_id: a, friend_id: b },
          { user_id: b, friend_id: a },
        ],
      },
    });
    return !block;
  }

  /** Compose Prisma `where` for visibility filter on a list endpoint. */
  async listFilter(viewerId: string | undefined): Promise<{ visibilityOR: any[] }> {
    const friendIds = viewerId ? await this.friendIds(viewerId) : [];
    const visibilityOR: any[] = [{ visibility: 'public' }];
    if (viewerId) {
      visibilityOR.push({ user_id: viewerId });
      if (friendIds.length) {
        visibilityOR.push({ visibility: 'friends', user_id: { in: friendIds } });
      }
    }
    return { visibilityOR };
  }

  async friendIds(userId: string): Promise<string[]> {
    const fs = await this.prisma.friendship.findMany({
      where: { status: 'accepted', OR: [{ user_id: userId }, { friend_id: userId }] },
      select: { user_id: true, friend_id: true },
    });
    return fs.map((f) => (f.user_id === userId ? f.friend_id : f.user_id));
  }
}
