import { Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDate, IsEnum, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import type { Request } from 'express';
import { Locale, PollCandidateType, PollMode, PollResultVisibility, Visibility } from '@prisma/client';
import { PollsService } from './polls.service';
import { CurrentUser, LocaleParam, OptionalAuth, OptionalUser, Public, type AuthUser } from '../../common/decorators';
import { AdminGuard } from '../../common/guards/admin.guard';

class OptionDto {
  @IsOptional() @IsString() ref_type?: string;
  @IsOptional() @IsInt() ref_id?: number;
  @IsString() @MaxLength(120) label!: string;
  @IsOptional() @IsString() image_url?: string;
}

class CreatePollDto {
  @IsObject() title_i18n!: Record<string, string>;
  @IsOptional() @IsObject() description_i18n?: Record<string, string>;
  @IsEnum(PollCandidateType) candidate_type!: PollCandidateType;
  @IsEnum(PollMode) mode!: PollMode;
  @IsOptional() @IsInt() @Min(2) @Max(50) multi_max?: number;
  @IsDate() @Type(() => Date) starts_at!: Date;
  @IsDate() @Type(() => Date) ends_at!: Date;
  @IsEnum(Visibility) visibility!: Visibility;
  @IsEnum(PollResultVisibility) result_visibility!: PollResultVisibility;
  @IsOptional() @IsInt() @Min(0) min_user_level?: number;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => OptionDto) options!: OptionDto[];
}

class VoteDto {
  @IsArray() option_ids!: string[];
  @IsOptional() @IsArray() rank_order?: number[];
  @IsOptional() @IsString() clientFingerprint?: string;
}

@ApiTags('polls')
@Controller('polls')
export class PollsController {
  constructor(private readonly svc: PollsService) {}

  @Public()
  @OptionalAuth()
  @Get()
  list(@Query('category') category: any, @OptionalUser() u?: AuthUser) {
    return this.svc.listPublic(category, u?.id);
  }

  @Public()
  @OptionalAuth()
  @Get(':id')
  detail(@Param('id') id: string, @OptionalUser() u?: AuthUser) {
    return this.svc.detail(id, u?.id);
  }

  @Post()
  create(@CurrentUser() u: AuthUser, @Body() dto: CreatePollDto, @LocaleParam() locale: Locale) {
    return this.svc.create(u.id, dto, locale);
  }

  @Post(':id/votes')
  vote(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() dto: VoteDto,
    @LocaleParam() locale: Locale,
    @Req() req: Request,
  ) {
    const ip = req.ip ?? '';
    const ua = req.headers['user-agent'] ?? '';
    return this.svc.vote(u.id, id, dto.option_ids, dto.rank_order, ip, ua, locale);
  }

  @Delete(':id/votes')
  withdraw(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.withdraw(u.id, id); }

  @UseGuards(AdminGuard)
  @Post(':id/close')
  close(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.close(u.id, id); }

  @UseGuards(AdminGuard)
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.softDelete(u.id, id); }
}
