-- CreateEnum
CREATE TYPE "WatchStatus" AS ENUM ('wish', 'watching', 'watched', 'on_hold', 'dropped');

-- CreateEnum
CREATE TYPE "Visibility" AS ENUM ('public', 'friends', 'private');

-- CreateEnum
CREATE TYPE "CharacterGender" AS ENUM ('male', 'female', 'other', 'unknown');

-- CreateEnum
CREATE TYPE "PollCandidateType" AS ENUM ('subject', 'character', 'staff', 'text');

-- CreateEnum
CREATE TYPE "PollMode" AS ENUM ('single', 'multi', 'rank');

-- CreateEnum
CREATE TYPE "PollResultVisibility" AS ENUM ('after_vote', 'after_end', 'always');

-- CreateEnum
CREATE TYPE "PollStatus" AS ENUM ('pending', 'running', 'ended');

-- CreateEnum
CREATE TYPE "SeasonName" AS ENUM ('spring', 'summer', 'autumn', 'winter');

-- CreateEnum
CREATE TYPE "Locale" AS ENUM ('zh-CN', 'zh-TW', 'ja', 'en');

-- CreateEnum
CREATE TYPE "AnimeKind" AS ENUM ('TV', 'Movie', 'OVA', 'WEB', 'Special');

-- CreateEnum
CREATE TYPE "FriendshipStatus" AS ENUM ('pending', 'accepted', 'blocked');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('friend_request', 'comment_reply', 'liked', 'dm', 'bangumi_sync', 'friend_update', 'new_episode', 'new_discussion', 'system');

-- CreateEnum
CREATE TYPE "ImportJobStatus" AS ENUM ('pending', 'running', 'succeeded', 'failed', 'cancelled');

-- CreateEnum
CREATE TYPE "ReportTargetType" AS ENUM ('comment', 'review', 'poll', 'user', 'message');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('open', 'resolved', 'dismissed');

-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('admin', 'moderator');

