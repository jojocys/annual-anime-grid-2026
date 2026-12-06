import { Inject, Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, OnGatewayDisconnect, SubscribeMessage, WebSocketGateway, WebSocketServer, ConnectedSocket, MessageBody } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../common/prisma.service';

interface AuthSocket extends Socket {
  data: { userId: string; conversationIds?: Set<string> };
}

@Injectable()
@WebSocketGateway({ namespace: '/messages', cors: { origin: true, credentials: true } })
export class MessagesGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger('Messages');

  constructor(
    private readonly jwt: JwtService,
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    @Inject('CONFIG') private readonly cfg: Record<string, string>,
  ) {}

  async handleConnection(socket: AuthSocket) {
    try {
      const token = (socket.handshake.auth?.token as string) || (socket.handshake.headers['authorization']?.toString().replace(/^Bearer\s+/i, ''));
      if (!token) { socket.disconnect(true); return; }
      const payload = await this.jwt.verifyAsync<{ sub: string }>(token, { secret: this.cfg.JWT_ACCESS_SECRET });
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, banned_until: true, deleted_at: true },
      });
      if (!user || user.deleted_at || (user.banned_until && user.banned_until > new Date())) {
        socket.disconnect(true);
        return;
      }
      socket.data.userId = payload.sub;
      // Join all of the user's conversation rooms + a personal room.
      const memberships = await this.prisma.conversationMember.findMany({
        where: { user_id: payload.sub }, select: { conversation_id: true },
      });
      socket.data.conversationIds = new Set(memberships.map((m) => m.conversation_id));
      for (const m of memberships) await socket.join(`conv:${m.conversation_id}`);
      await socket.join(`user:${payload.sub}`);
      await this.redis.client.set(`presence:${payload.sub}`, '1', 'EX', 60);
    } catch {
      socket.disconnect(true);
    }
  }

  async handleDisconnect(socket: AuthSocket) {
    if (socket.data.userId) await this.redis.client.del(`presence:${socket.data.userId}`);
  }

  @SubscribeMessage('typing')
  typing(@ConnectedSocket() socket: AuthSocket, @MessageBody() data: { conversationId: string; typing: boolean }) {
    if (!data.conversationId) return;
    if (!socket.data.conversationIds?.has(data.conversationId)) return;
    socket.to(`conv:${data.conversationId}`).emit('typing', { userId: socket.data.userId, ...data });
  }

  /** Server pushes a new message to a target user. */
  push(userId: string, payload: unknown) {
    this.server.to(`user:${userId}`).emit('message', payload);
  }

  broadcastConv(conversationId: string, payload: unknown) {
    this.server.to(`conv:${conversationId}`).emit('message', payload);
  }

  disconnectUser(userId: string) {
    this.server?.to(`user:${userId}`).disconnectSockets(true);
  }
}
