import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { Visibility } from '@prisma/client';
import { GridsService } from './grids.service';
import { CurrentUser, OptionalAuth, OptionalUser, Public, type AuthUser } from '../../common/decorators';
import { PrismaService } from '../../common/prisma.service';

class GridItemDto {
  @IsString() ref_type!: 'subject' | 'character';
  @IsInt() ref_id!: number;
  @IsOptional() @IsString() @MaxLength(100) reason?: string;
  @IsInt() order!: number;
}

class UpsertGridDto {
  @IsInt() @Min(0) @Max(8) position!: number;
  @IsString() template_key!: string;
  @IsOptional() @IsString() @MaxLength(50) custom_title?: string;
  @IsEnum(Visibility) visibility!: Visibility;
  @IsBoolean() contribute_to_public!: boolean;
  @IsArray() @ArrayMaxSize(9) @ValidateNested({ each: true }) @Type(() => GridItemDto) items!: GridItemDto[];
}

class ReorderDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => ReorderItem) items!: ReorderItem[];
}
class ReorderItem {
  @IsString() id!: string;
  @IsInt() @Min(0) @Max(8) position!: number;
}

@ApiTags('grids')
@Controller()
export class GridsController {
  constructor(private readonly grids: GridsService, private readonly prisma: PrismaService) {}

  @Get('me/grids')
  mine(@CurrentUser() u: AuthUser) { return this.grids.listMine(u.id); }

  @Public()
  @OptionalAuth()
  @Get('users/:id/grids')
  forUser(@Param('id') id: string, @OptionalUser() u?: AuthUser) {
    return this.grids.listForUser(id, u?.id);
  }

  @Post('me/grids')
  upsert(@CurrentUser() u: AuthUser, @Body() dto: UpsertGridDto) {
    return this.grids.upsert(u.id, dto);
  }

  @Patch('me/grids/reorder')
  reorder(@CurrentUser() u: AuthUser, @Body() dto: ReorderDto) {
    return this.grids.reorder(u.id, dto.items);
  }

  @Delete('me/grids/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.grids.remove(u.id, id);
  }

  // Public main aggregate page (§2.4 主题榜单)
  @Public()
  @Get('community/grids/rankings')
  async aggregate(@Query('template') template = 'starter', @Query('limit') limit = '50') {
    const rows = await this.prisma.gridAggregateSnapshot.findMany({
      where: { template_key: template },
      orderBy: { rank: 'asc' },
      take: Math.min(Number(limit) || 50, 200),
    });
    return { template_key: template, rows, source_count: rows.length };
  }

  // Live aggregate of community grid choices — counts per (template, subject).
  // Returns Top-N per template_key. Used by /polls plaza default-template view.
  @Public()
  @Get('community/grids/summary')
  async summary(@Query('topN') topN = '5') {
    const top = Math.min(Number(topN) || 5, 20);
    const items = await this.prisma.showcaseGridItem.findMany({
      where: {
        grid: { visibility: 'public', contribute_to_public: true },
        ref_type: 'subject',
      },
      include: { grid: { select: { template_key: true } } },
    });
    const counts = new Map<string, Map<number, number>>();
    for (const it of items) {
      const tpl = it.grid.template_key;
      if (!counts.has(tpl)) counts.set(tpl, new Map());
      const inner = counts.get(tpl)!;
      inner.set(it.ref_id, (inner.get(it.ref_id) ?? 0) + 1);
    }
    const subjectIds = new Set<number>();
    for (const inner of counts.values()) for (const k of inner.keys()) subjectIds.add(k);
    const subjects = subjectIds.size
      ? await this.prisma.animeSubject.findMany({
          where: { id: { in: [...subjectIds] } },
          select: { id: true, name: true, name_cn: true, cover: true },
        })
      : [];
    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    const result: { template_key: string; total_grids: number; rows: any[] }[] = [];
    for (const [tpl, inner] of counts) {
      const rows = [...inner.entries()]
        .sort(([, a], [, b]) => b - a)
        .slice(0, top)
        .map(([id, votes]) => ({ subject: subjectMap.get(id) ?? null, votes }));
      result.push({ template_key: tpl, total_grids: [...inner.values()].reduce((a, b) => a + b, 0), rows });
    }
    return { templates: result };
  }
}
