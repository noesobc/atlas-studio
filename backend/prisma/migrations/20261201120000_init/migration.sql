-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "User" (
    "id" VARCHAR(64) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "avatar" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "deactivatedAt" TIMESTAMP(3),
    "passwordChangedAt" TIMESTAMP(3),
    "passwordAlgorithm" VARCHAR(20) NOT NULL,
    "passwordIterations" INTEGER NOT NULL,
    "passwordSalt" VARCHAR(64) NOT NULL,
    "passwordHash" VARCHAR(128) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Preferences" (
    "userId" VARCHAR(64) NOT NULL,
    "currentTripId" VARCHAR(64),
    "sidebarCollapsed" BOOLEAN NOT NULL DEFAULT false,
    "rateEUR" DECIMAL(18,6),
    "rateUSD" DECIMAL(18,6),
    "rateGBP" DECIMAL(18,6),
    "rateJPY" DECIMAL(18,6),
    "rateCHF" DECIMAL(18,6),
    "rateDKK" DECIMAL(18,6),
    "rateMXN" DECIMAL(18,6),
    "rateMDL" DECIMAL(18,6),

    CONSTRAINT "Preferences_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Trip" (
    "id" VARCHAR(64) NOT NULL,
    "ownerId" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "country" VARCHAR(100) NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "travelers" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "budgetTarget" DECIMAL(14,2) NOT NULL,
    "budgetLimitStay" DECIMAL(14,2),
    "budgetLimitTransport" DECIMAL(14,2),
    "budgetLimitActivity" DECIMAL(14,2),
    "budgetLimitFood" DECIMAL(14,2),
    "budgetLimitOther" DECIMAL(14,2),
    "status" VARCHAR(12) NOT NULL,
    "coverImage" TEXT,
    "activeScenarioId" VARCHAR(64) NOT NULL,
    "primaryScenarioId" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scenario" (
    "id" VARCHAR(64) NOT NULL,
    "tripId" VARCHAR(64) NOT NULL,
    "position" INTEGER NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "sourceScenarioId" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Scenario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Destination" (
    "id" VARCHAR(64) NOT NULL,
    "scenarioId" VARCHAR(64) NOT NULL,
    "position" INTEGER NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "country" VARCHAR(100),
    "notes" VARCHAR(2000),
    "dayTrip" BOOLEAN NOT NULL DEFAULT false,
    "timeZone" VARCHAR(64),

    CONSTRAINT "Destination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Stay" (
    "id" VARCHAR(64) NOT NULL,
    "scenarioId" VARCHAR(64) NOT NULL,
    "position" INTEGER NOT NULL,
    "destinationId" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "checkIn" DATE NOT NULL,
    "checkOut" DATE NOT NULL,
    "checkInTime" CHAR(5),
    "checkOutTime" CHAR(5),
    "nightlyRateAmount" DECIMAL(14,2) NOT NULL,
    "nightlyRateCurrency" VARCHAR(3) NOT NULL,
    "address" VARCHAR(500),
    "locationLat" DOUBLE PRECISION,
    "locationLng" DOUBLE PRECISION,
    "notes" VARCHAR(2000),

    CONSTRAINT "Stay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItineraryItem" (
    "id" VARCHAR(64) NOT NULL,
    "scenarioId" VARCHAR(64) NOT NULL,
    "position" INTEGER NOT NULL,
    "type" VARCHAR(12) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "date" DATE,
    "startTime" CHAR(5),
    "endTime" CHAR(5),
    "endDate" DATE,
    "startZone" VARCHAR(64),
    "endZone" VARCHAR(64),
    "originName" VARCHAR(200),
    "originLat" DOUBLE PRECISION,
    "originLng" DOUBLE PRECISION,
    "destinationId" VARCHAR(64),
    "locationName" VARCHAR(200),
    "locationLat" DOUBLE PRECISION,
    "locationLng" DOUBLE PRECISION,
    "costAmount" DECIMAL(14,2) NOT NULL,
    "costCurrency" VARCHAR(3) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "transportMode" VARCHAR(12),
    "subtitle" VARCHAR(200),
    "notes" VARCHAR(2000),

    CONSTRAINT "ItineraryItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlternativeGroup" (
    "id" VARCHAR(64) NOT NULL,
    "scenarioId" VARCHAR(64) NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "itineraryItemId" VARCHAR(64),
    "stayId" VARCHAR(64),
    "selectedAlternativeId" VARCHAR(64),
    "decided" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "AlternativeGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Alternative" (
    "id" VARCHAR(64) NOT NULL,
    "groupId" VARCHAR(64) NOT NULL,
    "position" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "provider" VARCHAR(200) NOT NULL,
    "details" VARCHAR(2000) NOT NULL,
    "priceAmount" DECIMAL(14,2) NOT NULL,
    "priceCurrency" VARCHAR(3) NOT NULL,
    "startTime" CHAR(5),
    "endTime" CHAR(5),
    "duration" VARCHAR(50),
    "rating" DOUBLE PRECISION,
    "url" VARCHAR(2048),
    "locationLat" DOUBLE PRECISION,
    "locationLng" DOUBLE PRECISION,

    CONSTRAINT "Alternative_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" VARCHAR(64) NOT NULL,
    "tripId" VARCHAR(64) NOT NULL,
    "scenarioId" VARCHAR(64) NOT NULL,
    "itineraryItemId" VARCHAR(64),
    "stayId" VARCHAR(64),
    "alternativeId" VARCHAR(64),
    "provider" VARCHAR(200) NOT NULL,
    "confirmationCode" VARCHAR(100),
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" VARCHAR(64) NOT NULL,
    "tripId" VARCHAR(64) NOT NULL,
    "reservationId" VARCHAR(64) NOT NULL,
    "concept" VARCHAR(200) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "dueDate" DATE,
    "dueLabel" VARCHAR(100),
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Task" (
    "id" VARCHAR(64) NOT NULL,
    "tripId" VARCHAR(64) NOT NULL,
    "position" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "due" DATE,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Trip_ownerId_idx" ON "Trip"("ownerId");

-- CreateIndex
CREATE INDEX "Scenario_tripId_idx" ON "Scenario"("tripId");

-- CreateIndex
CREATE INDEX "Destination_scenarioId_idx" ON "Destination"("scenarioId");

-- CreateIndex
CREATE INDEX "Stay_scenarioId_idx" ON "Stay"("scenarioId");

-- CreateIndex
CREATE INDEX "Stay_destinationId_idx" ON "Stay"("destinationId");

-- CreateIndex
CREATE INDEX "ItineraryItem_scenarioId_idx" ON "ItineraryItem"("scenarioId");

-- CreateIndex
CREATE INDEX "ItineraryItem_destinationId_idx" ON "ItineraryItem"("destinationId");

-- CreateIndex
CREATE INDEX "AlternativeGroup_scenarioId_idx" ON "AlternativeGroup"("scenarioId");

-- CreateIndex
CREATE INDEX "AlternativeGroup_itineraryItemId_idx" ON "AlternativeGroup"("itineraryItemId");

-- CreateIndex
CREATE INDEX "AlternativeGroup_stayId_idx" ON "AlternativeGroup"("stayId");

-- CreateIndex
CREATE INDEX "Alternative_groupId_idx" ON "Alternative"("groupId");

-- CreateIndex
CREATE INDEX "Reservation_tripId_idx" ON "Reservation"("tripId");

-- CreateIndex
CREATE INDEX "Reservation_scenarioId_idx" ON "Reservation"("scenarioId");

-- CreateIndex
CREATE INDEX "Reservation_itineraryItemId_idx" ON "Reservation"("itineraryItemId");

-- CreateIndex
CREATE INDEX "Reservation_stayId_idx" ON "Reservation"("stayId");

-- CreateIndex
CREATE INDEX "Reservation_alternativeId_idx" ON "Reservation"("alternativeId");

-- CreateIndex
CREATE INDEX "Payment_tripId_idx" ON "Payment"("tripId");

-- CreateIndex
CREATE INDEX "Payment_reservationId_idx" ON "Payment"("reservationId");

-- CreateIndex
CREATE INDEX "Task_tripId_idx" ON "Task"("tripId");

-- AddForeignKey
ALTER TABLE "Preferences" ADD CONSTRAINT "Preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Scenario" ADD CONSTRAINT "Scenario_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Destination" ADD CONSTRAINT "Destination_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "Scenario"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Stay" ADD CONSTRAINT "Stay_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "Scenario"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Stay" ADD CONSTRAINT "Stay_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "Destination"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ItineraryItem" ADD CONSTRAINT "ItineraryItem_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "Scenario"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ItineraryItem" ADD CONSTRAINT "ItineraryItem_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "Destination"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AlternativeGroup" ADD CONSTRAINT "AlternativeGroup_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "Scenario"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AlternativeGroup" ADD CONSTRAINT "AlternativeGroup_itineraryItemId_fkey" FOREIGN KEY ("itineraryItemId") REFERENCES "ItineraryItem"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AlternativeGroup" ADD CONSTRAINT "AlternativeGroup_stayId_fkey" FOREIGN KEY ("stayId") REFERENCES "Stay"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AlternativeGroup" ADD CONSTRAINT "AlternativeGroup_selectedAlternativeId_fkey" FOREIGN KEY ("selectedAlternativeId") REFERENCES "Alternative"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Alternative" ADD CONSTRAINT "Alternative_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "AlternativeGroup"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "Scenario"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_itineraryItemId_fkey" FOREIGN KEY ("itineraryItemId") REFERENCES "ItineraryItem"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_stayId_fkey" FOREIGN KEY ("stayId") REFERENCES "Stay"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_alternativeId_fkey" FOREIGN KEY ("alternativeId") REFERENCES "Alternative"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE NO ACTION;


-- Added by hand (Prisma cannot express it): a comparison or a booking targets exactly one plan or stay.
ALTER TABLE "AlternativeGroup" ADD CONSTRAINT "AlternativeGroup_target_check" CHECK (("itineraryItemId" IS NOT NULL AND "stayId" IS NULL) OR ("itineraryItemId" IS NULL AND "stayId" IS NOT NULL));

ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_target_check" CHECK (("itineraryItemId" IS NOT NULL AND "stayId" IS NULL) OR ("itineraryItemId" IS NULL AND "stayId" IS NOT NULL));
