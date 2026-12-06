import { Body, Controller, Get, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsArray, IsString, MaxLength } from 'class-validator';
import { Injectable, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { CurrentUser, type AuthUser } from '../../common/decorators';
import { MessagesGateway } from './messages.gateway';
import { VisibilityService } from '../../common/visibility.service';

@Injectable()
class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vis: VisibilityService,
    private readonly gateway: MessagesGateway,
  ) {}

  async listConversations(userId: string) {
    const memberships = await this.prisma.conversationMember.findMany({
      where: { user_id: userId },
      include: {
        conversation: {
          include: {
            members: { include: { user: { select: { id: true, nickname: true, avatar: true } } } },
            messages: { orderBy: { created_at: 'desc' }, take: 1 },
          },
        },
      },
      orderBy: { conversation: { updated_at: 'desc' } },
    });
    return memberships.map((m) => {
      const last = m.conversation.messages[0];
      const unread = last && (!m.last_read_at || last.created_at > m.last_read_at) ? 1 : 0;
      return {
        id: m.conversation.id,
        is_group: m.conversation.is_group,
        members: m.conversation.members.map((mm) => mm.user),
        last_message: last,
        unread,
        updated_at: m.conversation.updated_at,
      };
    });
  }

  async openOrCreate(userId: string, peerId: string) {
    if (userId === peerId) throw new ForbiddenException('self');
    // Block check
    const blocked = await this.prisma.friendship.findFirst({
      where: { status: 'blocked', OR: [{ user_id: peerId, friend_id: userId }, { user_id: userId, friend_id: peerId }] },
    });
    if (blocked) throw new ForbiddenException('blocked');

    // Find existing 1:1
    const mine = await this.prisma.conversationMember.findMany({
      where: { user_id: userId, conversation: { is_group: false } },
      select: { conversation_id: true },
    });
    const ids = mine.map((m) => m.conversation_id);
    const shared = await this.prisma.conversation.findFirst({
      where: { id: { in: ids }, is_group: false, members: { some: { user_id: peerId } } },
    });
    if (shared) return shared;
    return this.prisma.conversation.create({
      data: { is_group: false, members: { create: [{ user_id: userId }, { user_id: peerId }] } },
    });
  }

  async listMessages(userId: string, conversationId: string, before?: Date, limit = 50) {
    const member = await this.prisma.conversationMember.findUnique({
      where: { conversation_id_user_id: { conversation_id: conversationId, user_id: userId } },
    });
    if (!member) throw new ForbiddenException('not_a_member');
    const messages = await this.prisma.message.findMany({
      where: { conversation_id: conversationId, ...(before ? { created_at: { lt: before } } : {}) },
      orderBy: { created_at: 'asc' },
      take: limit,
    });
    await this.prisma.conversationMember.update({
      where: { conversation_id_user_id: { conversation_id: conversationId, user_id: userId } },
      data: { last_read_at: new Date() },
    });
    return messages;
  }

  async send(userId: string, conversationId: string, body: string) {
    if (!body.trim()) throw new ForbiddenException('empty');
    const member = await this.prisma.conversationMember.findUnique({
      where: { conversation_id_user_id: { conversation_id: conversationId, user_id: userId } },
    });
    if (!member) throw new ForbiddenException('not_a_member');
    const msg = await this.prisma.message.create({
      data: { conversation_id: conversationId, author_id: userId, body },
    });
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { updated_at: new Date() } });
    // Push to all other members via WS
    const members = await this.prisma.conversationMember.findMany({
      where: { conversation_id: conversationId, NOT: { user_id: userId } },
    });
    for (const m of members) {
      this.gateway.push(m.user_id, { type: 'message', conversationId, message: msg });
      await this.prisma.notification.create({
        data: { user_id: m.user_id, type: 'dm', payload: { conversationId, fromUserId: userId, preview: body.slice(0, 80) } },
      });
    }
    return msg;
  }

  async recall(userId: string, messageId: string) {
    const m = await this.prisma.message.findUnique({ where: { id: messageId } });
    if (!m || m.author_id !== userId) throw new ForbiddenException();
    if (Date.now() - m.created_at.getTime() > 2 * 60_000) throw new ForbiddenException('too_late');
    await this.prisma.message.update({ where: { id: messageId }, data: { recalled_at: new Date() } });
    this.gateway.broadcastConv(m.conversation_id, { type: 'recall', messageId });
    return { ok: true };
  }
}

class SendDto { @IsString() @MaxLength(4000) body!: string }
class OpenDto { @IsString() peerId!: string }

@ApiTags('messages')
@Controller()
class MessagesController {
  constructor(private readonly svc: MessagesService) {}

  @Get('conversations')
  list(@CurrentUser() u: AuthUser) { return this.svc.listConversations(u.id); }

  @Post('conversations')
  open(@CurrentUser() u: AuthUser, @Body() dto: OpenDto) { return this.svc.openOrCreate(u.id, dto.peerId); }

  @Get('conversations/:id/messages')
  msgs(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.listMessages(u.id, id); }

  @Post('conversations/:id/messages')
  send(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: SendDto) {
    return this.svc.send(u.id, id, dto.body);
  }

  @Post('messages/:id/recall')
  recall(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.recall(u.id, id); }
}

@Module({
  controllers: [MessagesController],
  providers: [MessagesService, MessagesGateway],
  exports: [MessagesService, MessagesGateway],
})
export class MessagesModule {}
