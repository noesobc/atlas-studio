-- A journey placed by hand in a leg of Route & logistics (dragged there, or its
-- destination changed in its form) stays in that leg whatever its date.
ALTER TABLE "ItineraryItem" ADD COLUMN "pinnedLeg" BOOLEAN NOT NULL DEFAULT false;
