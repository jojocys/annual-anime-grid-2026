import { Module } from '@nestjs/common';
import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Transform } from 'class-transformer';
import { Locale, Visibility } from '@prisma/client';
import { ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../common/prisma.service';
import { CurrentUser, type AuthUser } from '../../common/decorators';

class ReviewDto {
  @IsString() @MaxLength(280) content!: string;
  @IsOptional() @IsEnum(Visibility) visibility?: Visibility;
  @IsOptional() @IsBoolean() spoiler?: boolean;
  // Accept both UI-format ('zh-CN') and enum-format ('zh_CN') locales.
  @Transform(({ value }) => (typeof value === 'string' ? value.replace('-', '_') : value))
  @IsOptional() @IsEnum(Locale) lang?: Locale;
  @IsOptional() @IsNumber() @Min(0) @Max(10) rating?: number;
}

@ApiTags('reviews')
@Controller()
class ReviewsController {
  constructor(private readonly prisma: PrismaService) {}

  /** The current user's own review on a subject (null when none). */
  @Get('subjects/:subjectId/review')
  async mine(@CurrentUser() u: AuthUser, @Param('subjectId', ParseIntPipe) subjectId: number) {
    const review = await this.prisma.userAnimeReview.findUnique({
      where: { user_id_subject_id: { user_id: u.id, subject_id: subjectId } },
    });
    return review && !review.deleted_at ? review : null;
  }

  @Post('subjects/:subjectId/review')
  upsert(@CurrentUser() u: AuthUser, @Param('subjectId', ParseIntPipe) subjectId: number, @Body() dto: ReviewDto) {
    return this.prisma.userAnimeReview.upsert({
      where: { user_id_subject_id: { user_id: u.id, subject_id: subjectId } },
      create: {
        user_id: u.id, subject_id: subjectId,
        content: dto.content, lang: dto.lang ?? 'zh_CN',
        visibility: dto.visibility ?? 'public', spoiler: dto.spoiler ?? false,
        rating: dto.rating ?? null,
      },
      update: {
        content: dto.content, visibility: dto.visibility, spoiler: dto.spoiler,
        rating: dto.rating, lang: dto.lang, deleted_at: null,
      },
    });
  }

  @Delete('subjects/:subjectId/review')
  async remove(@CurrentUser() u: AuthUser, @Param('subjectId', ParseIntPipe) subjectId: number) {
    await this.prisma.userAnimeReview.update({
      where: { user_id_subject_id: { user_id: u.id, subject_id: subjectId } },
      data: { deleted_at: new Date() },
    });
    return { ok: true };
  }
}

@Module({ controllers: [ReviewsController] })
export class ReviewsModule {}
