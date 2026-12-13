-- AlterTable
ALTER TABLE "AlternativeGroup" ADD COLUMN     "rentalId" VARCHAR(64);

-- AlterTable
ALTER TABLE "Reservation" ADD COLUMN     "rentalId" VARCHAR(64);

-- CreateTable
CREATE TABLE "Rental" (
    "id" VARCHAR(64) NOT NULL,
    "scenarioId" VARCHAR(64) NOT NULL,
    "position" INTEGER NOT NULL,
    "destinationId" VARCHAR(64),
    "name" VARCHAR(200) NOT NULL,
    "provider" VARCHAR(200),
    "pickupName" VARCHAR(200),
    "pickupLat" DOUBLE PRECISION,
    "pickupLng" DOUBLE PRECISION,
    "pickupDate" DATE NOT NULL,
    "pickupTime" CHAR(5),
    "pickupZone" VARCHAR(64),
    "dropoffName" VARCHAR(200),
    "dropoffLat" DOUBLE PRECISION,
    "dropoffLng" DOUBLE PRECISION,
    "dropoffDate" DATE NOT NULL,
    "dropoffTime" CHAR(5),
    "dropoffZone" VARCHAR(64),
    "priceMode" VARCHAR(8) NOT NULL DEFAULT 'day',
    "priceAmount" DECIMAL(14,2) NOT NULL,
    "priceCurrency" VARCHAR(3) NOT NULL,
    "priceOriginalAmount" DECIMAL(14,2),
    "priceOriginalCurrency" VARCHAR(3),
    "priceExchangeRate" DECIMAL(20,10),
    "notes" VARCHAR(2000),

    CONSTRAINT "Rental_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Rental_scenarioId_idx" ON "Rental"("scenarioId");

-- CreateIndex
CREATE INDEX "Rental_destinationId_idx" ON "Rental"("destinationId");

-- CreateIndex
CREATE INDEX "AlternativeGroup_rentalId_idx" ON "AlternativeGroup"("rentalId");

-- CreateIndex
CREATE INDEX "Reservation_rentalId_idx" ON "Reservation"("rentalId");

-- AddForeignKey
ALTER TABLE "Rental" ADD CONSTRAINT "Rental_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "Scenario"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Rental" ADD CONSTRAINT "Rental_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "Destination"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AlternativeGroup" ADD CONSTRAINT "AlternativeGroup_rentalId_fkey" FOREIGN KEY ("rentalId") REFERENCES "Rental"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_rentalId_fkey" FOREIGN KEY ("rentalId") REFERENCES "Rental"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Added by hand (Prisma cannot express it): a known price mode, the original
-- price as all three columns or none (in another currency, with a positive
-- rate), each place whole or empty, and the drop-off not before the pick-up.
ALTER TABLE "Rental" ADD CONSTRAINT "Rental_priceMode_check" CHECK ("priceMode" IN ('day', 'total'));
ALTER TABLE "Rental" ADD CONSTRAINT "Rental_original_price_check" CHECK (
    ("priceOriginalAmount" IS NULL AND "priceOriginalCurrency" IS NULL AND "priceExchangeRate" IS NULL)
    OR ("priceOriginalAmount" IS NOT NULL AND "priceOriginalCurrency" IS NOT NULL AND "priceExchangeRate" > 0
        AND "priceOriginalCurrency" <> "priceCurrency")
);
ALTER TABLE "Rental" ADD CONSTRAINT "Rental_pickup_check" CHECK (("pickupName" IS NULL) = ("pickupLat" IS NULL) AND ("pickupLat" IS NULL) = ("pickupLng" IS NULL));
ALTER TABLE "Rental" ADD CONSTRAINT "Rental_dropoff_check" CHECK (("dropoffName" IS NULL) = ("dropoffLat" IS NULL) AND ("dropoffLat" IS NULL) = ("dropoffLng" IS NULL));
ALTER TABLE "Rental" ADD CONSTRAINT "Rental_dates_check" CHECK ("dropoffDate" >= "pickupDate");

-- Added by hand: a comparison or a booking targets exactly one plan, stay or
-- rental (replaces the two-target checks of *_init), and a comparison's kind
-- matches its target.
ALTER TABLE "AlternativeGroup" DROP CONSTRAINT "AlternativeGroup_target_check";
ALTER TABLE "AlternativeGroup" ADD CONSTRAINT "AlternativeGroup_target_check" CHECK (
    num_nonnulls("itineraryItemId", "stayId", "rentalId") = 1
);
ALTER TABLE "AlternativeGroup" ADD CONSTRAINT "AlternativeGroup_kind_check" CHECK (
    ("kind" IN ('transport', 'activity') AND "itineraryItemId" IS NOT NULL)
    OR ("kind" = 'stay' AND "stayId" IS NOT NULL)
    OR ("kind" = 'rental' AND "rentalId" IS NOT NULL)
);

ALTER TABLE "Reservation" DROP CONSTRAINT "Reservation_target_check";
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_target_check" CHECK (
    num_nonnulls("itineraryItemId", "stayId", "rentalId") = 1
);
