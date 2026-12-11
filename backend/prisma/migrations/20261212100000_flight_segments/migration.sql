-- Journeys with stops keep their legs (TransportSegment[] of @atlas/domain)
-- as JSON. Null means a direct journey, so existing plans are unchanged: the
-- plan's own times and places still describe the whole journey.

-- AlterTable
ALTER TABLE "ItineraryItem" ADD COLUMN     "segments" JSONB;
