import { BadRequestException, ConflictException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { createHash, createSign, randomBytes, randomUUID } from 'crypto';
import { request as undiciRequest } from 'undici';
import { PrismaService } from '../../common/prisma.service';
import { I18nService } from '../../common/i18n.service';
import { EmailService } from '../../common/email.service';
import { RedisService } from '../../common/redis.service';
import { EncryptionService } from '../../common/encryption.service';
import { Locale } from '@prisma/client';
import { LoginDto, RegisterDto } from './dto';

const BCRYPT_ROUNDS = 12;
const RESET_TTL = 60 * 60; // 1h
const OAUTH_STATE_TTL = 10 * 60; // 10 min
const OAUTH_PROVIDERS = ['github', 'google', 'apple', 'bangumi'] as const;

export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

interface OAuthState {
  provider: OAuthProvider;
  locale: Locale;
}

interface OAuthCallbackInput {
  code?: string;
  state?: string;
  user?: string;
}

interface OAuthTokens {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  id_token?: string;
}

interface OAuthProfile {
  provider: OAuthProvider;
  providerUid: string;
  email?: string;
  emailVerified?: boolean;
  nickname?: string;
  avatar?: string;
  scope?: string;
  tokens?: OAuthTokens;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly i18n: I18nService,
    private readonly email: EmailService,
    private readonly redis: RedisService,
    private readonly enc: EncryptionService,
    @Inject('CONFIG') private readonly cfg: Record<string, string>,
  ) {}

  // ---------- Registration & login ----------
  async register(dto: RegisterDto, locale: Locale, ua?: string, ip?: string) {
    const email = normalizeEmail(dto.email);
    const nickname = dto.nickname.trim();
    const exists = await this.prisma.user.findFirst({
      where: { OR: [{ email }, { nickname }] },
      select: { id: true, email: true, nickname: true },
    });
    if (exists) {
      const msg = exists.email === email ? this.i18n.t('auth.email_taken', locale) : this.i18n.t('auth.nickname_taken', locale);
      throw new ConflictException({ message: msg });
    }
    const hash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const user = await this.prisma.user.create({
      data: { email, password_hash: hash, nickname, locale },
    });
    return this.issueTokens(user.id, ua, ip);
  }

  async login(dto: LoginDto, locale: Locale, ua?: string, ip?: string) {
    const user = await this.prisma.user.findUnique({ where: { email: normalizeEmail(dto.email) } });
    if (!user || user.deleted_at) throw new UnauthorizedException(this.i18n.t('auth.invalid_credentials', locale));
    const ok = await bcrypt.compare(dto.password, user.password_hash);
    if (!ok) throw new UnauthorizedException(this.i18n.t('auth.invalid_credentials', locale));
    return this.issueTokens(user.id, ua, ip);
  }

  // ---------- Third-party OAuth login ----------
  isOAuthProvider(provider: string): provider is OAuthProvider {
    return OAUTH_PROVIDERS.includes(provider as OAuthProvider);
  }

  async createOAuthAuthorizeUrl(provider: string, locale: Locale): Promise<string> {
    if (!this.isOAuthProvider(provider)) throw new BadRequestException('unsupported_oauth_provider');
    this.assertOAuthConfigured(provider);

    const state = randomUUID();
    const payload: OAuthState = { provider, locale };
    await this.redis.client.set(`oauth:state:${state}`, JSON.stringify(payload), 'EX', OAUTH_STATE_TTL);

    const redirectUri = this.oauthRedirectUri(provider);
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.oauthClientId(provider),
      redirect_uri: redirectUri,
      state,
    });

    if (provider === 'github') params.set('scope', 'read:user user:email');
    if (provider === 'google') params.set('scope', 'openid email profile');
    if (provider === 'apple') {
      params.set('scope', 'name email');
      params.set('response_mode', 'form_post');
    }

    return `${this.oauthAuthorizeEndpoint(provider)}?${params}`;
  }

  async handleOAuthCallback(provider: string, input: OAuthCallbackInput, fallbackLocale: Locale, ua?: string, ip?: string) {
    if (!this.isOAuthProvider(provider)) throw new BadRequestException('unsupported_oauth_provider');
    if (!input.code || !input.state) throw new BadRequestException('missing_oauth_callback');

    const state = await this.consumeOAuthState(input.state);
    if (!state || state.provider !== provider) throw new BadRequestException('invalid_oauth_state');

    const profile = await this.fetchOAuthProfile(provider, input.code, input.user);
    const userId = await this.findOrCreateOAuthUser(profile, state.locale ?? fallbackLocale);
    if (profile.provider === 'bangumi') await this.persistBangumiLogin(userId, profile);

    return { ...(await this.issueTokens(userId, ua, ip)), locale: state.locale ?? fallbackLocale };
  }

  oauthLoginRedirect(locale: Locale, status: 'ok' | 'error', provider?: string) {
    const pathLocale = locale.replace('_', '-');
    const target = new URL(`${this.cfg.WEB_BASE_URL}/${pathLocale}/${status === 'ok' ? 'me' : 'login'}`);
    target.searchParams.set('oauth', status);
    if (provider) target.searchParams.set('provider', provider);
    return target.toString();
  }

  // ---------- Token rotation ----------
  async issueTokens(userId: string, ua?: string, ip?: string, family?: string) {
    const familyId = family ?? randomUUID();
    const access = await this.jwt.signAsync(
      { sub: userId, typ: 'access' },
      { secret: this.cfg.JWT_ACCESS_SECRET, expiresIn: Number(this.cfg.JWT_ACCESS_TTL) },
    );

    // Refresh: opaque random + sha256 hash stored
    const raw = randomBytes(48).toString('base64url');
    const hash = createHash('sha256').update(raw).digest('hex');
    const expiresAt = new Date(Date.now() + Number(this.cfg.JWT_REFRESH_TTL) * 1000);
    const refresh = await this.prisma.refreshToken.create({
      data: { user_id: userId, token_hash: hash, family_id: familyId, expires_at: expiresAt, user_agent: ua, ip },
    });
    return {
      access_token: access,
      access_expires_in: Number(this.cfg.JWT_ACCESS_TTL),
      refresh_token: `${refresh.id}.${raw}`,
      refresh_expires_at: expiresAt.toISOString(),
    };
  }

  /** Reuse-detection: if a revoked token in the family is presented, kill the entire family. */
  async refresh(token: string, ua?: string, ip?: string) {
    const [id, raw] = token.split('.');
    if (!id || !raw) throw new UnauthorizedException('invalid_refresh');
    const hash = createHash('sha256').update(raw).digest('hex');
    const stored = await this.prisma.refreshToken.findUnique({ where: { id } });
    if (!stored || stored.token_hash !== hash) throw new UnauthorizedException('invalid_refresh');

    if (stored.revoked_at) {
      // Reuse — revoke the whole family
      await this.prisma.refreshToken.updateMany({
        where: { family_id: stored.family_id, revoked_at: null },
        data: { revoked_at: new Date() },
      });
      throw new UnauthorizedException('reuse_detected');
    }
    if (stored.expires_at < new Date()) throw new UnauthorizedException('expired_refresh');

    // Issue new tokens, mark old as replaced
    const next = await this.issueTokens(stored.user_id, ua, ip, stored.family_id);
    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revoked_at: new Date(), replaced_by: next.refresh_token.split('.')[0] },
    });
    return next;
  }

  async logout(refreshToken?: string) {
    if (!refreshToken) return;
    const [id] = refreshToken.split('.');
    if (!id) return;
    await this.prisma.refreshToken.updateMany({
      where: { id, revoked_at: null },
      data: { revoked_at: new Date() },
    });
  }

  async logoutAllForUser(userId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { user_id: userId, revoked_at: null },
      data: { revoked_at: new Date() },
    });
  }

  // ---------- Password reset (Redis-backed token) ----------
  async forgot(email: string, locale: Locale) {
    const user = await this.prisma.user.findUnique({ where: { email: normalizeEmail(email) } });
    // Always 200 — don't leak existence
    if (!user) return { ok: true };
    const tok = randomBytes(32).toString('base64url');
    await this.redis.client.set(`pwreset:${tok}`, user.id, 'EX', RESET_TTL);
    const link = `${this.cfg.WEB_BASE_URL}/${locale.replace('_', '-')}/reset?token=${tok}`;
    await this.email.send({
      to: email,
      subject: 'Anilist — reset password',
      html: `<p>Click to reset within 1 hour: <a href="${link}">${link}</a></p>`,
      locale,
    });
    return { ok: true };
  }

  async reset(token: string, newPassword: string, locale: Locale) {
    const userId = await this.redis.client.get(`pwreset:${token}`);
    if (!userId) throw new UnauthorizedException('invalid_or_expired');
    await this.redis.client.del(`pwreset:${token}`);
    const hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await this.prisma.user.update({ where: { id: userId }, data: { password_hash: hash } });
    await this.logoutAllForUser(userId);
    return this.issueTokens(userId);
  }

  private oauthAuthorizeEndpoint(provider: OAuthProvider) {
    switch (provider) {
      case 'github': return 'https://github.com/login/oauth/authorize';
      case 'google': return 'https://accounts.google.com/o/oauth2/v2/auth';
      case 'apple': return 'https://appleid.apple.com/auth/authorize';
      case 'bangumi': return 'https://bgm.tv/oauth/authorize';
    }
  }

  private oauthTokenEndpoint(provider: OAuthProvider) {
    switch (provider) {
      case 'github': return 'https://github.com/login/oauth/access_token';
      case 'google': return 'https://oauth2.googleapis.com/token';
      case 'apple': return 'https://appleid.apple.com/auth/token';
      case 'bangumi': return 'https://bgm.tv/oauth/access_token';
    }
  }

  private oauthClientId(provider: OAuthProvider) {
    switch (provider) {
      case 'github': return this.cfg.GITHUB_CLIENT_ID;
      case 'google': return this.cfg.GOOGLE_CLIENT_ID;
      case 'apple': return this.cfg.APPLE_CLIENT_ID;
      case 'bangumi': return this.cfg.BANGUMI_CLIENT_ID;
    }
  }

  private oauthClientSecret(provider: OAuthProvider) {
    switch (provider) {
      case 'github': return this.cfg.GITHUB_CLIENT_SECRET;
      case 'google': return this.cfg.GOOGLE_CLIENT_SECRET;
      case 'apple': return this.appleClientSecret();
      case 'bangumi': return this.cfg.BANGUMI_CLIENT_SECRET;
    }
  }

  private oauthRedirectUri(provider: OAuthProvider) {
    switch (provider) {
      case 'github': return this.cfg.GITHUB_REDIRECT_URI;
      case 'google': return this.cfg.GOOGLE_REDIRECT_URI;
      case 'apple': return this.cfg.APPLE_REDIRECT_URI;
      case 'bangumi': return this.cfg.BANGUMI_LOGIN_REDIRECT_URI;
    }
  }

  private assertOAuthConfigured(provider: OAuthProvider) {
    const callbackUrl = this.oauthRedirectUri(provider);
    const missing =
      provider === 'apple'
        ? !this.cfg.APPLE_CLIENT_ID || !this.cfg.APPLE_TEAM_ID || !this.cfg.APPLE_KEY_ID || !this.cfg.APPLE_PRIVATE_KEY
        : !this.oauthClientId(provider) || !this.oauthClientSecret(provider);

    if (missing) {
      throw new BadRequestException({
        code: `${provider}_oauth_not_configured`,
        provider,
        callback_url: callbackUrl,
      });
    }
  }

  private async consumeOAuthState(state: string): Promise<OAuthState | null> {
    const key = `oauth:state:${state}`;
    const raw = await this.redis.client.get(key);
    if (!raw) return null;
    await this.redis.client.del(key);
    return JSON.parse(raw) as OAuthState;
  }

  private async fetchOAuthProfile(provider: OAuthProvider, code: string, appleUser?: string): Promise<OAuthProfile> {
    const tokens = await this.exchangeOAuthCode(provider, code);
    switch (provider) {
      case 'github': return this.githubProfile(tokens);
      case 'google': return this.googleProfile(tokens);
      case 'apple': return this.appleProfile(tokens, appleUser);
      case 'bangumi': return this.bangumiProfile(tokens);
    }
  }

  private async exchangeOAuthCode(provider: OAuthProvider, code: string): Promise<OAuthTokens> {
    const form: Record<string, string> = {
      grant_type: 'authorization_code',
      client_id: this.oauthClientId(provider),
      client_secret: this.oauthClientSecret(provider),
      code,
      redirect_uri: this.oauthRedirectUri(provider),
    };
    const { statusCode, body } = await undiciRequest(this.oauthTokenEndpoint(provider), {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
        'user-agent': this.cfg.BANGUMI_USER_AGENT || 'Anilist/0.1',
      },
      body: new URLSearchParams(form).toString(),
    });
    const text = await body.text();
    if (statusCode < 200 || statusCode >= 300) throw new BadRequestException(`oauth_token_${provider}_${statusCode}`);
    return JSON.parse(text) as OAuthTokens;
  }

  private async oauthGet<T>(url: string, accessToken: string): Promise<T> {
    const { statusCode, body } = await undiciRequest(url, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${accessToken}`,
        'user-agent': this.cfg.BANGUMI_USER_AGENT || 'Anilist/0.1',
      },
    });
    const text = await body.text();
    if (statusCode < 200 || statusCode >= 300) throw new BadRequestException(`oauth_profile_${statusCode}`);
    return JSON.parse(text) as T;
  }

  private async githubProfile(tokens: OAuthTokens): Promise<OAuthProfile> {
    const user = await this.oauthGet<{ id: number; login: string; name?: string; avatar_url?: string; email?: string }>(
      'https://api.github.com/user',
      tokens.access_token,
    );
    const emails = await this.oauthGet<{ email: string; primary: boolean; verified: boolean }[]>(
      'https://api.github.com/user/emails',
      tokens.access_token,
    ).catch(() => []);
    const email = emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified);
    return {
      provider: 'github',
      providerUid: String(user.id),
      email: email?.email ?? user.email,
      emailVerified: email ? email.verified : Boolean(user.email),
      nickname: user.name || user.login,
      avatar: user.avatar_url,
      scope: tokens.scope,
      tokens,
    };
  }

  private async googleProfile(tokens: OAuthTokens): Promise<OAuthProfile> {
    const user = await this.oauthGet<{ sub: string; email?: string; email_verified?: boolean; name?: string; picture?: string }>(
      'https://openidconnect.googleapis.com/v1/userinfo',
      tokens.access_token,
    );
    return {
      provider: 'google',
      providerUid: user.sub,
      email: user.email,
      emailVerified: user.email_verified,
      nickname: user.name,
      avatar: user.picture,
      scope: tokens.scope,
      tokens,
    };
  }

  private appleProfile(tokens: OAuthTokens, appleUser?: string): OAuthProfile {
    const claims = tokens.id_token ? this.decodeJwtPayload(tokens.id_token) : {};
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const expiresAt = typeof claims.exp === 'number' ? claims.exp : 0;
    if (
      !claims.sub ||
      claims.iss !== 'https://appleid.apple.com' ||
      !audience.includes(this.cfg.APPLE_CLIENT_ID) ||
      expiresAt <= Math.floor(Date.now() / 1000)
    ) {
      throw new BadRequestException('invalid_apple_identity');
    }
    let name: string | undefined;
    if (appleUser) {
      try {
        const parsed = JSON.parse(appleUser) as { name?: { firstName?: string; lastName?: string } };
        name = [parsed.name?.firstName, parsed.name?.lastName].filter(Boolean).join(' ') || undefined;
      } catch {}
    }
    return {
      provider: 'apple',
      providerUid: String(claims.sub ?? ''),
      email: claims.email,
      emailVerified: claims.email_verified === true || claims.email_verified === 'true',
      nickname: name,
      scope: tokens.scope,
      tokens,
    };
  }

  private async bangumiProfile(tokens: OAuthTokens): Promise<OAuthProfile> {
    const user = await this.oauthGet<{ id: number; username?: string; nickname?: string; avatar?: { large?: string; medium?: string; small?: string } }>(
      'https://api.bgm.tv/v0/me',
      tokens.access_token,
    );
    return {
      provider: 'bangumi',
      providerUid: String(user.id),
      nickname: user.nickname || user.username,
      avatar: user.avatar?.large ?? user.avatar?.medium ?? user.avatar?.small,
      scope: tokens.scope,
      tokens,
    };
  }

  private async findOrCreateOAuthUser(profile: OAuthProfile, locale: Locale): Promise<string> {
    if (!profile.providerUid) throw new BadRequestException('missing_oauth_subject');

    const existingAccount = await this.prisma.authAccount.findUnique({
      where: { provider_provider_uid: { provider: profile.provider, provider_uid: profile.providerUid } },
      include: { user: true },
    });
    if (existingAccount) {
      if (existingAccount.user.deleted_at) throw new UnauthorizedException('account_deleted');
      await this.updateOAuthProfile(existingAccount.user_id, profile);
      return existingAccount.user_id;
    }

    const linkableUser = await this.findLinkableOAuthUser(profile);
    if (linkableUser) {
      await this.prisma.authAccount.create({
        data: {
          user_id: linkableUser.id,
          provider: profile.provider,
          provider_uid: profile.providerUid,
          scope: profile.scope,
        },
      });
      await this.updateOAuthProfile(linkableUser.id, profile);
      return linkableUser.id;
    }

    const passwordHash = await bcrypt.hash(`oauth:${profile.provider}:${profile.providerUid}:${randomUUID()}`, BCRYPT_ROUNDS);
    const user = await this.prisma.user.create({
      data: {
        email: this.oauthEmail(profile),
        email_verified_at: profile.email && profile.emailVerified ? new Date() : undefined,
        password_hash: passwordHash,
        nickname: await this.uniqueNickname(profile.nickname || `${profile.provider} user`),
        avatar: profile.avatar,
        locale,
        bangumi_uid: profile.provider === 'bangumi' ? profile.providerUid : undefined,
        auth_accounts: {
          create: {
            provider: profile.provider,
            provider_uid: profile.providerUid,
            scope: profile.scope,
          },
        },
      },
    });
    return user.id;
  }

  private async findLinkableOAuthUser(profile: OAuthProfile) {
    if (profile.provider === 'bangumi') {
      const byBangumi = await this.prisma.user.findUnique({ where: { bangumi_uid: profile.providerUid } });
      if (byBangumi && !byBangumi.deleted_at) return byBangumi;
    }
    // Auto-link by email ONLY when BOTH sides are verified (P1-1): the provider must assert
    // the email is verified, and the site account must have verified it too. Otherwise an
    // attacker could pre-register with the victim's email and capture their OAuth login.
    if (profile.email && profile.emailVerified === true) {
      const byEmail = await this.prisma.user.findUnique({ where: { email: profile.email } });
      if (byEmail && !byEmail.deleted_at && byEmail.email_verified_at) return byEmail;
    }
    return null;
  }

  private async updateOAuthProfile(userId: string, profile: OAuthProfile) {
    const data: { avatar?: string; bangumi_uid?: string; email_verified_at?: Date } = {};
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { avatar: true, email_verified_at: true } });
    if (profile.avatar && !user?.avatar) data.avatar = profile.avatar;
    if (profile.email && profile.emailVerified && !user?.email_verified_at) data.email_verified_at = new Date();
    if (profile.provider === 'bangumi') data.bangumi_uid = profile.providerUid;
    if (Object.keys(data).length) await this.prisma.user.update({ where: { id: userId }, data });
  }

  private async persistBangumiLogin(userId: string, profile: OAuthProfile) {
    const tokens = profile.tokens;
    if (!tokens?.access_token || !tokens.refresh_token || !tokens.expires_in) return;
    const access = this.enc.encrypt(tokens.access_token);
    const refresh = this.enc.encrypt(tokens.refresh_token);
    await this.prisma.bangumiAccount.upsert({
      where: { user_id: userId },
      create: {
        user_id: userId,
        bangumi_uid: profile.providerUid,
        access_token_enc: access.ciphertext, access_token_iv: access.iv, access_token_tag: access.tag,
        refresh_token_enc: refresh.ciphertext, refresh_token_iv: refresh.iv, refresh_token_tag: refresh.tag,
        expires_at: new Date(Date.now() + tokens.expires_in * 1000),
        scope: tokens.scope,
      },
      update: {
        bangumi_uid: profile.providerUid,
        access_token_enc: access.ciphertext, access_token_iv: access.iv, access_token_tag: access.tag,
        refresh_token_enc: refresh.ciphertext, refresh_token_iv: refresh.iv, refresh_token_tag: refresh.tag,
        expires_at: new Date(Date.now() + tokens.expires_in * 1000),
        scope: tokens.scope,
        last_sync_error: null,
      },
    });
  }

  private oauthEmail(profile: OAuthProfile) {
    if (profile.email) return profile.email;
    const safeUid = profile.providerUid.toLowerCase().replace(/[^a-z0-9._+-]/g, '-').slice(0, 80);
    return `${profile.provider}.${safeUid}@oauth.local`;
  }

  private async uniqueNickname(raw: string) {
    const cleaned = raw.trim().replace(/\s+/g, ' ');
    const base = (cleaned.length >= 2 ? cleaned : 'OAuth User').slice(0, 24);
    for (let i = 0; i < 20; i += 1) {
      const candidate = i === 0 ? base : `${base.slice(0, Math.max(2, 23 - String(i).length))}${i}`;
      const exists = await this.prisma.user.findUnique({ where: { nickname: candidate }, select: { id: true } });
      if (!exists) return candidate;
    }
    return `${base.slice(0, 15)}-${randomBytes(4).toString('hex')}`;
  }

  private appleClientSecret() {
    const privateKey = this.cfg.APPLE_PRIVATE_KEY.replace(/\\n/g, '\n');
    const now = Math.floor(Date.now() / 1000);
    const header = this.base64urlJson({ alg: 'ES256', kid: this.cfg.APPLE_KEY_ID });
    const payload = this.base64urlJson({
      iss: this.cfg.APPLE_TEAM_ID,
      iat: now,
      exp: now + 60 * 60 * 24 * 180,
      aud: 'https://appleid.apple.com',
      sub: this.cfg.APPLE_CLIENT_ID,
    });
    const data = `${header}.${payload}`;
    const signature = createSign('SHA256').update(data).sign({ key: privateKey, dsaEncoding: 'ieee-p1363' });
    return `${data}.${signature.toString('base64url')}`;
  }

  private base64urlJson(value: unknown) {
    return Buffer.from(JSON.stringify(value)).toString('base64url');
  }

  private decodeJwtPayload(token: string) {
    const payload = token.split('.')[1];
    if (!payload) return {};
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, any>;
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
