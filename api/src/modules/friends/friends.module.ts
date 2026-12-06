import { Body, Controller, Delete, ForbiddenException, Get, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PrismaService } from '../../common/prisma.service';
import { CurrentUser, type AuthUser } from '../../common/decorators';

class RequestDto {
  @IsString() friend_id!: string;
  @IsOptional() @IsString() @MaxLength(50) remark?: string;
}

@ApiTags('friends')
@Controller()
class FriendsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('friends')
  async list(@CurrentUser() u: AuthUser) {
    const items = await this.prisma.friendship.findMany({
      where: { status: 'accepted', OR: [{ user_id: u.id }, { friend_id: u.id }] },
      include: {
        user: { select: { id: true, nickname: true, avatar: true, bio: true, region: true } },
        friend: { select: { id: true, nickname: true, avatar: true, bio: true, region: true } },
      },
    });
    return items.map((f) => ({ ...f, peer: f.user_id === u.id ? f.friend : f.user }));
  }

  @Get('friend-requests')
  async requests(@CurrentUser() u: AuthUser) {
    return this.prisma.friendship.findMany({
      where: { status: 'pending', OR: [{ user_id: u.id }, { friend_id: u.id }] },
      include: {
        user: { select: { id: true, nickname: true, avatar: true } },
        friend: { select: { id: true, nickname: true, avatar: true } },
      },
    });
  }

  @Post('friend-requests')
  async send(@CurrentUser() u: AuthUser, @Body() dto: RequestDto) {
    if (u.id === dto.friend_id) throw new ForbiddenException('self');
    const target = await this.prisma.user.findUnique({ where: { id: dto.friend_id }, select: { id: true, deleted_at: true } });
    if (!target || target.deleted_at) throw new NotFoundException('user_not_found');
    const existing = await this.prisma.friendship.findFirst({
      where: { OR: [{ user_id: u.id, friend_id: dto.friend_id }, { user_id: dto.friend_id, friend_id: u.id }] },
    });
    if (existing) throw new ForbiddenException('already_exists');
    const f = await this.prisma.friendship.create({
      data: { user_id: u.id, friend_id: dto.friend_id, remark: dto.remark, status: 'pending' },
    });
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { nickname: true } });
    await this.prisma.notification.create({
      data: { user_id: dto.friend_id, type: 'friend_request', payload: { fromUserId: u.id, fromNickname: me?.nickname ?? '' } },
    });
    return f;
  }

  @Post('friend-requests/:id/accept')
  async accept(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const f = await this.prisma.friendship.findUnique({ where: { user_id_friend_id: parseId(id) } });
    if (!f) throw new NotFoundException();
    if (f.friend_id !== u.id) throw new ForbiddenException();
    return this.prisma.friendship.update({
      where: { user_id_friend_id: { user_id: f.user_id, friend_id: f.friend_id } },
      data: { status: 'accepted' },
    });
  }

  @Post('friend-requests/:id/reject')
  async reject(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const f = await this.prisma.friendship.findUnique({ where: { user_id_friend_id: parseId(id) } });
    if (!f || f.friend_id !== u.id) throw new ForbiddenException();
    return this.prisma.friendship.delete({ where: { user_id_friend_id: { user_id: f.user_id, friend_id: f.friend_id } } });
  }

  @Delete('friends/:peerId')
  async remove(@CurrentUser() u: AuthUser, @Param('peerId') peerId: string) {
    const where = { OR: [{ user_id: u.id, friend_id: peerId }, { user_id: peerId, friend_id: u.id }] };
    const f = await this.prisma.friendship.findFirst({ where });
    if (!f) throw new NotFoundException();
    return this.prisma.friendship.delete({ where: { user_id_friend_id: { user_id: f.user_id, friend_id: f.friend_id } } });
  }

  @Post('users/:peerId/block')
  async block(@CurrentUser() u: AuthUser, @Param('peerId') peerId: string) {
    return this.prisma.friendship.upsert({
      where: { user_id_friend_id: { user_id: u.id, friend_id: peerId } },
      create: { user_id: u.id, friend_id: peerId, status: 'blocked', blocked_by: u.id },
      update: { status: 'blocked', blocked_by: u.id },
    });
  }

  @Delete('users/:peerId/block')
  async unblock(@CurrentUser() u: AuthUser, @Param('peerId') peerId: string) {
    return this.prisma.friendship.deleteMany({ where: { user_id: u.id, friend_id: peerId, status: 'blocked' } });
  }
}

function parseId(combined: string) {
  // friend-requests/:id where id is `userA__userB`
  const [user_id, friend_id] = combined.split('__');
  return { user_id, friend_id };
}

@Module({ controllers: [FriendsController] })
export class FriendsModule {}
