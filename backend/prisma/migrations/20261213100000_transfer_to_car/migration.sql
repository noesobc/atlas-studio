-- The "transfer" transport mode was retired: a taxi or a private driver is a car.
UPDATE "ItineraryItem" SET "transportMode" = 'car' WHERE "transportMode" = 'transfer';
