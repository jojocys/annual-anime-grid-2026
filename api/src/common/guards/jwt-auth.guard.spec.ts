import { UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';
import { IS_OPTIONAL_AUTH_KEY, IS_PUBLIC_KEY } from '../decorators';

function contextFor(req: any = {}) {
  return {
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as any;
}

describe('JwtAuthGuard', () => {
  const cfg = { JWT_ACCESS_SECRET: 'secret' };

  function guardWith(flags: { public?: boolean; optional?: boolean }, user: any = { id: 'u1', email: 'u@example.com', is_admin: false, locale: 'zh_CN', banned_until: null, deleted_at: null }) {
    const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub: 'u1', typ: 'access' }) };
    const reflector = {
      getAllAndOverride: jest.fn((key: string) => {
        if (key === IS_PUBLIC_KEY) return flags.public;
        if (key === IS_OPTIONAL_AUTH_KEY) return flags.optional;
        return undefined;
      }),
    };
    const prisma = { user: { findUnique: jest.fn().mockResolvedValue(user) } };
    return { guard: new JwtAuthGuard(jwt as any, reflector as any, prisma as any, cfg), jwt, prisma };
  }

  it('hydrates req.user for public optional routes when a valid bearer token is present', async () => {
    const req: any = { headers: { authorization: 'Bearer token' } };
    const { guard, jwt } = guardWith({ public: true, optional: true });

    await expect(guard.canActivate(contextFor(req))).resolves.toBe(true);

    expect(jwt.verifyAsync).toHaveBeenCalledWith('token', { secret: cfg.JWT_ACCESS_SECRET });
    expect(req.user).toMatchObject({ id: 'u1', email: 'u@example.com' });
  });

  it('allows public optional routes without a token', async () => {
    const req: any = { headers: {} };
    const { guard, jwt } = guardWith({ public: true, optional: true });

    await expect(guard.canActivate(contextFor(req))).resolves.toBe(true);

    expect(jwt.verifyAsync).not.toHaveBeenCalled();
    expect(req.user).toBeUndefined();
  });

  it('rejects protected routes without a token', async () => {
    const req = { headers: {} };
    const { guard } = guardWith({});

    await expect(guard.canActivate(contextFor(req))).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