-- CreateEnum
CREATE TYPE "Recommendation" AS ENUM ('like', 'recommend', 'not_recommend');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified_at" TIMESTAMP(3),
    "password_hash" TEXT NOT NULL,
    "nickname" TEXT NOT NULL,
    "avatar" TEXT,
    "bio" VARCHAR(280),
    "region" TEXT,
    "birthday" DATE,
    "locale" "Locale" NOT NULL DEFAULT 'zh-CN',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    "default_visibility" "Visibility" NOT NULL DEFAULT 'friends',
    "privacy_overrides" JSONB NOT NULL DEFAULT '{}',
    "bangumi_uid" TEXT,
    "level" INTEGER NOT NULL DEFAULT 0,
    "is_admin" BOOLEAN NOT NULL DEFAULT false,
    "admin_role" "AdminRole",
    "banned_until" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthAccount" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_uid" TEXT NOT NULL,
    "scope" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "family_id" TEXT NOT NULL,
    "user_agent" TEXT,
    "ip" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "replaced_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BangumiAccount" (
    "user_id" TEXT NOT NULL,
    "bangumi_uid" TEXT NOT NULL,
    "access_token_enc" BYTEA NOT NULL,
    "access_token_iv" BYTEA NOT NULL,
    "access_token_tag" BYTEA NOT NULL,
    "refresh_token_enc" BYTEA NOT NULL,
    "refresh_token_iv" BYTEA NOT NULL,
    "refresh_token_tag" BYTEA NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "scope" TEXT,
    "sync_freq" TEXT NOT NULL DEFAULT 'daily',
    "last_synced_at" TIMESTAMP(3),
    "last_sync_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BangumiAccount_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "AnimeSubject" (
    "id" INTEGER NOT NULL,
    "kind" "AnimeKind" NOT NULL,
    "name" TEXT NOT NULL,
    "name_cn" TEXT,
    "name_en" TEXT,
    "summary_zh_cn" TEXT,
    "summary_zh_tw" TEXT,
    "summary_ja" TEXT,
    "summary_en" TEXT,
    "cover" TEXT,
    "air_date" DATE,
    "air_weekday" INTEGER,
    "air_time_jst" TEXT,
    "episodes" INTEGER,
    "duration_min" INTEGER,
    "original_work" TEXT,
    "bangumi_score" DOUBLE PRECISION,
    "bangumi_voters" INTEGER,
    "site_score" DOUBLE PRECISION,
    "site_voters" INTEGER,
    "favorites" INTEGER,
    "cached_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnimeSubject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubjectAlias" (
    "id" SERIAL NOT NULL,
    "subject_id" INTEGER NOT NULL,
    "lang" TEXT NOT NULL,
    "alias" TEXT NOT NULL,

    CONSTRAINT "SubjectAlias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubjectTag" (
    "id" SERIAL NOT NULL,
    "subject_id" INTEGER NOT NULL,
    "tag_key" TEXT NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SubjectTag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TagI18n" (
    "key" TEXT NOT NULL,
    "zh_CN" TEXT NOT NULL,
    "zh_TW" TEXT NOT NULL,
    "ja" TEXT NOT NULL,
    "en" TEXT NOT NULL,

    CONSTRAINT "TagI18n_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "SubjectStudio" (
    "id" SERIAL NOT NULL,
    "subject_id" INTEGER NOT NULL,
    "studio" TEXT NOT NULL,

    CONSTRAINT "SubjectStudio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubjectStaff" (
    "id" SERIAL NOT NULL,
    "subject_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,

    CONSTRAINT "SubjectStaff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnimeSeason" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "season" "SeasonName" NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnimeSeason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnimeBroadcast" (
    "id" SERIAL NOT NULL,
    "subject_id" INTEGER NOT NULL,
    "season_id" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "time_jst" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',

    CONSTRAINT "AnimeBroadcast_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnimeEpisode" (
    "id" SERIAL NOT NULL,
    "subject_id" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT,
    "air_at" TIMESTAMP(3),

    CONSTRAINT "AnimeEpisode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Character" (
    "id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "name_cn" TEXT,
    "name_en" TEXT,
    "gender" "CharacterGender" NOT NULL DEFAULT 'unknown',
    "image" TEXT,
    "summary_zh_cn" TEXT,
    "summary_ja" TEXT,
    "summary_en" TEXT,
    "cv" TEXT[],
    "votes_total" INTEGER NOT NULL DEFAULT 0,
    "cached_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Character_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubjectCharacter" (
    "subject_id" INTEGER NOT NULL,
    "character_id" INTEGER NOT NULL,
    "role" TEXT NOT NULL,

    CONSTRAINT "SubjectCharacter_pkey" PRIMARY KEY ("subject_id","character_id")
);

-- CreateTable
CREATE TABLE "UserAnimeRecord" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "subject_id" INTEGER NOT NULL,
    "status" "WatchStatus" NOT NULL,
    "rating" DOUBLE PRECISION,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "visibility" "Visibility" NOT NULL DEFAULT 'friends',
    "tags" TEXT[],
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "rewatch_count" INTEGER NOT NULL DEFAULT 0,
    "recommend" "Recommendation",
    "source" TEXT NOT NULL DEFAULT 'manual',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserAnimeRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserAnimeReview" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "subject_id" INTEGER NOT NULL,
    "rating" DOUBLE PRECISION,
    "content" VARCHAR(280) NOT NULL,
    "lang" "Locale" NOT NULL,
    "visibility" "Visibility" NOT NULL DEFAULT 'public',
    "spoiler" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "UserAnimeReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShowcaseGrid" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "template_key" TEXT NOT NULL,
    "custom_title" TEXT,
    "description_zh_cn" TEXT,
    "description_ja" TEXT,
    "description_en" TEXT,
    "visibility" "Visibility" NOT NULL DEFAULT 'public',
    "contribute_to_public" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShowcaseGrid_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShowcaseGridItem" (
    "id" TEXT NOT NULL,
    "grid_id" TEXT NOT NULL,
    "ref_type" TEXT NOT NULL,
    "ref_id" INTEGER NOT NULL,
    "reason" VARCHAR(100),
    "order" INTEGER NOT NULL,

    CONSTRAINT "ShowcaseGridItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Poll" (
    "id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "title_i18n" JSONB NOT NULL,
    "description_i18n" JSONB,
    "candidate_type" "PollCandidateType" NOT NULL,
    "mode" "PollMode" NOT NULL,
    "multi_max" INTEGER,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "visibility" "Visibility" NOT NULL DEFAULT 'public',
    "result_visibility" "PollResultVisibility" NOT NULL DEFAULT 'after_vote',
    "status" "PollStatus" NOT NULL DEFAULT 'pending',
    "is_official" BOOLEAN NOT NULL DEFAULT false,
    "total_votes" INTEGER NOT NULL DEFAULT 0,
    "min_user_level" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "Poll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PollOption" (
    "id" TEXT NOT NULL,
    "poll_id" TEXT NOT NULL,
    "ref_type" TEXT,
    "ref_id" INTEGER,
    "label" TEXT NOT NULL,
    "image_url" TEXT,
    "order" INTEGER NOT NULL,
    "votes" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PollOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PollVote" (
    "id" TEXT NOT NULL,
    "poll_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "option_ids" TEXT[],
    "rank_order" INTEGER[],
    "ip_hash" TEXT NOT NULL,
    "device_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PollVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CharacterVote" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "character_id" INTEGER NOT NULL,
    "period" TEXT NOT NULL,
    "ip_hash" TEXT NOT NULL,
    "device_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CharacterVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CharacterVoteSnapshot" (
    "id" SERIAL NOT NULL,
    "period" TEXT NOT NULL,
    "gender" "CharacterGender" NOT NULL,
    "character_id" INTEGER NOT NULL,
    "votes" INTEGER NOT NULL,
    "rank" INTEGER NOT NULL,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CharacterVoteSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnimeRankingSnapshot" (
    "id" SERIAL NOT NULL,
    "period" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "subject_id" INTEGER NOT NULL,
    "rank" INTEGER NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "voters" INTEGER,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnimeRankingSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GridAggregateSnapshot" (
    "id" SERIAL NOT NULL,
    "template_key" TEXT NOT NULL,
    "custom_title" TEXT,
    "ref_type" TEXT NOT NULL,
    "ref_id" INTEGER NOT NULL,
    "count" INTEGER NOT NULL,
    "rank" INTEGER NOT NULL,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GridAggregateSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubjectComment" (
    "id" TEXT NOT NULL,
    "subject_id" INTEGER NOT NULL,
    "user_id" TEXT NOT NULL,
    "parent_id" TEXT,
    "body" TEXT NOT NULL,
    "spoiler" BOOLEAN NOT NULL DEFAULT false,
    "lang" "Locale" NOT NULL,
    "likes" INTEGER NOT NULL DEFAULT 0,
    "reply_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "SubjectComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EpisodeComment" (
    "id" TEXT NOT NULL,
    "episode_id" INTEGER NOT NULL,
    "user_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "spoiler" BOOLEAN NOT NULL DEFAULT true,
    "lang" "Locale" NOT NULL,
    "likes" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EpisodeComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommentLike" (
    "comment_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommentLike_pkey" PRIMARY KEY ("comment_id","user_id")
);

-- CreateTable
CREATE TABLE "Friendship" (
    "user_id" TEXT NOT NULL,
    "friend_id" TEXT NOT NULL,
    "status" "FriendshipStatus" NOT NULL DEFAULT 'pending',
    "remark" TEXT,
    "blocked_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Friendship_pkey" PRIMARY KEY ("user_id","friend_id")
);

-- CreateTable
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "is_group" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationMember" (
    "conversation_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_read_at" TIMESTAMP(3),
    "muted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ConversationMember_pkey" PRIMARY KEY ("conversation_id","user_id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMP(3),
    "recalled_at" TIMESTAMP(3),

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "payload" JSONB NOT NULL,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionPreference" (
    "user_id" TEXT NOT NULL,
    "preferences" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "SubscriptionPreference_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "Report" (
    "id" TEXT NOT NULL,
    "filer_id" TEXT NOT NULL,
    "target_type" "ReportTargetType" NOT NULL,
    "target_id" TEXT NOT NULL,
    "target_user_id" TEXT,
    "reason" TEXT NOT NULL,
    "details" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'open',
    "resolved_by" TEXT,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "meta" JSONB,
    "ip" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportJob" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" "ImportJobStatus" NOT NULL DEFAULT 'pending',
    "total" INTEGER NOT NULL DEFAULT 0,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "error_log" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportJobItem" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "subject_id" INTEGER NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportJobItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserStatsSnapshot" (
    "user_id" TEXT NOT NULL,
    "total_watched" INTEGER NOT NULL,
    "total_ep" INTEGER NOT NULL,
    "total_min" INTEGER NOT NULL,
    "avg_score" DOUBLE PRECISION NOT NULL,
    "median_score" DOUBLE PRECISION NOT NULL,
    "std_score" DOUBLE PRECISION NOT NULL,
    "by_tag" JSONB NOT NULL,
    "by_studio" JSONB NOT NULL,
    "by_year" JSONB NOT NULL,
    "yearly_heat" JSONB NOT NULL,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserStatsSnapshot_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_nickname_key" ON "User"("nickname");

-- CreateIndex
CREATE UNIQUE INDEX "User_bangumi_uid_key" ON "User"("bangumi_uid");

-- CreateIndex
CREATE INDEX "User_deleted_at_idx" ON "User"("deleted_at");

-- CreateIndex
CREATE INDEX "User_nickname_idx" ON "User"("nickname");

-- CreateIndex
CREATE INDEX "AuthAccount_user_id_idx" ON "AuthAccount"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "AuthAccount_provider_provider_uid_key" ON "AuthAccount"("provider", "provider_uid");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_token_hash_key" ON "RefreshToken"("token_hash");

-- CreateIndex
CREATE INDEX "RefreshToken_user_id_idx" ON "RefreshToken"("user_id");

-- CreateIndex
CREATE INDEX "RefreshToken_family_id_idx" ON "RefreshToken"("family_id");

-- CreateIndex
CREATE INDEX "RefreshToken_expires_at_idx" ON "RefreshToken"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "BangumiAccount_bangumi_uid_key" ON "BangumiAccount"("bangumi_uid");

-- CreateIndex
CREATE INDEX "AnimeSubject_air_date_idx" ON "AnimeSubject"("air_date");

-- CreateIndex
CREATE INDEX "AnimeSubject_air_weekday_idx" ON "AnimeSubject"("air_weekday");

-- CreateIndex
CREATE INDEX "AnimeSubject_site_score_idx" ON "AnimeSubject"("site_score" DESC);

-- CreateIndex
CREATE INDEX "AnimeSubject_bangumi_score_idx" ON "AnimeSubject"("bangumi_score" DESC);

-- CreateIndex
CREATE INDEX "SubjectAlias_subject_id_idx" ON "SubjectAlias"("subject_id");

-- CreateIndex
CREATE INDEX "SubjectTag_tag_key_idx" ON "SubjectTag"("tag_key");

-- CreateIndex
CREATE UNIQUE INDEX "SubjectTag_subject_id_tag_key_key" ON "SubjectTag"("subject_id", "tag_key");

-- CreateIndex
CREATE INDEX "SubjectStudio_studio_idx" ON "SubjectStudio"("studio");

-- CreateIndex
CREATE INDEX "SubjectStudio_subject_id_idx" ON "SubjectStudio"("subject_id");

-- CreateIndex
CREATE INDEX "SubjectStaff_subject_id_idx" ON "SubjectStaff"("subject_id");

-- CreateIndex
CREATE INDEX "SubjectStaff_name_idx" ON "SubjectStaff"("name");

-- CreateIndex
CREATE UNIQUE INDEX "AnimeSeason_year_season_key" ON "AnimeSeason"("year", "season");

-- CreateIndex
CREATE INDEX "AnimeBroadcast_season_id_idx" ON "AnimeBroadcast"("season_id");

-- CreateIndex
CREATE UNIQUE INDEX "AnimeBroadcast_subject_id_season_id_key" ON "AnimeBroadcast"("subject_id", "season_id");

-- CreateIndex
CREATE INDEX "AnimeEpisode_air_at_idx" ON "AnimeEpisode"("air_at");

-- CreateIndex
CREATE UNIQUE INDEX "AnimeEpisode_subject_id_number_key" ON "AnimeEpisode"("subject_id", "number");

-- CreateIndex
CREATE INDEX "Character_gender_idx" ON "Character"("gender");

-- CreateIndex
CREATE INDEX "SubjectCharacter_character_id_idx" ON "SubjectCharacter"("character_id");

-- CreateIndex
CREATE INDEX "UserAnimeRecord_user_id_status_idx" ON "UserAnimeRecord"("user_id", "status");

-- CreateIndex
CREATE INDEX "UserAnimeRecord_subject_id_idx" ON "UserAnimeRecord"("subject_id");

-- CreateIndex
CREATE INDEX "UserAnimeRecord_visibility_idx" ON "UserAnimeRecord"("visibility");

-- CreateIndex
CREATE UNIQUE INDEX "UserAnimeRecord_user_id_subject_id_key" ON "UserAnimeRecord"("user_id", "subject_id");

-- CreateIndex
CREATE INDEX "UserAnimeReview_subject_id_created_at_idx" ON "UserAnimeReview"("subject_id", "created_at");

-- CreateIndex
CREATE INDEX "UserAnimeReview_deleted_at_idx" ON "UserAnimeReview"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "UserAnimeReview_user_id_subject_id_key" ON "UserAnimeReview"("user_id", "subject_id");

-- CreateIndex
CREATE INDEX "ShowcaseGrid_user_id_idx" ON "ShowcaseGrid"("user_id");

-- CreateIndex
CREATE INDEX "ShowcaseGrid_template_key_visibility_contribute_to_public_idx" ON "ShowcaseGrid"("template_key", "visibility", "contribute_to_public");

-- CreateIndex
CREATE UNIQUE INDEX "ShowcaseGrid_user_id_position_key" ON "ShowcaseGrid"("user_id", "position");

-- CreateIndex
CREATE INDEX "ShowcaseGridItem_grid_id_idx" ON "ShowcaseGridItem"("grid_id");

-- CreateIndex
CREATE INDEX "ShowcaseGridItem_ref_type_ref_id_idx" ON "ShowcaseGridItem"("ref_type", "ref_id");

-- CreateIndex
CREATE INDEX "Poll_status_ends_at_idx" ON "Poll"("status", "ends_at");

-- CreateIndex
CREATE INDEX "Poll_creator_id_idx" ON "Poll"("creator_id");

-- CreateIndex
CREATE INDEX "Poll_is_official_idx" ON "Poll"("is_official");

-- CreateIndex
CREATE INDEX "Poll_deleted_at_idx" ON "Poll"("deleted_at");

-- CreateIndex
CREATE INDEX "PollOption_poll_id_idx" ON "PollOption"("poll_id");

-- CreateIndex
CREATE INDEX "PollVote_poll_id_idx" ON "PollVote"("poll_id");

-- CreateIndex
CREATE INDEX "PollVote_ip_hash_idx" ON "PollVote"("ip_hash");

-- CreateIndex
CREATE INDEX "PollVote_device_hash_idx" ON "PollVote"("device_hash");

-- CreateIndex
CREATE UNIQUE INDEX "PollVote_poll_id_user_id_key" ON "PollVote"("poll_id", "user_id");

-- CreateIndex
CREATE INDEX "CharacterVote_character_id_period_idx" ON "CharacterVote"("character_id", "period");

-- CreateIndex
CREATE UNIQUE INDEX "CharacterVote_user_id_period_key" ON "CharacterVote"("user_id", "period");

-- CreateIndex
CREATE INDEX "CharacterVoteSnapshot_period_gender_rank_idx" ON "CharacterVoteSnapshot"("period", "gender", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "CharacterVoteSnapshot_period_gender_character_id_key" ON "CharacterVoteSnapshot"("period", "gender", "character_id");

-- CreateIndex
CREATE INDEX "AnimeRankingSnapshot_period_metric_rank_idx" ON "AnimeRankingSnapshot"("period", "metric", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "AnimeRankingSnapshot_period_metric_subject_id_key" ON "AnimeRankingSnapshot"("period", "metric", "subject_id");

-- CreateIndex
CREATE INDEX "GridAggregateSnapshot_template_key_rank_idx" ON "GridAggregateSnapshot"("template_key", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "GridAggregateSnapshot_template_key_custom_title_ref_type_re_key" ON "GridAggregateSnapshot"("template_key", "custom_title", "ref_type", "ref_id");

-- CreateIndex
CREATE INDEX "SubjectComment_subject_id_created_at_idx" ON "SubjectComment"("subject_id", "created_at");

-- CreateIndex
CREATE INDEX "SubjectComment_parent_id_idx" ON "SubjectComment"("parent_id");

-- CreateIndex
CREATE INDEX "SubjectComment_deleted_at_idx" ON "SubjectComment"("deleted_at");

-- CreateIndex
CREATE INDEX "EpisodeComment_episode_id_created_at_idx" ON "EpisodeComment"("episode_id", "created_at");

-- CreateIndex
CREATE INDEX "Friendship_friend_id_idx" ON "Friendship"("friend_id");

-- CreateIndex
CREATE INDEX "Friendship_status_idx" ON "Friendship"("status");

-- CreateIndex
CREATE INDEX "ConversationMember_user_id_idx" ON "ConversationMember"("user_id");

-- CreateIndex
CREATE INDEX "Message_conversation_id_created_at_idx" ON "Message"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "Notification_user_id_read_at_idx" ON "Notification"("user_id", "read_at");

-- CreateIndex
CREATE INDEX "Notification_user_id_created_at_idx" ON "Notification"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "Report_status_idx" ON "Report"("status");

-- CreateIndex
CREATE INDEX "Report_target_type_target_id_idx" ON "Report"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "AuditLog_actor_id_idx" ON "AuditLog"("actor_id");

-- CreateIndex
CREATE INDEX "AuditLog_action_idx" ON "AuditLog"("action");

-- CreateIndex
CREATE INDEX "ImportJob_user_id_idx" ON "ImportJob"("user_id");

-- CreateIndex
CREATE INDEX "ImportJob_status_idx" ON "ImportJob"("status");

-- CreateIndex
CREATE INDEX "ImportJobItem_job_id_idx" ON "ImportJobItem"("job_id");

-- AddForeignKey
ALTER TABLE "AuthAccount" ADD CONSTRAINT "AuthAccount_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BangumiAccount" ADD CONSTRAINT "BangumiAccount_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectAlias" ADD CONSTRAINT "SubjectAlias_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "AnimeSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectTag" ADD CONSTRAINT "SubjectTag_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "AnimeSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectStudio" ADD CONSTRAINT "SubjectStudio_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "AnimeSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectStaff" ADD CONSTRAINT "SubjectStaff_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "AnimeSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnimeBroadcast" ADD CONSTRAINT "AnimeBroadcast_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "AnimeSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnimeBroadcast" ADD CONSTRAINT "AnimeBroadcast_season_id_fkey" FOREIGN KEY ("season_id") REFERENCES "AnimeSeason"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnimeEpisode" ADD CONSTRAINT "AnimeEpisode_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "AnimeSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectCharacter" ADD CONSTRAINT "SubjectCharacter_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "AnimeSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectCharacter" ADD CONSTRAINT "SubjectCharacter_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAnimeRecord" ADD CONSTRAINT "UserAnimeRecord_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAnimeRecord" ADD CONSTRAINT "UserAnimeRecord_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "AnimeSubject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAnimeReview" ADD CONSTRAINT "UserAnimeReview_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAnimeReview" ADD CONSTRAINT "UserAnimeReview_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "AnimeSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShowcaseGrid" ADD CONSTRAINT "ShowcaseGrid_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShowcaseGridItem" ADD CONSTRAINT "ShowcaseGridItem_grid_id_fkey" FOREIGN KEY ("grid_id") REFERENCES "ShowcaseGrid"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Poll" ADD CONSTRAINT "Poll_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PollOption" ADD CONSTRAINT "PollOption_poll_id_fkey" FOREIGN KEY ("poll_id") REFERENCES "Poll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PollVote" ADD CONSTRAINT "PollVote_poll_id_fkey" FOREIGN KEY ("poll_id") REFERENCES "Poll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PollVote" ADD CONSTRAINT "PollVote_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CharacterVote" ADD CONSTRAINT "CharacterVote_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CharacterVote" ADD CONSTRAINT "CharacterVote_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectComment" ADD CONSTRAINT "SubjectComment_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "AnimeSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectComment" ADD CONSTRAINT "SubjectComment_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectComment" ADD CONSTRAINT "SubjectComment_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "SubjectComment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EpisodeComment" ADD CONSTRAINT "EpisodeComment_episode_id_fkey" FOREIGN KEY ("episode_id") REFERENCES "AnimeEpisode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommentLike" ADD CONSTRAINT "CommentLike_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "SubjectComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommentLike" ADD CONSTRAINT "CommentLike_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_friend_id_fkey" FOREIGN KEY ("friend_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationMember" ADD CONSTRAINT "ConversationMember_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationMember" ADD CONSTRAINT "ConversationMember_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionPreference" ADD CONSTRAINT "SubscriptionPreference_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_filer_id_fkey" FOREIGN KEY ("filer_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportJobItem" ADD CONSTRAINT "ImportJobItem_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserStatsSnapshot" ADD CONSTRAINT "UserStatsSnapshot_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
