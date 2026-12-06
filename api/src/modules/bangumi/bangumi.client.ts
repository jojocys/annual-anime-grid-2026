import { Inject, Injectable, Logger } from '@nestjs/common';
import { request as undiciRequest } from 'undici';
import { RedisService } from '../../common/redis.service';

interface BangumiTokens {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number; // seconds
  user_id: number;
  scope?: string;
}

interface BangumiUser {
  id: number;
  username: string;
  nickname: string;
  avatar?: { large?: string; medium?: string; small?: string };
}

interface BangumiSubject {
  id: number;
  type: number;
  name: string;
  name_cn?: string;
  summary?: string;
  date?: string;
  air_weekday?: number;
  images?: { large?: string; common?: string };
  total_episodes?: number;
  rating?: { score?: number; total?: number };
  collection?: { collect?: number };
  meta_tags?: string[];
  tags?: { name: string; count: number }[];
  infobox?: { key: string; value: string | { v: string }[] }[];
}

interface BangumiCollectionItem {
  subject_id: number;
  subject_type: number;
  type: number;       // 1 wish 2 watched 3 watching 4 hold 5 dropped
  rate: number;
  comment?: string;
  tags?: string[];
  ep_status?: number;
  vol_status?: number;
  updated_at?: string;
  subject?: BangumiSubject;
}

const TYPE_MAP: Record<number, 'wish' | 'watched' | 'watching' | 'on_hold' | 'dropped'> = {
  1: 'wish',
  2: 'watched',
  3: 'watching',
  4: 'on_hold',
  5: 'dropped',
};

@Injectable()
export class BangumiClient {
  private readonly logger = new Logger('BangumiClient');
  private readonly base = 'https://api.bgm.tv';
  private readonly oauthBase = 'https://bgm.tv/oauth';
  // Bangumi recommends ≤ 1 req/sec per token. We use a Redis token bucket.
  private readonly rateKeyPrefix = 'bgm:rate:';

  constructor(
    @Inject('CONFIG') private readonly cfg: Record<string, string>,
    private readonly redis: RedisService,
  ) {}

  /** Throttle outbound calls per UID (best-effort, last write wins). */
  private async throttle(uid: string) {
    const key = `${this.rateKeyPrefix}${uid}`;
    const ok = await this.redis.client.set(key, '1', 'PX', 1000, 'NX');
    if (!ok) {
      // Wait until the second tick frees up
      await new Promise((r) => setTimeout(r, 1100));
    }
  }

  // ---------- OAuth ----------
  buildAuthorizeUrl(state: string): string {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.cfg.BANGUMI_CLIENT_ID,
      redirect_uri: this.cfg.BANGUMI_REDIRECT_URI,
      state,
    });
    return `${this.oauthBase}/authorize?${params}`;
  }

  async exchangeCode(code: string): Promise<BangumiTokens> {
    return this.tokenRequest({
      grant_type: 'authorization_code',
      client_id: this.cfg.BANGUMI_CLIENT_ID,
      client_secret: this.cfg.BANGUMI_CLIENT_SECRET,
      code,
      redirect_uri: this.cfg.BANGUMI_REDIRECT_URI,
    });
  }

  async refreshTokens(refreshToken: string): Promise<BangumiTokens> {
    return this.tokenRequest({
      grant_type: 'refresh_token',
      client_id: this.cfg.BANGUMI_CLIENT_ID,
      client_secret: this.cfg.BANGUMI_CLIENT_SECRET,
      refresh_token: refreshToken,
      redirect_uri: this.cfg.BANGUMI_REDIRECT_URI,
    });
  }

  private async tokenRequest(form: Record<string, string>): Promise<BangumiTokens> {
    const body = new URLSearchParams(form).toString();
    const { statusCode, body: respBody } = await undiciRequest(`${this.oauthBase}/access_token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
        'user-agent': this.cfg.BANGUMI_USER_AGENT,
      },
      body,
    });
    const text = await respBody.text();
    if (statusCode < 200 || statusCode >= 300) {
      this.logger.error(`Bangumi token: ${statusCode} ${text}`);
      throw new Error(`bangumi_token_${statusCode}`);
    }
    return JSON.parse(text);
  }

  // ---------- v0 API ----------
  async getMe(accessToken: string): Promise<BangumiUser> {
    return this.apiGet<BangumiUser>('/v0/me', accessToken);
  }

  async getSubject(id: number): Promise<BangumiSubject> {
    return this.apiGet<BangumiSubject>(`/v0/subjects/${id}`);
  }

  async getCalendar(): Promise<unknown> {
    return this.apiGet<unknown>('/calendar');
  }

  async listCollections(uid: string, opts: { offset?: number; limit?: number; type?: number; subject_type?: number } = {}, accessToken?: string) {
    const params = new URLSearchParams({
      subject_type: String(opts.subject_type ?? 2),  // 2 = anime
      ...(opts.type ? { type: String(opts.type) } : {}),
      offset: String(opts.offset ?? 0),
      limit: String(opts.limit ?? 50),
    });
    return this.apiGet<{ total: number; data: BangumiCollectionItem[] }>(`/v0/users/${uid}/collections?${params}`, accessToken);
  }

  /**
   * Reverse-sync: set the current user's collection state on a subject.
   * type: 1 wish · 2 watched · 3 watching · 4 on_hold · 5 dropped
   * Returns true if the row was created/updated, false on 404 (subject not on Bangumi).
   */
  async setCollection(accessToken: string, subjectId: number, type: 1 | 2 | 3 | 4 | 5, extras: { rate?: number; private?: boolean } = {}) {
    await this.throttle('bearer:' + accessToken.slice(0, 8));
    const { statusCode, body } = await undiciRequest(`${this.base}/v0/users/-/collections/${subjectId}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'user-agent': this.cfg.BANGUMI_USER_AGENT,
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ type, ...(extras.rate != null ? { rate: extras.rate } : {}), private: extras.private ?? false }),
    });
    const text = await body.text();
    if (statusCode === 204 || statusCode === 200) return true;
    if (statusCode === 404) return false;
    throw new Error(`bangumi_${statusCode}_${text.slice(0, 100)}`);
  }

  // ---------- HTTP helper ----------
  private async apiGet<T>(path: string, accessToken?: string): Promise<T> {
    if (accessToken) await this.throttle('bearer:' + accessToken.slice(0, 8));
    else await this.throttle('public');
    const { statusCode, body } = await undiciRequest(`${this.base}${path}`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'user-agent': this.cfg.BANGUMI_USER_AGENT,
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      },
    });
    const text = await body.text();
    if (statusCode < 200 || statusCode >= 300) {
      throw new Error(`bangumi_${statusCode}_${text.slice(0, 100)}`);
    }
    return JSON.parse(text) as T;
  }

  static collectionTypeToStatus(type: number) {
    return TYPE_MAP[type] ?? 'wish';
  }
}
