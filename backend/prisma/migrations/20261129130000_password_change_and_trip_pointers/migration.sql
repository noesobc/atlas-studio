BEGIN TRY

BEGIN TRAN;

-- DropForeignKey
ALTER TABLE [dbo].[Trip] DROP CONSTRAINT [Trip_activeScenarioId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[Trip] DROP CONSTRAINT [Trip_primaryScenarioId_fkey];

-- AlterTable
ALTER TABLE [dbo].[Trip] ALTER COLUMN [activeScenarioId] VARCHAR(64) NOT NULL;
ALTER TABLE [dbo].[Trip] ALTER COLUMN [primaryScenarioId] VARCHAR(64) NOT NULL;

-- AlterTable
ALTER TABLE [dbo].[User] ADD [passwordChangedAt] DATETIME2;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

