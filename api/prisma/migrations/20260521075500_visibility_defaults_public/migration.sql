ALTER TABLE "User" ALTER COLUMN "default_visibility" SET DEFAULT 'public';
ALTER TABLE "UserAnimeRecord" ALTER COLUMN "visibility" SET DEFAULT 'public';

UPDATE "User"
SET "default_visibility" = 'public'
WHERE "default_visibility" = 'friends';

UPDATE "UserAnimeRecord"
SET "visibility" = 'public'
WHERE "visibility" = 'friends';
