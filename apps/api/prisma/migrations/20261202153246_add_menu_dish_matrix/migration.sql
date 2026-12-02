-- CreateTable
CREATE TABLE "MenuDish" (
    "id" TEXT NOT NULL,
    "dishName" TEXT NOT NULL,
    "categoryFr" TEXT NOT NULL,
    "linkedScanIds" TEXT[],
    "aggregatedAllergens" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MenuDish_pkey" PRIMARY KEY ("id")
);
