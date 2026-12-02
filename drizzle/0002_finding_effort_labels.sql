-- The effort column was created in 0000 with values that never matched the
-- AI layer's effort labels. The column has never been written, but map any
-- stray legacy values to NULL defensively.
CREATE TYPE "finding_effort_new" AS ENUM('5 min', '1 hour', 'half day', '1+ day');--> statement-breakpoint
ALTER TABLE "findings" ALTER COLUMN "effort" TYPE "finding_effort_new" USING (
  CASE WHEN "effort"::text IN ('5 min', '1 hour', 'half day', '1+ day')
       THEN "effort"::text::"finding_effort_new"
       ELSE NULL END
);--> statement-breakpoint
DROP TYPE "finding_effort";--> statement-breakpoint
ALTER TYPE "finding_effort_new" RENAME TO "finding_effort";
