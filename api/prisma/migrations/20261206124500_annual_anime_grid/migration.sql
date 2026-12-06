CREATE TABLE "AnnualAnimeGridSubject" (
    "id" INTEGER NOT NULL,
    "title_zh" TEXT NOT NULL,
    "title_original" TEXT NOT NULL,
    "cover_url" TEXT,
    "premiere_date" DATE NOT NULL,
    "format" TEXT NOT NULL,

    CONSTRAINT "AnnualAnimeGridSubject_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AnnualAnimeGridSubject_2026_date" CHECK (
        "premiere_date" >= DATE '2026-01-01' AND "premiere_date" < DATE '2027-01-01'
    )
);

CREATE TABLE "AnnualAnimeGrid" (
    "id" UUID NOT NULL,
    "is_share" BOOLEAN NOT NULL DEFAULT false,
    "nickname" VARCHAR(20) NOT NULL,
    "slots" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnnualAnimeGrid_pkey" PRIMARY KEY ("id")
);
