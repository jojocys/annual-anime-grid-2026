import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min, Length } from 'class-validator';
import { Recommendation, Visibility, WatchStatus } from '@prisma/client';
import { RecordsService } from './records.service';
import { CurrentUser, type AuthUser } from '../../common/decorators';

class UpsertRecordDto {
  @IsOptional() @IsEnum(WatchStatus) status?: WatchStatus;
  // 0.5 steps (half-stars) — step validated in the service.
  @IsOptional() @IsNumber() @Min(0) @Max(10) rating?: number;
  @IsOptional() @IsInt() @Min(0) progress?: number;
  @IsOptional() @IsEnum(Visibility) visibility?: Visibility;
  @IsOptional() tags?: string[];
  @IsOptional() started_at?: Date;
  @IsOptional() finished_at?: Date;
  @IsOptional() @IsInt() rewatch_count?: number;
  @IsOptional() @IsEnum(Recommendation) recommend?: Recommendation;
}

class VisibilityDto { @IsEnum(Visibility) visibility!: Visibility; }

@ApiTags('records')
@Controller()
export class RecordsController {
  constructor(private readonly svc: RecordsService) {}

  @Get('me/anime-record-filters')
  filters(@CurrentUser() u: AuthUser) {
    return this.svc.filterOptions(u.id);
  }

  @Get('me/anime-records')
  list(
    @CurrentUser() u: AuthUser,
    @Query('status') status?: WatchStatus,
    @Query('year') year?: string,
    @Query('tag') tag?: string,
    @Query('studio') studio?: string,
    @Query('kind') kind?: string,
    @Query('source') source?: string,
    @Query('q') q?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '50',
  ) {
    return this.svc.listMine(u.id, { status, year, tag, studio, kind, source, q }, Number(page), Number(pageSize));
  }

  /** The current user's own record on a subject (null when none). */
  @Get('me/anime-records/:subjectId')
  one(@CurrentUser() u: AuthUser, @Param('subjectId', ParseIntPipe) subjectId: number) {
    return this.svc.findMine(u.id, subjectId);
  }

  @Patch('me/anime-records/:subjectId')
  upsert(@CurrentUser() u: AuthUser, @Param('subjectId', ParseIntPipe) subjectId: number, @Body() dto: UpsertRecordDto) {
    return this.svc.upsert(u.id, subjectId, dto);
  }

  @Patch('me/anime-records/:subjectId/visibility')
  vis(@CurrentUser() u: AuthUser, @Param('subjectId', ParseIntPipe) subjectId: number, @Body() dto: VisibilityDto) {
    return this.svc.setVisibility(u.id, subjectId, dto.visibility);
  }

  @Delete('me/anime-records/:subjectId')
  remove(@CurrentUser() u: AuthUser, @Param('subjectId', ParseIntPipe) subjectId: number) {
    return this.svc.remove(u.id, subjectId);
  }
}
