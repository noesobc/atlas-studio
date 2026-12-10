-- A stay's price is per night (the default, as before) or for the whole stay,
-- and per room, with the number of rooms. Existing stays keep their totals:
-- per night, one room.

-- AlterTable
ALTER TABLE "Stay" ADD COLUMN     "priceMode" VARCHAR(8) NOT NULL DEFAULT 'night',
ADD COLUMN     "rooms" INTEGER NOT NULL DEFAULT 1;

-- Added by hand (Prisma cannot express it): a known price mode and 1 to 999 rooms.
ALTER TABLE "Stay" ADD CONSTRAINT "Stay_priceMode_check" CHECK ("priceMode" IN ('night', 'total'));
ALTER TABLE "Stay" ADD CONSTRAINT "Stay_rooms_check" CHECK ("rooms" BETWEEN 1 AND 999);
