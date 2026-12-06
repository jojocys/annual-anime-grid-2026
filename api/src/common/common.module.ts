import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PrismaService } from './prisma.service';
import { RedisService } from './redis.service';
import { EncryptionService } from './encryption.service';
import { S3Service } from './s3.service';
import { EmailService } from './email.service';
import { I18nService } from './i18n.service';
import { VisibilityService } from './visibility.service';

@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [
    {
      provide: 'CONFIG',
      useFactory: (cfg: ConfigService) => {
        const NODE_ENV = cfg.get<string>('NODE_ENV') ?? 'development';
        const isProd = NODE_ENV === 'production';
        const value = (key: string, fallback = '', requiredInProd = false) => {
          const raw = cfg.get<string>(key)?.trim();
          if (raw) return raw;
          if (isProd && requiredInProd) throw new Error(`Missing required production env: ${key}`);
          return fallback;
        };

        const PUBLIC_BASE_URL = value('PUBLIC_BASE_URL', 'http://localhost:4000', true);
        const WEB_BASE_URL = value('WEB_BASE_URL', 'http://localhost:3000', true);
        const BANGUMI_REDIRECT_URI = value('BANGUMI_REDIRECT_URI', `${PUBLIC_BASE_URL}/api/integrations/bangumi/callback`);

        return {
          NODE_ENV,
          PORT: value('PORT', '4000'),
          PUBLIC_BASE_URL,
          WEB_BASE_URL,
          CORS_ORIGINS: value('CORS_ORIGINS', 'http://localhost:3000', true),
          DATABASE_URL: value('DATABASE_URL', '', true),
          REDIS_URL: value('REDIS_URL', 'redis://localhost:6379', true),
          JWT_ACCESS_SECRET: value('JWT_ACCESS_SECRET', '', true),
          JWT_REFRESH_SECRET: value('JWT_REFRESH_SECRET', '', true),
          JWT_ACCESS_TTL: value('JWT_ACCESS_TTL', '900'),
          JWT_REFRESH_TTL: value('JWT_REFRESH_TTL', '2592000'),
          COOKIE_SECRET: value('COOKIE_SECRET', 'cookie-dev', true),
          COOKIE_SAME_SITE: value('COOKIE_SAME_SITE', isProd ? 'none' : 'lax'),
          COOKIE_SECURE: value('COOKIE_SECURE', isProd ? 'true' : 'false'),
          TRUST_PROXY: value('TRUST_PROXY', isProd ? '1' : 'false'),
          ENC_KEY_HEX: value('ENC_KEY_HEX', '', true),
          BANGUMI_CLIENT_ID: value('BANGUMI_CLIENT_ID'),
          BANGUMI_CLIENT_SECRET: value('BANGUMI_CLIENT_SECRET'),
          BANGUMI_REDIRECT_URI,
          BANGUMI_LOGIN_REDIRECT_URI: value('BANGUMI_LOGIN_REDIRECT_URI', BANGUMI_REDIRECT_URI),
          BANGUMI_USER_AGENT: value('BANGUMI_USER_AGENT', 'Anilist/0.1 (https://itsmygo.net)'),
          // Daily/weekly Bangumi catalog sync + first-boot fill. Off in dev so local runs don't hit Bangumi.
          CATALOG_AUTO_SYNC: value('CATALOG_AUTO_SYNC', isProd ? 'true' : 'false'),
          GITHUB_CLIENT_ID: value('GITHUB_CLIENT_ID'),
          GITHUB_CLIENT_SECRET: value('GITHUB_CLIENT_SECRET'),
          GITHUB_REDIRECT_URI: value('GITHUB_REDIRECT_URI', `${PUBLIC_BASE_URL}/api/auth/oauth/github/callback`),
          GOOGLE_CLIENT_ID: value('GOOGLE_CLIENT_ID'),
          GOOGLE_CLIENT_SECRET: value('GOOGLE_CLIENT_SECRET'),
          GOOGLE_REDIRECT_URI: value('GOOGLE_REDIRECT_URI', `${PUBLIC_BASE_URL}/api/auth/oauth/google/callback`),
          APPLE_CLIENT_ID: value('APPLE_CLIENT_ID'),
          APPLE_TEAM_ID: value('APPLE_TEAM_ID'),
          APPLE_KEY_ID: value('APPLE_KEY_ID'),
          APPLE_PRIVATE_KEY: value('APPLE_PRIVATE_KEY'),
          APPLE_REDIRECT_URI: value('APPLE_REDIRECT_URI', `${PUBLIC_BASE_URL}/api/auth/oauth/apple/callback`),
          S3_ENDPOINT: value('S3_ENDPOINT', 'http://localhost:9000'),
          S3_REGION: value('S3_REGION', 'us-east-1'),
          S3_BUCKET: value('S3_BUCKET', 'anilist-cl'),
          S3_ACCESS_KEY: value('S3_ACCESS_KEY', 'minioadmin'),
          S3_SECRET_KEY: value('S3_SECRET_KEY', 'minioadmin'),
          S3_PUBLIC_BASE: value('S3_PUBLIC_BASE', 'http://localhost:9000/anilist-cl'),
          MEILI_HOST: value('MEILI_HOST', 'http://localhost:7700'),
          MEILI_KEY: value('MEILI_KEY'),
          EMAIL_PROVIDER: value('EMAIL_PROVIDER', 'stub'),
          RESEND_API_KEY: value('RESEND_API_KEY'),
          EMAIL_FROM: value('EMAIL_FROM', 'AniList CL <noreply@example.com>'),
          ENABLE_SWAGGER: value('ENABLE_SWAGGER', isProd ? 'false' : 'true'),
        };
      },
      inject: [ConfigService],
    },
    PrismaService,
    RedisService,
    EncryptionService,
    S3Service,
    EmailService,
    I18nService,
    VisibilityService,
  ],
  exports: [
    'CONFIG',
    PrismaService,
    RedisService,
    EncryptionService,
    S3Service,
    EmailService,
    I18nService,
    VisibilityService,
    JwtModule,
  ],
})
export class CommonModule {}
