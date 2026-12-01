-- Exchange rates move from fixed columns on Preferences (one per built-in
-- currency) to one row per user and currency, so users can add any ISO 4217
-- currency. Existing rates are copied before the columns are dropped.

-- CreateTable
CREATE TABLE "ExchangeRate" (
    "userId" VARCHAR(64) NOT NULL,
    "code" CHAR(3) NOT NULL,
    "rate" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "ExchangeRate_pkey" PRIMARY KEY ("userId","code")
);

-- AddForeignKey
ALTER TABLE "ExchangeRate" ADD CONSTRAINT "ExchangeRate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Added by hand (Prisma cannot express it): an upper-case ISO 4217 code and a positive rate.
ALTER TABLE "ExchangeRate" ADD CONSTRAINT "ExchangeRate_code_check" CHECK ("code" ~ '^[A-Z]{3}$');
ALTER TABLE "ExchangeRate" ADD CONSTRAINT "ExchangeRate_rate_check" CHECK ("rate" > 0);

-- Copy the current values: one row per rate that was set. Users whose rates were
-- all null ("use the defaults") get no rows, which means the same.
INSERT INTO "ExchangeRate" ("userId", "code", "rate")
SELECT p."userId", v."code", v."rate"
FROM "Preferences" p
CROSS JOIN LATERAL (
    VALUES ('EUR', p."rateEUR"), ('USD', p."rateUSD"), ('GBP', p."rateGBP"), ('JPY', p."rateJPY"),
           ('CHF', p."rateCHF"), ('DKK', p."rateDKK"), ('MXN', p."rateMXN"), ('MDL', p."rateMDL")
) AS v("code", "rate")
WHERE v."rate" IS NOT NULL;

-- AlterTable
ALTER TABLE "Preferences" DROP COLUMN "rateCHF",
DROP COLUMN "rateDKK",
DROP COLUMN "rateEUR",
DROP COLUMN "rateGBP",
DROP COLUMN "rateJPY",
DROP COLUMN "rateMDL",
DROP COLUMN "rateMXN",
DROP COLUMN "rateUSD";
