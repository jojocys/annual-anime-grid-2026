import { Module, Controller, Get, Param, ParseIntPipe, Post, Delete, Body, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CharacterGender } from '@prisma/client';
import type { Request } from 'express';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { EncryptionService } from '../../common/encryption.service';
import { CurrentUser, Public, type AuthUser } from '../../common/decorators';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { IsOptional, IsString } from 'class-validator';
import { CatalogModule } from '../catalog/catalog.module';
import { CatalogService } from '../catalog/catalog.service';

class CharacterVoteDto {
  @IsOptional() @IsString() period?: string;
  @IsOptional() @IsString() clientFingerprint?: string;
  @IsOptional() @IsString() ip?: string;
}

class CharacterWithdrawDto {
  @IsOptional() @IsString() period?: string;
}

function currentVotePeriod(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value ?? String(now.getUTCFullYear());
  const month = parts.find((p) => p.type === 'month')?.value ?? String(now.getUTCMonth() + 1).padStart(2, '0');
  return `month-${year}-${month}`;
}

@ApiTags('characters')
@Controller('characters')
class CharactersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly enc: EncryptionService,
    private readonly catalog: CatalogService,
  ) {}

  @Public()
  @Get()
  list(@Query('gender') gender?: CharacterGender) {
    return this.prisma.character.findMany({
      where: gender && gender in CharacterGender ? { gender } : undefined,
      orderBy: { bangumi_collects: { sort: 'desc', nulls: 'last' } },
      take: 100,
    });
  }

  private load(id: number) {
    return this.prisma.character.findUnique({
      where: { id },
      include: {
        subjects: {
          include: { subject: { select: { id: true, name: true, name_cn: true, name_en: true, cover: true, air_date: true, bangumi_rank: true } } },
        },
      },
    });
  }

  @Public()
  @Get(':id')
  async detail(@Param('id', ParseIntPipe) id: number) {
    let c = await this.load(id);
    // Characters seen only in a cast list (or never) get their full Bangumi profile on first visit.
    if (!c?.synced_at) {
      const ok = await this.catalog
        .importCharacter(id, { interactive: true, linkSubjects: !c?.subjects.length })
        .catch(() => false);
      if (ok) c = await this.load(id);
    }
    if (!c) throw new NotFoundException('not_found');
    return {
      ...c,
      subjects: [...c.subjects].sort((a, b) => (a.subject.air_date?.getTime() ?? 0) - (b.subject.air_date?.getTime() ?? 0)),
    };
  }

  /**
   * Cast a vote for a character within the current period.
   * Anti-abuse:
   *  - 1 vote/period/user (DB unique)
   *  - new accounts (<24h) blocked from public polls (here applied to character votes too)
   *  - per-IP rate limit via Redis
   */
  @Post(':id/vote')
  async vote(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: CharacterVoteDto,
    @Req() req: Request,
  ) {
    const account = await this.prisma.user.findUnique({ where: { id: u.id } });
    if (!account) throw new ForbiddenException('user_not_found');
    const ageHours = (Date.now() - account.created_at.getTime()) / 3600_000;
    if (ageHours < 24) throw new ForbiddenException('new_account_blocked');

    const ip = req.ip ?? '0.0.0.0';
    const ipKey = `voterate:${ip}`;
    const c = await this.redis.hit(ipKey, 60);
    if (c > 30) throw new ForbiddenException('ip_rate_limited');

    const ip_hash = this.enc.hash(ip);
    const device_hash = this.enc.hash(body.clientFingerprint ?? '');
    const period = currentVotePeriod();

    return this.prisma.$transaction(async (tx) => {
      // Replace existing vote in same period (allow change vote)
      const previous = await tx.characterVote.findFirst({ where: { user_id: u.id, period } });
      if (previous) {
        if (previous.character_id === id) return previous;
        await tx.characterVote.delete({ where: { id: previous.id } });
        await tx.character.update({ where: { id: previous.character_id }, data: { votes_total: { decrement: 1 } } });
      }
      const v = await tx.characterVote.create({
        data: { user_id: u.id, character_id: id, period, ip_hash, device_hash },
      });
      await tx.character.update({ where: { id }, data: { votes_total: { increment: 1 } } });
      return v;
    });
  }

  @Delete(':id/vote')
  async withdraw(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() _body: CharacterWithdrawDto) {
    const period = currentVotePeriod();
    const v = await this.prisma.characterVote.findFirst({
      where: { user_id: u.id, character_id: id, period },
    });
    if (!v) return { ok: true };
    await this.prisma.$transaction([
      this.prisma.characterVote.delete({ where: { id: v.id } }),
      this.prisma.character.update({ where: { id }, data: { votes_total: { decrement: 1 } } }),
    ]);
    return { ok: true };
  }
}

@Module({ imports: [CatalogModule], controllers: [CharactersController] })
export class CharactersModule {}
