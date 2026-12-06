import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SubjectsService } from './subjects.service';
import { OptionalAuth, OptionalUser, Public, type AuthUser } from '../../common/decorators';

@ApiTags('subjects')
@Controller('subjects')
export class SubjectsController {
  constructor(private readonly svc: SubjectsService) {}

  @Public()
  @Get()
  list(@Query('kind') kind?: string, @Query('year') year?: string, @Query('offset') offset = '0', @Query('limit') limit = '30') {
    return this.svc.list({ kind, year, offset: Number(offset), limit: Number(limit) });
  }

  @Public()
  @OptionalAuth()
  @Get(':id')
  async get(@Param('id', ParseIntPipe) id: number, @OptionalUser() u?: AuthUser) {
    const subject = await this.svc.detail(id);
    const friends = u ? await this.svc.friendsWatching(id, u.id) : [];
    return { ...subject, friends_watching: friends };
  }

  /** Lightweight friends-watching endpoint for the client-side subject page module. */
  @Public()
  @OptionalAuth()
  @Get(':id/friends')
  async friends(@Param('id', ParseIntPipe) id: number, @OptionalUser() u?: AuthUser) {
    return u ? this.svc.friendsWatching(id, u.id) : [];
  }
}
