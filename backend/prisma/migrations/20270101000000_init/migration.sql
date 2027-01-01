-- ============================================================================
-- OpenPermit initial schema
--
-- Structure of this file:
--   1. Hand-written prelude: objects the Prisma-generated DDL depends on.
--   2. Prisma-generated DDL (`prisma migrate diff --from-empty --to-schema`).
--   3. Hand-written constraints and indexes Prisma cannot express
--      (CHECK constraints, GIST / expression / partial indexes, triggers).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Prelude
-- ---------------------------------------------------------------------------

-- Human-readable permit numbers: OP-<year>-<zero-padded sequence>, e.g.
-- OP-2027-000042. The sequence is global (never resets), so numbers are unique
-- across years; gaps are expected (rolled-back transactions).
CREATE SEQUENCE "permit_number_seq" AS BIGINT START WITH 1;

CREATE FUNCTION next_permit_number() RETURNS VARCHAR
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  n BIGINT := nextval('permit_number_seq');
BEGIN
  RETURN 'OP-' || to_char(now() AT TIME ZONE 'UTC', 'YYYY') || '-' ||
         lpad(n::TEXT, greatest(6, length(n::TEXT)), '0');
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Prisma-generated DDL
-- ---------------------------------------------------------------------------

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "postgis";

-- CreateEnum
CREATE TYPE "organization_type" AS ENUM ('PLATFORM', 'UTILITY_PROVIDER', 'AUTHORITY', 'CONTRACTOR');

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "membership_role" AS ENUM ('ADMIN', 'UTILITY_PROVIDER', 'AUTHORITY', 'CONTRACTOR');

-- CreateEnum
CREATE TYPE "membership_status" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "work_type" AS ENUM ('WATER_SUPPLY', 'SEWERAGE', 'DRAINAGE', 'ELECTRICITY', 'TELECOM', 'GAS', 'ROAD_WORKS', 'OTHER');

-- CreateEnum
CREATE TYPE "permit_status" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'REQUESTED_MODIFICATION', 'APPROVED', 'REJECTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "review_decision" AS ENUM ('APPROVED', 'REJECTED', 'MODIFICATION_REQUESTED');

-- CreateEnum
CREATE TYPE "restoration_status" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'VERIFIED');

-- CreateEnum
CREATE TYPE "spatial_relation" AS ENUM ('OVERLAP', 'PROXIMITY');

-- CreateEnum
CREATE TYPE "intersection_kind" AS ENUM ('POINT', 'LINEAR', 'AREAL');

-- CreateEnum
CREATE TYPE "temporal_relation" AS ENUM ('OVERLAP', 'WITHIN_WINDOW');

-- CreateEnum
CREATE TYPE "conflict_severity" AS ENUM ('CRITICAL', 'WARNING', 'COORDINATION', 'INFO');

-- CreateEnum
CREATE TYPE "conflict_status" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "notification_type" AS ENUM ('MEMBERSHIP_REQUESTED', 'MEMBERSHIP_APPROVED', 'PERMIT_SUBMITTED', 'PERMIT_STATUS_CHANGED', 'CONFLICT_DETECTED', 'PROJECT_ASSIGNED', 'PROJECT_PROGRESS_UPDATED');

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(150) NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "type" "organization_type" NOT NULL,
    "contact_email" VARCHAR(255),
    "contact_phone" VARCHAR(30),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" VARCHAR(255) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "status" "user_status" NOT NULL DEFAULT 'PENDING',
    "last_login_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_memberships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "role" "membership_role" NOT NULL,
    "status" "membership_status" NOT NULL DEFAULT 'PENDING',
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "organization_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "permit_number" VARCHAR(20) NOT NULL DEFAULT next_permit_number(),
    "applicant_organization_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "project_name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "work_type" "work_type" NOT NULL,
    "road_name" VARCHAR(200) NOT NULL,
    "location_description" TEXT,
    "municipality" VARCHAR(100),
    "ward" VARCHAR(50),
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "permit_status" NOT NULL DEFAULT 'DRAFT',
    "submitted_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "permits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permit_geometries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "permit_id" UUID NOT NULL,
    "geom" geometry(Geometry,4326) NOT NULL,
    "work_width_meters" DECIMAL(6,2),
    "label" VARCHAR(100),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permit_geometries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permit_status_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "permit_id" UUID NOT NULL,
    "from_status" "permit_status",
    "to_status" "permit_status" NOT NULL,
    "actor_id" UUID NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permit_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permit_reviews" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "permit_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "decision" "review_decision" NOT NULL,
    "comments" TEXT,
    "conditions" TEXT,
    "conflict_override_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permit_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "permit_id" UUID NOT NULL,
    "progress_percent" INTEGER NOT NULL DEFAULT 0,
    "actual_start_date" DATE,
    "actual_end_date" DATE,
    "restoration_status" "restoration_status" NOT NULL DEFAULT 'NOT_STARTED',
    "restoration_completed_at" DATE,
    "restoration_notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "contractor_organization_id" UUID NOT NULL,
    "assigned_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_progress_updates" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "progress_percent" INTEGER NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_progress_updates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conflicts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "permit_a_id" UUID NOT NULL,
    "permit_b_id" UUID NOT NULL,
    "spatial_relation" "spatial_relation" NOT NULL,
    "intersection_kind" "intersection_kind",
    "temporal_relation" "temporal_relation" NOT NULL,
    "overlap_start_date" DATE,
    "overlap_end_date" DATE,
    "overlap_days" INTEGER,
    "gap_days" INTEGER,
    "distance_meters" DECIMAL(10,2) NOT NULL,
    "shared_length_meters" DECIMAL(12,2),
    "shared_area_sq_meters" DECIMAL(14,2),
    "intersection_geom" geometry(Geometry,4326),
    "severity" "conflict_severity" NOT NULL,
    "status" "conflict_status" NOT NULL DEFAULT 'OPEN',
    "detected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_evaluated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "resolution_notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "conflicts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "type" "notification_type" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "payload" JSONB,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" BIGSERIAL NOT NULL,
    "actor_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "entity_type" VARCHAR(50) NOT NULL,
    "entity_id" UUID,
    "before" JSONB,
    "after" JSONB,
    "metadata" JSONB,
    "ip_address" VARCHAR(45),
    "user_agent" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organizations_code_key" ON "organizations"("code");

