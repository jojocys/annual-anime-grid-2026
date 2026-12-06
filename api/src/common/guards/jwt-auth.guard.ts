import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_OPTIONAL_AUTH_KEY, IS_PUBLIC_KEY, type AuthUser } from '../decorators';
import { PrismaService } from '../prisma.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    @Inject('CONFIG') private readonly cfg: Record<string, string>,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [ctx.getHandler(), ctx.getClass()]);
    const isOptional = this.reflector.getAllAndOverride<boolean>(IS_OPTIONAL_AUTH_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic && !isOptional) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const auth = req.headers.authorization;
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : undefined;

    if (!token) {
      if (isOptional || isPublic) return true;
      throw new UnauthorizedException('missing_token');
    }
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; typ?: string }>(token, { secret: this.cfg.JWT_ACCESS_SECRET });
      if (payload.typ && payload.typ !== 'access') throw new UnauthorizedException('invalid_token_type');
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, email: true, is_admin: true, locale: true, banned_until: true, deleted_at: true },
      });
      if (!user || user.deleted_at) throw new UnauthorizedException('user_not_found');
      if (user.banned_until && user.banned_until > new Date()) throw new UnauthorizedException('banned');
      req.user = { id: user.id, email: user.email, is_admin: user.is_admin, locale: user.locale };
      return true;
    } catch (err) {
      if (isOptional || isPublic) return true;
      throw new UnauthorizedException('invalid_token');
    }
  }
}
