-- A stay priced "for the whole stay" is no longer multiplied by its rooms: the
-- price is the total. Stays saved that way with several rooms keep their total:
-- the price (and the price as entered) becomes price × rooms, and rooms 1.
UPDATE "Stay"
SET "nightlyRateAmount" = "nightlyRateAmount" * "rooms",
    "nightlyRateOriginalAmount" = "nightlyRateOriginalAmount" * "rooms",
    "rooms" = 1
WHERE "priceMode" = 'total' AND "rooms" > 1;
