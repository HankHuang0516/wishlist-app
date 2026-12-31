-- 商品瀏覽次數 (board 1447): one row per product per Taipei day, three columns only
-- (product key, day, count); nothing identifies who viewed. Additive only: rolling back is
-- dropping this table, and product pages open the same with or without it.
CREATE TABLE "ProductViewDaily" (
    "productKey" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ProductViewDaily_pkey" PRIMARY KEY ("productKey", "day")
);

CREATE INDEX "ProductViewDaily_day_idx" ON "ProductViewDaily"("day");
