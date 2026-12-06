import { Body, Controller, Delete, Get, Param, Patch, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { Locale, Visibility } from '@prisma/client';
import { UsersService } from './users.service';
import { CurrentUser, OptionalAuth, OptionalUser, Public, type AuthUser } from '../../common/decorators';

class UpdatePrefsDto {
  @IsOptional() @IsEnum(Locale) locale?: Locale;
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @IsEnum(Visibility) default_visibility?: Visibility;
  @IsOptional() privacy_overrides?: Record<string, Visibility>;
  @IsOptional() @IsString() @MaxLength(280) bio?: string;
  @IsOptional() @IsString() region?: string;
  @IsOptional() @IsString() @Length(2, 24) nickname?: string;
  @IsOptional() @IsString() avatar?: string;
}
class DeleteDto { @IsIn(['hard', 'anonymize']) mode!: 'hard' | 'anonymize'; }

@ApiTags('users')
@Controller()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  me(@CurrentUser() u: AuthUser) { return this.users.me(u.id); }

  @Patch('me/preferences')
  prefs(@CurrentUser() u: AuthUser, @Body() dto: UpdatePrefsDto) { return this.users.updatePrefs(u.id, dto); }

  @Get('me/export')
  async exportJson(@CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response) {
    res.setHeader('content-type', 'application/json');
    res.setHeader('content-disposition', `attachment; filename="anilist-${u.id}.json"`);
    return this.users.exportData(u.id);
  }

  @Delete('me')
  remove(@CurrentUser() u: AuthUser, @Body() dto: DeleteDto) { return this.users.deleteAccount(u.id, dto.mode); }

  @Public()
  @OptionalAuth()
  @Get('users/:id')
  profile(@Param('id') id: string, @OptionalUser() u?: AuthUser) {
    return this.users.profile(id, u?.id);
  }
}
