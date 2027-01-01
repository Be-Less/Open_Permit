-- Preserve the order in which a permit's work sites were submitted.
--
-- created_at cannot be used for ordering: all geometries of a permit are
-- inserted in one transaction, and now() is the transaction start time, so
-- they share the same timestamp.

-- 1. Add the column as nullable and backfill existing rows in their current
--    order, so the migration is safe on a database that already has data.
ALTER TABLE "permit_geometries" ADD COLUMN "position" SMALLINT;

UPDATE "permit_geometries" AS g
SET "position" = ranked.rn - 1
FROM (
  SELECT "id",
         row_number() OVER (PARTITION BY "permit_id" ORDER BY "created_at", "id") AS rn
  FROM "permit_geometries"
) AS ranked
WHERE ranked."id" = g."id";

ALTER TABLE "permit_geometries"
  ALTER COLUMN "position" SET NOT NULL,
  ADD CONSTRAINT "permit_geometries_position_chk" CHECK ("position" >= 0);

-- 2. One geometry per position per permit. This index also serves lookups by
--    permit_id, so the old single-column index is redundant.
CREATE UNIQUE INDEX "permit_geometries_permit_id_position_key"
  ON "permit_geometries" ("permit_id", "position");

DROP INDEX "permit_geometries_permit_id_idx";
