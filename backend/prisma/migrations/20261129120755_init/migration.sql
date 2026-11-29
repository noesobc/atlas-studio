BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[User] (
    [id] VARCHAR(64) NOT NULL,
    [email] NVARCHAR(254) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [avatar] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL,
    [deactivatedAt] DATETIME2,
    [passwordAlgorithm] VARCHAR(20) NOT NULL,
    [passwordIterations] INT NOT NULL,
    [passwordSalt] VARCHAR(64) NOT NULL,
    [passwordHash] VARCHAR(128) NOT NULL,
    CONSTRAINT [User_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [User_email_key] UNIQUE NONCLUSTERED ([email])
);

-- CreateTable
CREATE TABLE [dbo].[Preferences] (
    [userId] VARCHAR(64) NOT NULL,
    [currentTripId] VARCHAR(64),
    [sidebarCollapsed] BIT NOT NULL CONSTRAINT [Preferences_sidebarCollapsed_df] DEFAULT 0,
    [rateEUR] DECIMAL(18,6),
    [rateUSD] DECIMAL(18,6),
    [rateGBP] DECIMAL(18,6),
    [rateJPY] DECIMAL(18,6),
    [rateCHF] DECIMAL(18,6),
    [rateDKK] DECIMAL(18,6),
    [rateMXN] DECIMAL(18,6),
    [rateMDL] DECIMAL(18,6),
    CONSTRAINT [Preferences_pkey] PRIMARY KEY CLUSTERED ([userId])
);

-- CreateTable
CREATE TABLE [dbo].[Trip] (
    [id] VARCHAR(64) NOT NULL,
    [ownerId] VARCHAR(64) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [country] NVARCHAR(100) NOT NULL,
    [startDate] DATE NOT NULL,
    [endDate] DATE NOT NULL,
    [travelers] INT NOT NULL,
    [currency] VARCHAR(3) NOT NULL,
    [budgetTarget] DECIMAL(14,2) NOT NULL,
    [budgetLimitStay] DECIMAL(14,2),
    [budgetLimitTransport] DECIMAL(14,2),
    [budgetLimitActivity] DECIMAL(14,2),
    [budgetLimitFood] DECIMAL(14,2),
    [budgetLimitOther] DECIMAL(14,2),
    [status] VARCHAR(12) NOT NULL,
    [coverImage] NVARCHAR(max),
    [activeScenarioId] VARCHAR(64),
    [primaryScenarioId] VARCHAR(64),
    [createdAt] DATETIME2 NOT NULL,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Trip_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Scenario] (
    [id] VARCHAR(64) NOT NULL,
    [tripId] VARCHAR(64) NOT NULL,
    [position] INT NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(2000) NOT NULL,
    [sourceScenarioId] VARCHAR(64),
    [createdAt] DATETIME2 NOT NULL,
    CONSTRAINT [Scenario_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Destination] (
    [id] VARCHAR(64) NOT NULL,
    [scenarioId] VARCHAR(64) NOT NULL,
    [position] INT NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [lat] FLOAT(53) NOT NULL,
    [lng] FLOAT(53) NOT NULL,
    [country] NVARCHAR(100),
    [notes] NVARCHAR(2000),
    [dayTrip] BIT NOT NULL CONSTRAINT [Destination_dayTrip_df] DEFAULT 0,
    [timeZone] VARCHAR(64),
    CONSTRAINT [Destination_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Stay] (
    [id] VARCHAR(64) NOT NULL,
    [scenarioId] VARCHAR(64) NOT NULL,
    [position] INT NOT NULL,
    [destinationId] VARCHAR(64) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [checkIn] DATE NOT NULL,
    [checkOut] DATE NOT NULL,
    [checkInTime] CHAR(5),
    [checkOutTime] CHAR(5),
    [nightlyRateAmount] DECIMAL(14,2) NOT NULL,
    [nightlyRateCurrency] VARCHAR(3) NOT NULL,
    [address] NVARCHAR(500),
    [locationLat] FLOAT(53),
    [locationLng] FLOAT(53),
    [notes] NVARCHAR(2000),
    CONSTRAINT [Stay_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[ItineraryItem] (
    [id] VARCHAR(64) NOT NULL,
    [scenarioId] VARCHAR(64) NOT NULL,
    [position] INT NOT NULL,
    [type] VARCHAR(12) NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [date] DATE,
    [startTime] CHAR(5),
    [endTime] CHAR(5),
    [endDate] DATE,
    [startZone] VARCHAR(64),
    [endZone] VARCHAR(64),
    [originName] NVARCHAR(200),
    [originLat] FLOAT(53),
    [originLng] FLOAT(53),
    [destinationId] VARCHAR(64),
    [locationName] NVARCHAR(200),
    [locationLat] FLOAT(53),
    [locationLng] FLOAT(53),
    [costAmount] DECIMAL(14,2) NOT NULL,
    [costCurrency] VARCHAR(3) NOT NULL,
    [quantity] INT NOT NULL,
    [transportMode] VARCHAR(12),
    [subtitle] NVARCHAR(200),
    [notes] NVARCHAR(2000),
    CONSTRAINT [ItineraryItem_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[AlternativeGroup] (
    [id] VARCHAR(64) NOT NULL,
    [scenarioId] VARCHAR(64) NOT NULL,
    [position] INT NOT NULL,
    [kind] VARCHAR(12) NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [itineraryItemId] VARCHAR(64),
    [stayId] VARCHAR(64),
    [selectedAlternativeId] VARCHAR(64),
    [decided] BIT NOT NULL CONSTRAINT [AlternativeGroup_decided_df] DEFAULT 0,
    CONSTRAINT [AlternativeGroup_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Alternative] (
    [id] VARCHAR(64) NOT NULL,
    [groupId] VARCHAR(64) NOT NULL,
    [position] INT NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [provider] NVARCHAR(200) NOT NULL,
    [details] NVARCHAR(2000) NOT NULL,
    [priceAmount] DECIMAL(14,2) NOT NULL,
    [priceCurrency] VARCHAR(3) NOT NULL,
    [startTime] CHAR(5),
    [endTime] CHAR(5),
    [duration] NVARCHAR(50),
    [rating] FLOAT(53),
    [url] NVARCHAR(2048),
    [locationLat] FLOAT(53),
    [locationLng] FLOAT(53),
    CONSTRAINT [Alternative_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Reservation] (
    [id] VARCHAR(64) NOT NULL,
    [tripId] VARCHAR(64) NOT NULL,
    [scenarioId] VARCHAR(64) NOT NULL,
    [itineraryItemId] VARCHAR(64),
    [stayId] VARCHAR(64),
    [alternativeId] VARCHAR(64),
    [provider] NVARCHAR(200) NOT NULL,
    [confirmationCode] NVARCHAR(100),
    [amount] DECIMAL(14,2) NOT NULL,
    [currency] VARCHAR(3) NOT NULL,
    [createdAt] DATETIME2 NOT NULL,
    CONSTRAINT [Reservation_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Payment] (
    [id] VARCHAR(64) NOT NULL,
    [tripId] VARCHAR(64) NOT NULL,
    [reservationId] VARCHAR(64) NOT NULL,
    [concept] NVARCHAR(200) NOT NULL,
    [amount] DECIMAL(14,2) NOT NULL,
    [currency] VARCHAR(3) NOT NULL,
    [dueDate] DATE,
    [dueLabel] NVARCHAR(100),
    [paidAt] DATETIME2,
    CONSTRAINT [Payment_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Task] (
    [id] VARCHAR(64) NOT NULL,
    [tripId] VARCHAR(64) NOT NULL,
    [position] INT NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [done] BIT NOT NULL CONSTRAINT [Task_done_df] DEFAULT 0,
    [due] DATE,
    CONSTRAINT [Task_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Trip_ownerId_idx] ON [dbo].[Trip]([ownerId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Scenario_tripId_idx] ON [dbo].[Scenario]([tripId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Destination_scenarioId_idx] ON [dbo].[Destination]([scenarioId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Stay_scenarioId_idx] ON [dbo].[Stay]([scenarioId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Stay_destinationId_idx] ON [dbo].[Stay]([destinationId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ItineraryItem_scenarioId_idx] ON [dbo].[ItineraryItem]([scenarioId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ItineraryItem_destinationId_idx] ON [dbo].[ItineraryItem]([destinationId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AlternativeGroup_scenarioId_idx] ON [dbo].[AlternativeGroup]([scenarioId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AlternativeGroup_itineraryItemId_idx] ON [dbo].[AlternativeGroup]([itineraryItemId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AlternativeGroup_stayId_idx] ON [dbo].[AlternativeGroup]([stayId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Alternative_groupId_idx] ON [dbo].[Alternative]([groupId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Reservation_tripId_idx] ON [dbo].[Reservation]([tripId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Reservation_scenarioId_idx] ON [dbo].[Reservation]([scenarioId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Reservation_itineraryItemId_idx] ON [dbo].[Reservation]([itineraryItemId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Reservation_stayId_idx] ON [dbo].[Reservation]([stayId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Reservation_alternativeId_idx] ON [dbo].[Reservation]([alternativeId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Payment_tripId_idx] ON [dbo].[Payment]([tripId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Payment_reservationId_idx] ON [dbo].[Payment]([reservationId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Task_tripId_idx] ON [dbo].[Task]([tripId]);

-- AddForeignKey
ALTER TABLE [dbo].[Preferences] ADD CONSTRAINT [Preferences_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Trip] ADD CONSTRAINT [Trip_ownerId_fkey] FOREIGN KEY ([ownerId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Trip] ADD CONSTRAINT [Trip_activeScenarioId_fkey] FOREIGN KEY ([activeScenarioId]) REFERENCES [dbo].[Scenario]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Trip] ADD CONSTRAINT [Trip_primaryScenarioId_fkey] FOREIGN KEY ([primaryScenarioId]) REFERENCES [dbo].[Scenario]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Scenario] ADD CONSTRAINT [Scenario_tripId_fkey] FOREIGN KEY ([tripId]) REFERENCES [dbo].[Trip]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Destination] ADD CONSTRAINT [Destination_scenarioId_fkey] FOREIGN KEY ([scenarioId]) REFERENCES [dbo].[Scenario]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Stay] ADD CONSTRAINT [Stay_scenarioId_fkey] FOREIGN KEY ([scenarioId]) REFERENCES [dbo].[Scenario]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Stay] ADD CONSTRAINT [Stay_destinationId_fkey] FOREIGN KEY ([destinationId]) REFERENCES [dbo].[Destination]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ItineraryItem] ADD CONSTRAINT [ItineraryItem_scenarioId_fkey] FOREIGN KEY ([scenarioId]) REFERENCES [dbo].[Scenario]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ItineraryItem] ADD CONSTRAINT [ItineraryItem_destinationId_fkey] FOREIGN KEY ([destinationId]) REFERENCES [dbo].[Destination]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AlternativeGroup] ADD CONSTRAINT [AlternativeGroup_scenarioId_fkey] FOREIGN KEY ([scenarioId]) REFERENCES [dbo].[Scenario]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AlternativeGroup] ADD CONSTRAINT [AlternativeGroup_itineraryItemId_fkey] FOREIGN KEY ([itineraryItemId]) REFERENCES [dbo].[ItineraryItem]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AlternativeGroup] ADD CONSTRAINT [AlternativeGroup_stayId_fkey] FOREIGN KEY ([stayId]) REFERENCES [dbo].[Stay]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AlternativeGroup] ADD CONSTRAINT [AlternativeGroup_selectedAlternativeId_fkey] FOREIGN KEY ([selectedAlternativeId]) REFERENCES [dbo].[Alternative]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Alternative] ADD CONSTRAINT [Alternative_groupId_fkey] FOREIGN KEY ([groupId]) REFERENCES [dbo].[AlternativeGroup]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Reservation] ADD CONSTRAINT [Reservation_tripId_fkey] FOREIGN KEY ([tripId]) REFERENCES [dbo].[Trip]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Reservation] ADD CONSTRAINT [Reservation_scenarioId_fkey] FOREIGN KEY ([scenarioId]) REFERENCES [dbo].[Scenario]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Reservation] ADD CONSTRAINT [Reservation_itineraryItemId_fkey] FOREIGN KEY ([itineraryItemId]) REFERENCES [dbo].[ItineraryItem]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Reservation] ADD CONSTRAINT [Reservation_stayId_fkey] FOREIGN KEY ([stayId]) REFERENCES [dbo].[Stay]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Reservation] ADD CONSTRAINT [Reservation_alternativeId_fkey] FOREIGN KEY ([alternativeId]) REFERENCES [dbo].[Alternative]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Payment] ADD CONSTRAINT [Payment_tripId_fkey] FOREIGN KEY ([tripId]) REFERENCES [dbo].[Trip]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Payment] ADD CONSTRAINT [Payment_reservationId_fkey] FOREIGN KEY ([reservationId]) REFERENCES [dbo].[Reservation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Task] ADD CONSTRAINT [Task_tripId_fkey] FOREIGN KEY ([tripId]) REFERENCES [dbo].[Trip]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- Added by hand (Prisma cannot express it): a comparison or a booking targets exactly one plan or stay.
ALTER TABLE [dbo].[AlternativeGroup] ADD CONSTRAINT [AlternativeGroup_target_check] CHECK (([itineraryItemId] IS NOT NULL AND [stayId] IS NULL) OR ([itineraryItemId] IS NULL AND [stayId] IS NOT NULL));

ALTER TABLE [dbo].[Reservation] ADD CONSTRAINT [Reservation_target_check] CHECK (([itineraryItemId] IS NOT NULL AND [stayId] IS NULL) OR ([itineraryItemId] IS NULL AND [stayId] IS NOT NULL));

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
