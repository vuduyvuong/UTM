IF OBJECT_ID('dbo.utm_migrations', 'U') IS NULL
    CREATE TABLE dbo.utm_migrations (migration_id VARCHAR(100) NOT NULL PRIMARY KEY, applied_at DATETIME2(6) NOT NULL);

IF OBJECT_ID('dbo.geozones', 'U') IS NOT NULL
   AND COL_LENGTH('dbo.geozones', 'cateory') IS NOT NULL
   AND COL_LENGTH('dbo.geozones', 'category') IS NULL
    EXEC sp_rename 'dbo.geozones.cateory', 'category', 'COLUMN';
