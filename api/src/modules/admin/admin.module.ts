import { Body, Controller, Get, Module, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../../common/prisma.service';
import { CurrentUser, type AuthUser } from '../../common/decorators';
import { AdminGuard } from '../../common/guards/admin.guard';
import { MessagesGateway } from '../messages/messages.gateway';
import { MessagesModule } from '../messages/messages.module';
import { NotificationsGateway } from '../notifications/notifications.gateway';
import { NotificationsModule } from '../notifications/notifications.module';

class BanDto {
  @IsString() user_id!: string;
  @IsInt() hours!: number;
  @IsOptional() @IsString() reason?: string;
}

@ApiTags('admin')
@UseGuards(AdminGuard)
@Controller('admin')
class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly messagesGateway: MessagesGateway,
    private readonly notificationsGateway: NotificationsGateway,
  ) {}

  @Get('overview')
  async overview() {
    const [users, bannedUsers, importJobs, openReports, polls, activeChars] = await this.prisma.$transaction([
      this.prisma.user.count({ where: { deleted_at: null } }),
      this.prisma.user.count({ where: { banned_until: { gt: new Date() } } }),
      this.prisma.importJob.count(),
      this.prisma.report.count({ where: { status: 'open' } }),
      this.prisma.poll.count({ where: { deleted_at: null } }),
      this.prisma.characterVote.count({ where: { created_at: { gt: new Date(Date.now() - 86400_000) } } }),
    ]);
    return {
      users, bannedUsers, importJobs, openReports, polls,
      character_votes_24h: activeChars,
      generated_at: new Date().toISOString(),
    };
  }

  @Get('users')
  users(@Query('q') q?: string, @Query('limit') limit = '50') {
    return this.prisma.user.findMany({
      where: q ? {
        OR: [
          { email: { contains: q } },
          { nickname: { contains: q, mode: 'insensitive' } },
        ],
      } : {},
      orderBy: { created_at: 'desc' },
      take: Math.min(Number(limit) || 50, 200),
      select: { id: true, email: true, nickname: true, level: true, banned_until: true, deleted_at: true, created_at: true, is_admin: true, locale: true },
    });
  }

  @Post('users/ban')
  async ban(@CurrentUser() admin: AuthUser, @Body() dto: BanDto) {
    await this.prisma.user.update({
      where: { id: dto.user_id },
      data: { banned_until: new Date(Date.now() + dto.hours * 3600_000) },
    });
    await this.prisma.auditLog.create({
      data: { actor_id: admin.id, action: 'ban_user', target: dto.user_id, meta: { hours: dto.hours, reason: dto.reason } },
    });
    this.messagesGateway.disconnectUser(dto.user_id);
    this.notificationsGateway.disconnectUser(dto.user_id);
    return { ok: true };
  }

  @Post('users/:id/unban')
  async unban(@CurrentUser() admin: AuthUser, @Param('id') id: string) {
    await this.prisma.user.update({ where: { id }, data: { banned_until: null } });
    await this.prisma.auditLog.create({ data: { actor_id: admin.id, action: 'unban_user', target: id } });
    return { ok: true };
  }

  @Post('comments/:id/delete')
  async delComment(@CurrentUser() admin: AuthUser, @Param('id') id: string) {
    await this.prisma.subjectComment.update({ where: { id }, data: { deleted_at: new Date() } });
    await this.prisma.auditLog.create({ data: { actor_id: admin.id, action: 'delete_comment', target: id } });
    return { ok: true };
  }

  @Get('import-jobs')
  async importJobs(@Query('limit') limit = '50') {
    return this.prisma.importJob.findMany({
      orderBy: { created_at: 'desc' }, take: Math.min(Number(limit) || 50, 200),
      include: { user: { select: { id: true, nickname: true, email: true } } },
    });
  }

  @Get('audit')
  audit(@Query('limit') limit = '100') {
    return this.prisma.auditLog.findMany({
      orderBy: { created_at: 'desc' }, take: Math.min(Number(limit) || 100, 500),
      include: { actor: { select: { id: true, nickname: true } } },
    });
  }
}

@Module({
  imports: [MessagesModule, NotificationsModule],
  controllers: [AdminController],
})
export class AdminModule {}
