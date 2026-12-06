import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Queue } from 'bullmq';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { EncryptionService } from '../../common/encryption.service';
import { I18nService } from '../../common/i18n.service';
import { BangumiClient } from './bangumi.client';
import { QUEUE_NAMES } from '../../common/queue.module';
import { Locale } from '@prisma/client';

const STATE_TTL = 600; // 10 min

@Injectable()
export class BangumiService {
  private readonly logger = new Logger('BangumiService');
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly enc: EncryptionService,
    private readonly i18n: I18nService,
    private readonly client: BangumiClient,
    @Inject('CONFIG') private readonly cfg: Record<string, string>,
    @Inject(`Q_${QUEUE_NAMES.bangumi}`) private readonly bangumiQueue: Queue,
  ) {}

  async createAuthorizeUrl(userId: string): Promise<{ url: string; state: string }> {
    if (!this.cfg.BANGUMI_CLIENT_ID || !this.cfg.BANGUMI_CLIENT_SECRET) {
      const callbackUrl =
        this.cfg.BANGUMI_REDIRECT_URI ||
        `${this.cfg.PUBLIC_BASE_URL}/api/integrations/bangumi/callback`;

      throw new BadRequestException({
        code: 'bangumi_not_configured',
        callback_url: callbackUrl,
        message:
          `Bangumi 绑定尚未开启。请站点管理员在 https://bgm.tv/dev/app 创建应用,` +
          `把 callback 设置为 ${callbackUrl},` +
          `并在服务器 .env.production 填写 BANGUMI_CLIENT_ID / BANGUMI_CLIENT_SECRET 后重启 API。`,
      });
    }
    const state = randomUUID();
    await this.redis.client.set(`bgm:state:${state}`, userId, 'EX', STATE_TTL);
    return { url: this.client.buildAuthorizeUrl(state), state };
  }

  async hasPendingBindingState(state: string) {
    return (await this.redis.client.exists(`bgm:state:${state}`)) === 1;
  }

  /** Exchange code, encrypt tokens at rest, fetch /v0/me, persist binding, enqueue first sync. */
  async handleCallback(code: string, state: string, locale: Locale) {
    const userId = await this.redis.client.get(`bgm:state:${state}`);
    if (!userId) throw new BadRequestException(this.i18n.t('bangumi.state_invalid', locale));
    await this.redis.client.del(`bgm:state:${state}`);

    const tokens = await this.client.exchangeCode(code);
    const me = await this.client.getMe(tokens.access_token);

    const access = this.enc.encrypt(tokens.access_token);
    const refresh = this.enc.encrypt(tokens.refresh_token);
    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000);

    await this.prisma.bangumiAccount.upsert({
      where: { user_id: userId },
      create: {
        user_id: userId,
        bangumi_uid: String(me.id),
        access_token_enc: access.ciphertext, access_token_iv: access.iv, access_token_tag: access.tag,
        refresh_token_enc: refresh.ciphertext, refresh_token_iv: refresh.iv, refresh_token_tag: refresh.tag,
        expires_at: expiresAt,
        scope: tokens.scope,
      },
      update: {
        bangumi_uid: String(me.id),
        access_token_enc: access.ciphertext, access_token_iv: access.iv, access_token_tag: access.tag,
        refresh_token_enc: refresh.ciphertext, refresh_token_iv: refresh.iv, refresh_token_tag: refresh.tag,
        expires_at: expiresAt,
        scope: tokens.scope,
        last_sync_error: null,
      },
    });

    await this.prisma.user.update({ where: { id: userId }, data: { bangumi_uid: String(me.id) } });

    // Enqueue full import
    const job = await this.prisma.importJob.create({ data: { user_id: userId, status: 'pending' } });
    await this.bangumiQueue.add('import', { userId, jobId: job.id, mode: 'full' }, { jobId: job.id });
    return { ok: true, importJobId: job.id, bangumi_uid: me.id, nickname: me.nickname };
  }

  async unbind(userId: string, options: { keepData: boolean }) {
    await this.prisma.bangumiAccount.deleteMany({ where: { user_id: userId } });
    await this.prisma.user.update({ where: { id: userId }, data: { bangumi_uid: null } });
    if (!options.keepData) {
      // Delete records imported from bangumi only
      await this.prisma.userAnimeRecord.deleteMany({ where: { user_id: userId, source: 'bangumi' } });
    }
    return { ok: true };
  }

  /** Decrypt and return a usable access_token, refreshing if expired. */
  async getValidAccessToken(userId: string): Promise<string | null> {
    const acct = await this.prisma.bangumiAccount.findUnique({ where: { user_id: userId } });
    if (!acct) return null;
    const now = new Date();
    const accessToken = this.enc.decrypt(acct.access_token_enc, acct.access_token_iv, acct.access_token_tag);
    if (acct.expires_at > new Date(now.getTime() + 60_000)) return accessToken;

    const refreshToken = this.enc.decrypt(acct.refresh_token_enc, acct.refresh_token_iv, acct.refresh_token_tag);
    const next = await this.client.refreshTokens(refreshToken);
    const ax = this.enc.encrypt(next.access_token);
    const rx = this.enc.encrypt(next.refresh_token);
    await this.prisma.bangumiAccount.update({
      where: { user_id: userId },
      data: {
        access_token_enc: ax.ciphertext, access_token_iv: ax.iv, access_token_tag: ax.tag,
        refresh_token_enc: rx.ciphertext, refresh_token_iv: rx.iv, refresh_token_tag: rx.tag,
        expires_at: new Date(Date.now() + next.expires_in * 1000),
      },
    });
    return next.access_token;
  }

  async setSyncFreq(userId: string, freq: 'off' | 'daily' | 'weekly') {
    await this.prisma.bangumiAccount.update({ where: { user_id: userId }, data: { sync_freq: freq } });
    return { ok: true };
  }

  async triggerImport(userId: string) {
    const acct = await this.prisma.bangumiAccount.findUnique({ where: { user_id: userId } });
    if (!acct) throw new BadRequestException('not_bound');
    const job = await this.prisma.importJob.create({ data: { user_id: userId, status: 'pending' } });
    await this.bangumiQueue.add('import', { userId, jobId: job.id, mode: 'full' }, { jobId: job.id });
    return { jobId: job.id };
  }
}
