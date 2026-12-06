import { Body, Controller, Delete, Get, Module, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { Locale } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { CurrentUser, OptionalAuth, OptionalUser, Public, type AuthUser } from '../../common/decorators';
import { Throttle } from '@nestjs/throttler';
import { ForbiddenException, NotFoundException } from '@nestjs/common';

class CreateCommentDto {
  @IsString() @MaxLength(4000) body!: string;
  @IsOptional() @IsBoolean() spoiler?: boolean;
  // Accept both UI-format ('zh-CN') and enum-format ('zh_CN') locales.
  @Transform(({ value }) => (typeof value === 'string' ? value.replace('-', '_') : value))
  @IsEnum(Locale) lang!: Locale;
  @IsOptional() @IsString() parent_id?: string;
}

@ApiTags('comments')
@Controller()
class CommentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('subjects/:id/comments')
  list(
    @Param('id', ParseIntPipe) id: number,
    @Query('sort') sort: 'new' | 'hot' = 'new',
    @Query('lang') lang?: Locale,
  ) {
    return this.prisma.subjectComment.findMany({
      where: { subject_id: id, parent_id: null, deleted_at: null, ...(lang ? { lang } : {}) },
      orderBy: sort === 'hot' ? { likes: 'desc' } : { created_at: 'desc' },
      include: {
        user: { select: { id: true, nickname: true, avatar: true } },
        replies: {
          where: { deleted_at: null },
          include: { user: { select: { id: true, nickname: true, avatar: true } } },
          orderBy: { created_at: 'asc' },
          take: 5,
        },
      },
      take: 50,
    });
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('subjects/:id/comments')
  async create(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: CreateCommentDto) {
    if (dto.parent_id) {
      const parent = await this.prisma.subjectComment.findUnique({ where: { id: dto.parent_id } });
      if (!parent || parent.subject_id !== id) throw new NotFoundException('parent_not_found');
    }
    const c = await this.prisma.subjectComment.create({
      data: {
        subject_id: id, user_id: u.id, body: dto.body, lang: dto.lang,
        spoiler: dto.spoiler ?? false, parent_id: dto.parent_id ?? null,
      },
      include: { user: { select: { id: true, nickname: true, avatar: true } } },
    });
    if (dto.parent_id) {
      await this.prisma.subjectComment.update({ where: { id: dto.parent_id }, data: { reply_count: { increment: 1 } } });
      const parent = await this.prisma.subjectComment.findUnique({ where: { id: dto.parent_id } });
      if (parent && parent.user_id !== u.id) {
        await this.prisma.notification.create({
          data: {
            user_id: parent.user_id, type: 'comment_reply',
            payload: { subjectId: id, commentId: c.id, fromUserId: u.id, fromNickname: c.user.nickname, preview: dto.body.slice(0, 80) },
          },
        });
      }
    }
    return c;
  }

  @Delete('comments/:id')
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const c = await this.prisma.subjectComment.findUnique({ where: { id } });
    if (!c) throw new NotFoundException();
    if (c.user_id !== u.id && !u.is_admin) throw new ForbiddenException();
    await this.prisma.subjectComment.update({ where: { id }, data: { deleted_at: new Date() } });
    return { ok: true };
  }

  @Post('comments/:id/like')
  async like(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.prisma.$transaction(async (tx) => {
      const exists = await tx.commentLike.findUnique({ where: { comment_id_user_id: { comment_id: id, user_id: u.id } } });
      if (exists) {
        await tx.commentLike.delete({ where: { comment_id_user_id: { comment_id: id, user_id: u.id } } });
        await tx.subjectComment.update({ where: { id }, data: { likes: { decrement: 1 } } });
        return { liked: false };
      }
      await tx.commentLike.create({ data: { comment_id: id, user_id: u.id } });
      await tx.subjectComment.update({ where: { id }, data: { likes: { increment: 1 } } });
      const target = await tx.subjectComment.findUnique({ where: { id } });
      if (target && target.user_id !== u.id) {
        await tx.notification.create({
          data: { user_id: target.user_id, type: 'liked', payload: { commentId: id, fromUserId: u.id } },
        });
      }
      return { liked: true };
    });
  }

  // Per-episode discussion (§5.2 巴哈姆特借鉴)
  @Public()
  @Get('episodes/:id/comments')
  episodeComments(@Param('id', ParseIntPipe) id: number) {
    return this.prisma.episodeComment.findMany({
      where: { episode_id: id }, orderBy: { created_at: 'desc' }, take: 100,
    });
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('episodes/:id/comments')
  async createEpisode(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: { body: string; lang: Locale; spoiler?: boolean }) {
    return this.prisma.episodeComment.create({
      data: { episode_id: id, user_id: u.id, body: dto.body, lang: dto.lang, spoiler: dto.spoiler ?? true },
    });
  }
}

@Module({ controllers: [CommentsController] })
export class CommentsModule {}
