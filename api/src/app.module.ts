import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { LocaleMiddleware } from './common/middleware/locale.middleware';

import { CommonModule } from './common/common.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { BangumiModule } from './modules/bangumi/bangumi.module';
import { SubjectsModule } from './modules/subjects/subjects.module';
import { CharactersModule } from './modules/characters/characters.module';
import { SeasonsModule } from './modules/seasons/seasons.module';
import { RecordsModule } from './modules/records/records.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { GridsModule } from './modules/grids/grids.module';
import { PollsModule } from './modules/polls/polls.module';
import { CommentsModule } from './modules/comments/comments.module';
import { FriendsModule } from './modules/friends/friends.module';
import { MessagesModule } from './modules/messages/messages.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { RankingsModule } from './modules/rankings/rankings.module';
import { StatsModule } from './modules/stats/stats.module';
import { SearchModule } from './modules/search/search.module';
import { AdminModule } from './modules/admin/admin.module';
import { UploadsModule } from './modules/uploads/uploads.module';
import { ReportsModule } from './modules/reports/reports.module';
import { HealthModule } from './modules/health/health.module';
import { MetricsModule } from './modules/metrics/metrics.module';
import { SedaiModule } from './modules/sedai/sedai.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { AnnualAnimeGridModule } from './modules/annual-anime-grid/annual-anime-grid.module';
import { QueueModule } from './common/queue.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../.env'] }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        transport: undefined,    // pretty disabled; install pino-pretty if you want pretty dev logs
        redact: {
          paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            'res.headers["set-cookie"]',
            '*.password',
            '*.password_hash',
            '*.access_token',
            '*.refresh_token',
          ],
          remove: true,
        },
        customProps: () => ({ service: 'api' }),
      },
    }),
    ThrottlerModule.forRoot([
      { name: 'default', ttl: 60_000, limit: 120 },
      { name: 'auth', ttl: 60_000, limit: 10 },
    ]),
    ScheduleModule.forRoot(),
    CommonModule,
    QueueModule,
    AuthModule,
    UsersModule,
    BangumiModule,
    SubjectsModule,
    CharactersModule,
    SeasonsModule,
    RecordsModule,
    ReviewsModule,
    GridsModule,
    PollsModule,
    CommentsModule,
    FriendsModule,
    MessagesModule,
    NotificationsModule,
    RankingsModule,
    StatsModule,
    SearchModule,
    AdminModule,
    UploadsModule,
    ReportsModule,
    HealthModule,
    MetricsModule,
    SedaiModule,
    CatalogModule,
    AnnualAnimeGridModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(LocaleMiddleware).forRoutes('{*splat}');
  }
}
