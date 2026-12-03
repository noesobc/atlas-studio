-- Plans and stays priced in another currency than the trip's keep their main
-- price converted to the trip's currency, plus the price as entered and the
-- exchange rate used (units of the trip's currency per unit of the original).

-- AlterTable
ALTER TABLE "Stay" ADD COLUMN     "nightlyRateExchangeRate" DECIMAL(20,10),
ADD COLUMN     "nightlyRateOriginalAmount" DECIMAL(14,2),
ADD COLUMN     "nightlyRateOriginalCurrency" VARCHAR(3);

-- AlterTable
ALTER TABLE "ItineraryItem" ADD COLUMN     "costExchangeRate" DECIMAL(20,10),
ADD COLUMN     "costOriginalAmount" DECIMAL(14,2),
ADD COLUMN     "costOriginalCurrency" VARCHAR(3);

-- Added by hand (Prisma cannot express it): the original price is all three
-- columns or none, with a positive rate and a currency other than the main one.
ALTER TABLE "Stay" ADD CONSTRAINT "Stay_original_price_check" CHECK (
    ("nightlyRateOriginalAmount" IS NULL AND "nightlyRateOriginalCurrency" IS NULL AND "nightlyRateExchangeRate" IS NULL)
    OR ("nightlyRateOriginalAmount" IS NOT NULL AND "nightlyRateOriginalCurrency" IS NOT NULL AND "nightlyRateExchangeRate" > 0
        AND "nightlyRateOriginalCurrency" <> "nightlyRateCurrency")
);
ALTER TABLE "ItineraryItem" ADD CONSTRAINT "ItineraryItem_original_price_check" CHECK (
    ("costOriginalAmount" IS NULL AND "costOriginalCurrency" IS NULL AND "costExchangeRate" IS NULL)
    OR ("costOriginalAmount" IS NOT NULL AND "costOriginalCurrency" IS NOT NULL AND "costExchangeRate" > 0
        AND "costOriginalCurrency" <> "costCurrency")
);
