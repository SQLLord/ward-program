-- Migration: Remember which template a program was created from
-- Lets "Save as Template" in the builder offer to update that template.
-- Run once against the ward_programs database (local and Azure).
-- Safe to re-run: each step checks whether it has already been applied.
-- Existing stored procedures are not changed.

-- 1. Column: the template a program was started from (NULL = none)
IF COL_LENGTH('dbo.programs', 'source_template_id') IS NULL
    ALTER TABLE [dbo].[programs] ADD [source_template_id] INT NULL;
GO

-- 2. Link to program_templates. Deleting a template clears the link
--    instead of blocking the delete.
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_programs_source_template')
    ALTER TABLE [dbo].[programs] WITH CHECK
        ADD CONSTRAINT [fk_programs_source_template]
        FOREIGN KEY ([source_template_id])
        REFERENCES [dbo].[program_templates] ([id])
        ON DELETE SET NULL;
GO

-- 3. Set (or clear) a program's source template.
--    A template id that no longer exists is stored as NULL rather than failing.
CREATE OR ALTER PROCEDURE [dbo].[usp_SetProgramSourceTemplate]
    @programId  INT,
    @templateId INT = NULL
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE dbo.programs
    SET    source_template_id = (SELECT id FROM dbo.program_templates WHERE id = @templateId)
    WHERE  id = @programId;
END;
GO
GRANT EXECUTE ON [dbo].[usp_SetProgramSourceTemplate] TO [ward_programs_role] AS [dbo];
GO

-- 4. Get a program's source template (id and name; both NULL if none).
CREATE OR ALTER PROCEDURE [dbo].[usp_GetProgramSourceTemplate]
    @programId INT
AS
BEGIN
    SET NOCOUNT ON;
    SELECT p.source_template_id AS template_id,
           t.name               AS template_name
    FROM   dbo.programs p
    LEFT JOIN dbo.program_templates t ON t.id = p.source_template_id
    WHERE  p.id = @programId;
END;
GO
GRANT EXECUTE ON [dbo].[usp_GetProgramSourceTemplate] TO [ward_programs_role] AS [dbo];
GO
