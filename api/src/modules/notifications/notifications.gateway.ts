import { Inject, Injectable, Logger } from '@nestjs/common';
import { WebSocketGateway, WebSocketServer, OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { RedisService } from '../../common/redis.service';
import { PrismaService } from '../../common/prisma.service';

@Injectable()
@WebSocketGateway({ namespace: '/notifications', cors: { origin: true, credentials: true } })
export class NotificationsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger('Notifications');

  constructor(
    private readonly jwt: JwtService,
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    @Inject('CONFIG') private readonly cfg: Record<string, string>,
  ) {}

  async handleConnection(socket: Socket) {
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
      await socket.join(`user:${payload.sub}`);
      await this.redis.client.set(`presence:${payload.sub}`, '1', 'EX', 60);
    } catch {
      socket.disconnect(true);
    }
  }

  async handleDisconnect(socket: Socket) {
    if (socket.data.userId) await this.redis.client.del(`presence:${socket.data.userId}`);
  }

  /** Server-side: push a notification to a user's room. */
  push(userId: string, payload: unknown) {
    this.server.to(`user:${userId}`).emit('notification', payload);
  }

  disconnectUser(userId: string) {
    this.server?.to(`user:${userId}`).disconnectSockets(true);
  }
}
