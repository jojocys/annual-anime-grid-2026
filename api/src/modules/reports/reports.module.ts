import { Body, Controller, Get, Module, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { ReportStatus, ReportTargetType } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { CurrentUser, type AuthUser } from '../../common/decorators';
import { AdminGuard } from '../../common/guards/admin.guard';

class ReportDto {
  @IsEnum(ReportTargetType) target_type!: ReportTargetType;
  @IsString() target_id!: string;
  @IsOptional() @IsString() target_user_id?: string;
  @IsString() @MaxLength(80) reason!: string;
  @IsOptional() @IsString() @MaxLength(1000) details?: string;
}

@ApiTags('reports')
@Controller('reports')
class ReportsController {
  constructor(private readonly prisma: PrismaService) {}

  @Post()
  file(@CurrentUser() u: AuthUser, @Body() dto: ReportDto) {
    return this.prisma.report.create({ data: { filer_id: u.id, ...dto } });
  }

  @UseGuards(AdminGuard)
  @Get()
  list(@Query('status') status?: ReportStatus) {
    return this.prisma.report.findMany({
      where: { ...(status ? { status } : {}) },
      orderBy: { created_at: 'desc' }, take: 100,
      include: { filer: { select: { id: true, nickname: true } } },
    });
  }

  @UseGuards(AdminGuard)
  @Post(':id/resolve')
  resolve(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.prisma.report.update({
      where: { id }, data: { status: 'resolved', resolved_by: u.id, resolved_at: new Date() },
    });
  }
}

@Module({ controllers: [ReportsController] })
export class ReportsModule {}
