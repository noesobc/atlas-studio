-- General expenses (plans without a date, such as travel insurance or a city
-- tax) can carry their own budget category. Null means the plan's type, so
-- existing plans keep the category they had.

-- AlterTable
ALTER TABLE "ItineraryItem" ADD COLUMN     "category" VARCHAR(12);

-- Added by hand (Prisma cannot express it): a known budget category, or none.
ALTER TABLE "ItineraryItem" ADD CONSTRAINT "ItineraryItem_category_check" CHECK ("category" IS NULL OR "category" IN ('stay', 'transport', 'activity', 'food', 'other'));
