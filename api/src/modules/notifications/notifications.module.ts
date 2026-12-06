import { Body, Controller, Get, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsObject, IsString } from 'class-validator';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { CurrentUser, type AuthUser } from '../../common/decorators';
import { NotificationsGateway } from './notifications.gateway';
import { Injectable } from '@nestjs/common';

@Injectable()
class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}
  async list(userId: string, only?: 'unread') {
    return this.prisma.notification.findMany({
      where: { user_id: userId, ...(only === 'unread' ? { read_at: null } : {}) },
      orderBy: { created_at: 'desc' },
      take: 100,
    });
  }
  async markRead(userId: string, ids: string[]) {
    await this.prisma.notification.updateMany({
      where: { id: { in: ids }, user_id: userId },
      data: { read_at: new Date() },
    });
    return { ok: true };
  }
  async markAllRead(userId: string) {
    await this.prisma.notification.updateMany({ where: { user_id: userId, read_at: null }, data: { read_at: new Date() } });
    return { ok: true };
  }
  async preferences(userId: string) {
    const pref = await this.prisma.subscriptionPreference.findUnique({ where: { user_id: userId } });
    return pref?.preferences ?? {};
  }
  async setPreferences(userId: string, prefs: Record<string, unknown>) {
    return this.prisma.subscriptionPreference.upsert({
      where: { user_id: userId },
      create: { user_id: userId, preferences: prefs as any },
      update: { preferences: prefs as any },
    });
  }
}

class MarkReadDto { @IsString({ each: true }) ids!: string[]; }
class PrefsDto { @IsObject() preferences!: Record<string, unknown>; }

@ApiTags('notifications')
@Controller('notifications')
class NotificationsController {
  constructor(private readonly svc: NotificationsService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query('only') only?: 'unread') {
    return this.svc.list(u.id, only);
  }

  @Patch('read')
  read(@CurrentUser() u: AuthUser, @Body() dto: MarkReadDto) { return this.svc.markRead(u.id, dto.ids); }

  @Patch('read-all')
  readAll(@CurrentUser() u: AuthUser) { return this.svc.markAllRead(u.id); }

  @Get('preferences')
  prefs(@CurrentUser() u: AuthUser) { return this.svc.preferences(u.id); }

  @Patch('preferences')
  setPrefs(@CurrentUser() u: AuthUser, @Body() dto: PrefsDto) { return this.svc.setPreferences(u.id, dto.preferences); }
}

@Module({
  providers: [NotificationsService, NotificationsGateway],
  controllers: [NotificationsController],
  exports: [NotificationsService, NotificationsGateway],
})
export class NotificationsModule {}
