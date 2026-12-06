ALTER TABLE "AnnualAnimeGridSubject"
    ALTER COLUMN "premiere_date" DROP NOT NULL,
    ADD COLUMN "premiere_month" INTEGER,
    ADD COLUMN "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "popularity" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "listed" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "AnnualAnimeGridSubject"
    ADD CONSTRAINT "AnnualAnimeGridSubject_premiere_month" CHECK ("premiere_month" BETWEEN 1 AND 12);