-- CreateIndex
CREATE INDEX "organizations_type_idx" ON "organizations"("type");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "organization_memberships_organization_id_role_status_idx" ON "organization_memberships"("organization_id", "role", "status");

-- CreateIndex
CREATE UNIQUE INDEX "organization_memberships_user_id_organization_id_key" ON "organization_memberships"("user_id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "permits_permit_number_key" ON "permits"("permit_number");

-- CreateIndex
CREATE INDEX "permits_status_idx" ON "permits"("status");

-- CreateIndex
CREATE INDEX "permits_applicant_organization_id_status_idx" ON "permits"("applicant_organization_id", "status");

-- CreateIndex
CREATE INDEX "permits_start_date_end_date_idx" ON "permits"("start_date", "end_date");

-- CreateIndex
CREATE INDEX "permit_geometries_permit_id_idx" ON "permit_geometries"("permit_id");

-- CreateIndex
CREATE INDEX "permit_geometries_geom_gist" ON "permit_geometries" USING GIST ("geom");

-- CreateIndex
CREATE INDEX "permit_status_history_permit_id_created_at_idx" ON "permit_status_history"("permit_id", "created_at");

-- CreateIndex
CREATE INDEX "permit_reviews_permit_id_created_at_idx" ON "permit_reviews"("permit_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "projects_permit_id_key" ON "projects"("permit_id");

-- CreateIndex
CREATE INDEX "project_assignments_contractor_organization_id_idx" ON "project_assignments"("contractor_organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_assignments_project_id_contractor_organization_id_key" ON "project_assignments"("project_id", "contractor_organization_id");

-- CreateIndex
CREATE INDEX "project_progress_updates_project_id_created_at_idx" ON "project_progress_updates"("project_id", "created_at");

-- CreateIndex
CREATE INDEX "conflicts_permit_b_id_idx" ON "conflicts"("permit_b_id");

-- CreateIndex
CREATE INDEX "conflicts_status_severity_idx" ON "conflicts"("status", "severity");

-- CreateIndex
CREATE INDEX "conflicts_intersection_geom_gist" ON "conflicts" USING GIST ("intersection_geom");

-- CreateIndex
CREATE UNIQUE INDEX "conflicts_permit_a_id_permit_b_id_key" ON "conflicts"("permit_a_id", "permit_b_id");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_created_at_idx" ON "notifications"("user_id", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_created_at_idx" ON "audit_logs"("entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_created_at_idx" ON "audit_logs"("actor_id", "created_at");

-- AddForeignKey
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permits" ADD CONSTRAINT "permits_applicant_organization_id_fkey" FOREIGN KEY ("applicant_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permits" ADD CONSTRAINT "permits_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_geometries" ADD CONSTRAINT "permit_geometries_permit_id_fkey" FOREIGN KEY ("permit_id") REFERENCES "permits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_status_history" ADD CONSTRAINT "permit_status_history_permit_id_fkey" FOREIGN KEY ("permit_id") REFERENCES "permits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_status_history" ADD CONSTRAINT "permit_status_history_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_reviews" ADD CONSTRAINT "permit_reviews_permit_id_fkey" FOREIGN KEY ("permit_id") REFERENCES "permits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_reviews" ADD CONSTRAINT "permit_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_permit_id_fkey" FOREIGN KEY ("permit_id") REFERENCES "permits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_assignments" ADD CONSTRAINT "project_assignments_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_assignments" ADD CONSTRAINT "project_assignments_contractor_organization_id_fkey" FOREIGN KEY ("contractor_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_assignments" ADD CONSTRAINT "project_assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_progress_updates" ADD CONSTRAINT "project_progress_updates_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_progress_updates" ADD CONSTRAINT "project_progress_updates_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conflicts" ADD CONSTRAINT "conflicts_permit_a_id_fkey" FOREIGN KEY ("permit_a_id") REFERENCES "permits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conflicts" ADD CONSTRAINT "conflicts_permit_b_id_fkey" FOREIGN KEY ("permit_b_id") REFERENCES "permits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conflicts" ADD CONSTRAINT "conflicts_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 3. Constraints and indexes not expressible in the Prisma schema
-- ---------------------------------------------------------------------------

-- users ---------------------------------------------------------------------
ALTER TABLE "users"
  ADD CONSTRAINT "users_email_lowercase_chk" CHECK ("email" = lower("email"));

-- organization_memberships --------------------------------------------------
-- At most one primary membership per user.
CREATE UNIQUE INDEX "organization_memberships_one_primary_per_user"
  ON "organization_memberships" ("user_id") WHERE "is_primary";

-- permits -------------------------------------------------------------------
ALTER TABLE "permits"
  ADD CONSTRAINT "permits_date_range_chk" CHECK ("end_date" >= "start_date"),
  ADD CONSTRAINT "permits_version_chk" CHECK ("version" >= 1);

-- permit_geometries ---------------------------------------------------------
-- SRID 4326 is enforced by the column type modifier.
ALTER TABLE "permit_geometries"
  ADD CONSTRAINT "permit_geometries_valid_chk" CHECK (ST_IsValid("geom")),
  ADD CONSTRAINT "permit_geometries_not_empty_chk" CHECK (NOT ST_IsEmpty("geom")),
  ADD CONSTRAINT "permit_geometries_type_chk" CHECK (
    GeometryType("geom") IN ('LINESTRING', 'MULTILINESTRING', 'POLYGON', 'MULTIPOLYGON')
  ),
  ADD CONSTRAINT "permit_geometries_work_width_chk" CHECK (
    "work_width_meters" IS NULL OR ("work_width_meters" > 0 AND "work_width_meters" <= 100)
  );

-- The planar GIST index on "geom" (ST_Intersects) is declared in the Prisma
-- schema and created above. Geodetic index for metre-based ST_DWithin(geom::geography, ..., metres).
CREATE INDEX "permit_geometries_geog_gist"
  ON "permit_geometries" USING GIST (("geom"::geography));

-- projects ------------------------------------------------------------------
ALTER TABLE "projects"
  ADD CONSTRAINT "projects_progress_percent_chk" CHECK ("progress_percent" BETWEEN 0 AND 100),
  ADD CONSTRAINT "projects_actual_dates_chk" CHECK (
    "actual_start_date" IS NULL OR "actual_end_date" IS NULL
    OR "actual_end_date" >= "actual_start_date"
  );

ALTER TABLE "project_progress_updates"
  ADD CONSTRAINT "project_progress_updates_percent_chk" CHECK ("progress_percent" BETWEEN 0 AND 100);

-- conflicts -----------------------------------------------------------------
ALTER TABLE "conflicts"
  -- Canonical ordering: one row per unordered pair, never a self-pair.
  ADD CONSTRAINT "conflicts_pair_order_chk" CHECK ("permit_a_id" < "permit_b_id"),
  ADD CONSTRAINT "conflicts_distance_chk" CHECK ("distance_meters" >= 0),
  ADD CONSTRAINT "conflicts_intersection_kind_chk" CHECK (
    ("spatial_relation" = 'OVERLAP') = ("intersection_kind" IS NOT NULL)
  ),
  ADD CONSTRAINT "conflicts_temporal_fields_chk" CHECK (
    CASE "temporal_relation"
      WHEN 'OVERLAP' THEN "overlap_start_date" IS NOT NULL
                      AND "overlap_end_date" >= "overlap_start_date"
                      AND "overlap_days" >= 1
                      AND "gap_days" IS NULL
      ELSE "overlap_start_date" IS NULL AND "overlap_end_date" IS NULL
       AND "overlap_days" IS NULL AND "gap_days" >= 1
    END
  );

-- audit_logs ----------------------------------------------------------------
-- Append-only: reject UPDATE and DELETE at the database level.
CREATE FUNCTION audit_logs_prevent_mutation() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (% rejected)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "audit_logs_append_only"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION audit_logs_prevent_mutation();
