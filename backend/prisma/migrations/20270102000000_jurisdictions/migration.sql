-- Jurisdictions: which public body approves work where.
--
-- Each AUTHORITY organization can have a jurisdiction (municipality, road
-- agency or ward) with a boundary. When a permit is submitted, every
-- municipality / road agency whose boundary the work touches must approve it,
-- and wards are informed (permit_authorities). Departments with clashing work
-- and wards can respond in permit_comments.

-- CreateEnum
CREATE TYPE "jurisdiction_level" AS ENUM ('MUNICIPALITY', 'ROAD_AGENCY', 'WARD');

-- CreateEnum
CREATE TYPE "authority_responsibility" AS ENUM ('APPROVAL', 'NOTIFICATION');

-- CreateEnum
CREATE TYPE "authority_decision" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'MODIFICATION_REQUESTED');

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'PERMIT_COMMENT';

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "jurisdiction_geom" geometry(MultiPolygon,4326),
ADD COLUMN     "jurisdiction_level" "jurisdiction_level",
ADD COLUMN     "parent_organization_id" UUID;

-- CreateTable
CREATE TABLE "permit_authorities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "permit_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "responsibility" "authority_responsibility" NOT NULL,
    "decision" "authority_decision" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "comments" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "permit_authorities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permit_comments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "permit_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permit_comments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "permit_authorities_organization_id_responsibility_idx" ON "permit_authorities"("organization_id", "responsibility");

-- CreateIndex
CREATE UNIQUE INDEX "permit_authorities_permit_id_organization_id_key" ON "permit_authorities"("permit_id", "organization_id");

-- CreateIndex
CREATE INDEX "permit_comments_permit_id_created_at_idx" ON "permit_comments"("permit_id", "created_at");

-- CreateIndex
CREATE INDEX "organizations_jurisdiction_geom_gist" ON "organizations" USING GIST ("jurisdiction_geom");

-- AddForeignKey
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_parent_organization_id_fkey" FOREIGN KEY ("parent_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_authorities" ADD CONSTRAINT "permit_authorities_permit_id_fkey" FOREIGN KEY ("permit_id") REFERENCES "permits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_authorities" ADD CONSTRAINT "permit_authorities_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_authorities" ADD CONSTRAINT "permit_authorities_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_comments" ADD CONSTRAINT "permit_comments_permit_id_fkey" FOREIGN KEY ("permit_id") REFERENCES "permits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_comments" ADD CONSTRAINT "permit_comments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_comments" ADD CONSTRAINT "permit_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot express ---------------------------------------------

ALTER TABLE "organizations"
  ADD CONSTRAINT "organizations_jurisdiction_authority_chk" CHECK (
    "jurisdiction_level" IS NULL OR "type" = 'AUTHORITY'
  ),
  ADD CONSTRAINT "organizations_jurisdiction_geom_chk" CHECK (
    "jurisdiction_geom" IS NULL OR (
      "jurisdiction_level" IS NOT NULL
      AND ST_IsValid("jurisdiction_geom")
      AND NOT ST_IsEmpty("jurisdiction_geom")
    )
  ),
  -- Only a ward belongs to a parent (its municipality), and never to itself.
  ADD CONSTRAINT "organizations_parent_chk" CHECK (
    "parent_organization_id" IS NULL
    OR ("jurisdiction_level" = 'WARD' AND "parent_organization_id" <> "id")
  );

ALTER TABLE "permit_authorities"
  -- Bodies that are only informed never record a decision.
  ADD CONSTRAINT "permit_authorities_decision_chk" CHECK (
    "responsibility" = 'APPROVAL' OR "decision" = 'PENDING'
  ),
  ADD CONSTRAINT "permit_authorities_decided_at_chk" CHECK (
    ("decision" = 'PENDING') = ("decided_at" IS NULL)
  );

ALTER TABLE "permit_comments"
  ADD CONSTRAINT "permit_comments_body_chk" CHECK (length(btrim("body")) > 0);
