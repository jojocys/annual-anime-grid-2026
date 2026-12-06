import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, HttpCode, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { ForgotDto, LoginDto, RegisterDto, ResetDto } from './dto';
import { LocaleParam, Public } from '../../common/decorators';
import { Locale } from '@prisma/client';

const COOKIE_REFRESH = 'refresh_token';

@ApiTags('auth')
@Controller({ path: 'auth' })
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject('CONFIG') private readonly cfg: Record<string, string>,
  ) {}

  private refreshCookieOptions(expiresAt?: string): CookieOptions {
    return {
      httpOnly: true,
      sameSite: (this.cfg.COOKIE_SAME_SITE as CookieOptions['sameSite']) ?? 'lax',
      secure: this.cfg.COOKIE_SECURE === 'true',
      signed: true,
      expires: expiresAt ? new Date(expiresAt) : undefined,
      path: '/api/auth',
    };
  }

  private setRefreshCookie(res: Response, token: string, expiresAt: string) {
    res.cookie(COOKIE_REFRESH, token, this.refreshCookieOptions(expiresAt));
  }

  private clearRefreshCookie(res: Response) {
    res.clearCookie(COOKIE_REFRESH, this.refreshCookieOptions());
  }

  @Public()
  @Throttle({ auth: { limit: 5, ttl: 60_000 } })
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @LocaleParam() locale: Locale,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.auth.register(dto, locale, req.headers['user-agent'], req.ip);
    this.setRefreshCookie(res, tokens.refresh_token, tokens.refresh_expires_at);
    return tokens;
  }

  @Public()
  @Throttle({ auth: { limit: 10, ttl: 60_000 } })
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @LocaleParam() locale: Locale,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.auth.login(dto, locale, req.headers['user-agent'], req.ip);
    this.setRefreshCookie(res, tokens.refresh_token, tokens.refresh_expires_at);
    return tokens;
  }

  @Public()
  @Throttle({ auth: { limit: 20, ttl: 60_000 } })
  @Get('oauth/:provider')
  async startOAuth(
    @Param('provider') provider: string,
    @LocaleParam() locale: Locale,
    @Res() res: Response,
  ) {
    try {
      const url = await this.auth.createOAuthAuthorizeUrl(provider, locale);
      return res.redirect(url);
    } catch {
      return res.redirect(this.auth.oauthLoginRedirect(locale, 'error', provider));
    }
  }

  @Public()
  @Throttle({ auth: { limit: 30, ttl: 60_000 } })
  @Get('oauth/:provider/callback')
  async oauthCallbackGet(
    @Param('provider') provider: string,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @LocaleParam() locale: Locale,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.finishOAuth(provider, { code, state }, locale, req, res);
  }

  @Public()
  @Throttle({ auth: { limit: 30, ttl: 60_000 } })
  @Post('oauth/:provider/callback')
  async oauthCallbackPost(
    @Param('provider') provider: string,
    @Body('code') code: string | undefined,
    @Body('state') state: string | undefined,
    @Body('user') user: string | undefined,
    @LocaleParam() locale: Locale,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.finishOAuth(provider, { code, state, user }, locale, req, res);
  }

  @Public()
  @HttpCode(200)
  @Throttle({ auth: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookie = (req.signedCookies?.[COOKIE_REFRESH] as string | undefined) ?? (req.body?.refresh_token as string | undefined);
    if (!cookie) throw new UnauthorizedException('no_refresh');
    const tokens = await this.auth.refresh(cookie, req.headers['user-agent'], req.ip);
    this.setRefreshCookie(res, tokens.refresh_token, tokens.refresh_expires_at);
    return tokens;
  }

  @Public()
  @HttpCode(204)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookie = (req.signedCookies?.[COOKIE_REFRESH] as string | undefined) ?? (req.body?.refresh_token as string | undefined);
    await this.auth.logout(cookie);
    this.clearRefreshCookie(res);
  }

  @Public()
  @Throttle({ auth: { limit: 3, ttl: 60_000 } })
  @Post('forgot-password')
  async forgot(@Body() dto: ForgotDto, @LocaleParam() locale: Locale) {
    return this.auth.forgot(dto.email, locale);
  }

  @Public()
  @Throttle({ auth: { limit: 5, ttl: 60_000 } })
  @Post('reset-password')
  async reset(@Body() dto: ResetDto, @LocaleParam() locale: Locale, @Res({ passthrough: true }) res: Response) {
    const tokens = await this.auth.reset(dto.token, dto.password, locale);
    this.setRefreshCookie(res, tokens.refresh_token, tokens.refresh_expires_at);
    return tokens;
  }

  private async finishOAuth(
    provider: string,
    input: { code?: string; state?: string; user?: string },
    locale: Locale,
    req: Request,
    res: Response,
  ) {
    try {
      const tokens = await this.auth.handleOAuthCallback(provider, input, locale, req.headers['user-agent'], req.ip);
      this.setRefreshCookie(res, tokens.refresh_token, tokens.refresh_expires_at);
      return res.redirect(this.auth.oauthLoginRedirect(tokens.locale, 'ok', provider));
    } catch {
      return res.redirect(this.auth.oauthLoginRedirect(locale, 'error', provider));
    }
  }
}
