import { Body, Controller, Delete, Get, Inject, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import { BangumiService } from './bangumi.service';
import { CurrentUser, LocaleParam, Public, type AuthUser } from '../../common/decorators';
import { Locale } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { IsBoolean, IsIn } from 'class-validator';
import { AuthService } from '../auth/auth.service';

class UnbindDto { @IsBoolean() keepData!: boolean; }
class FreqDto { @IsIn(['off', 'daily', 'weekly']) freq!: 'off' | 'daily' | 'weekly'; }

const COOKIE_REFRESH = 'refresh_token';

@ApiTags('integrations.bangumi')
@Controller({ path: 'integrations/bangumi' })
export class BangumiController {
  constructor(
    private readonly svc: BangumiService,
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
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

  /** Authenticated user clicks "bind"; we issue an authorize URL with a server-stored state. */
  @Get('oauth-url')
  oauthUrl(@CurrentUser() user: AuthUser) {
    return this.svc.createAuthorizeUrl(user.id);
  }

  /** Bangumi redirects here. We exchange code → encrypt → store → enqueue import → bounce to web. */
  @Public()
  @Get('callback')
  async callback(
    @Query('code') code: string,
    @Query('state') state: string,
    @LocaleParam() locale: Locale,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!code || !state) return res.redirect(this.auth.oauthLoginRedirect(locale, 'error', 'bangumi'));

    const isBinding = await this.svc.hasPendingBindingState(state);
    try {
      if (isBinding) {
        const r = await this.svc.handleCallback(code, state, locale);
        return res.redirect(`${this.cfg.WEB_BASE_URL}/${locale.replace('_', '-')}/settings?bangumi=ok&job=${r.importJobId}`);
      }

      const tokens = await this.auth.handleOAuthCallback('bangumi', { code, state }, locale, req.headers['user-agent'], req.ip);
      this.setRefreshCookie(res, tokens.refresh_token, tokens.refresh_expires_at);
      return res.redirect(this.auth.oauthLoginRedirect(tokens.locale, 'ok', 'bangumi'));
    } catch (e) {
      if (!isBinding) return res.redirect(this.auth.oauthLoginRedirect(locale, 'error', 'bangumi'));
      return res.redirect(`${this.cfg.WEB_BASE_URL}/${locale.replace('_', '-')}/settings?bangumi=error`);
    }
  }

  @Post('sync')
  triggerImport(@CurrentUser() user: AuthUser) { return this.svc.triggerImport(user.id); }

  @Post('sync-freq')
  setFreq(@CurrentUser() user: AuthUser, @Body() dto: FreqDto) { return this.svc.setSyncFreq(user.id, dto.freq); }

  @Get('import-jobs/:id')
  async job(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const job = await this.prisma.importJob.findUnique({ where: { id }, include: { items: { take: 50, orderBy: { created_at: 'desc' } } } });
    if (!job || job.user_id !== user.id) return { error: 'not_found' };
    return job;
  }

  @Delete()
  unbind(@CurrentUser() user: AuthUser, @Body() dto: UnbindDto) { return this.svc.unbind(user.id, { keepData: dto.keepData }); }
}
