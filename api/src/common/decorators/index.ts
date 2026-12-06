import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { Locale } from '@prisma/client';

export interface AuthUser {
  id: string;
  email: string;
  is_admin: boolean;
  locale: Locale;
}

/** @CurrentUser() — non-null after JwtAuthGuard or decorated controllers. */
export const CurrentUser = createParamDecorator((_, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
  return req.user as AuthUser;
});

/** @OptionalUser() — undefined for guests. */
export const OptionalUser = createParamDecorator((_, ctx: ExecutionContext): AuthUser | undefined => {
  const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
  return req.user;
});

/** @LocaleParam() — preferred locale from `?lang`, header, or user setting. */
export const LocaleParam = createParamDecorator((_, ctx: ExecutionContext): Locale => {
  const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser; locale?: Locale }>();
  return req.locale ?? req.user?.locale ?? 'zh_CN';
});

export const IS_PUBLIC_KEY = 'isPublic';
export const IS_OPTIONAL_AUTH_KEY = 'isOptionalAuth';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const OptionalAuth = () => SetMetadata(IS_OPTIONAL_AUTH_KEY, true);
