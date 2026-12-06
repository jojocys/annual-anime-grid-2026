-- AlterTable
ALTER TABLE "AnimeSubject" ADD COLUMN     "bangumi_rank" INTEGER,
ADD COLUMN     "characters_synced_at" TIMESTAMP(3),
ADD COLUMN     "synced_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Character" ADD COLUMN     "bangumi_collects" INTEGER,
ADD COLUMN     "synced_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "AnimeSubject_bangumi_rank_idx" ON "AnimeSubject"("bangumi_rank");

-- CreateIndex
CREATE INDEX "Character_bangumi_collects_idx" ON "Character"("bangumi_collects" DESC);
