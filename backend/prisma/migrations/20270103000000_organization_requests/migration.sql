-- CreateEnum
CREATE TYPE "organization_request_status" AS ENUM ('PENDING', 'APPROVED', 'DECLINED');

-- CreateEnum
CREATE TYPE "registration_document_kind" AS ENUM ('REGISTRATION_CERTIFICATE', 'PAN_VAT_CERTIFICATE', 'AUTHORIZATION_LETTER', 'CONTACT_ID', 'OPERATING_LICENSE', 'CONTRACTOR_LICENSE', 'OFFICIAL_LETTER', 'OTHER');

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'ORGANIZATION_REQUESTED';

-- CreateTable
CREATE TABLE "organization_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reference" VARCHAR(20) NOT NULL,
    "status" "organization_request_status" NOT NULL DEFAULT 'PENDING',
    "type" "organization_type" NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "pan_number" VARCHAR(9),
    "registration_number" VARCHAR(60),
    "address" VARCHAR(300) NOT NULL,
    "phone" VARCHAR(30) NOT NULL,
    "official_email" VARCHAR(255) NOT NULL,
    "contact_name" VARCHAR(100) NOT NULL,
    "contact_position" VARCHAR(100) NOT NULL,
    "contact_email" VARCHAR(255) NOT NULL,
    "contact_password_hash" VARCHAR(255),
    "review_note" VARCHAR(1000),
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "organization_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "organization_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "registration_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID NOT NULL,
    "kind" "registration_document_kind" NOT NULL,
    "original_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_key" VARCHAR(100) NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "registration_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organization_requests_reference_key" ON "organization_requests"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "organization_requests_organization_id_key" ON "organization_requests"("organization_id");

-- CreateIndex
CREATE INDEX "organization_requests_status_created_at_idx" ON "organization_requests"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "registration_documents_storage_key_key" ON "registration_documents"("storage_key");

-- CreateIndex
CREATE INDEX "registration_documents_request_id_idx" ON "registration_documents"("request_id");

-- AddForeignKey
ALTER TABLE "organization_requests" ADD CONSTRAINT "organization_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_requests" ADD CONSTRAINT "organization_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_documents" ADD CONSTRAINT "registration_documents_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "organization_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written rules (not expressible in schema.prisma)
-- ---------------------------------------------------------------------------

-- Only real organization kinds can ask to join; the platform itself cannot.
ALTER TABLE "organization_requests" ADD CONSTRAINT "organization_requests_type_chk"
  CHECK ("type" <> 'PLATFORM');

ALTER TABLE "organization_requests" ADD CONSTRAINT "organization_requests_contact_email_chk"
  CHECK ("contact_email" = lower("contact_email"));

-- Nepal PAN numbers are nine digits.
ALTER TABLE "organization_requests" ADD CONSTRAINT "organization_requests_pan_chk"
  CHECK ("pan_number" IS NULL OR "pan_number" ~ '^[0-9]{9}$');

-- The chosen password is kept only while the request is open.
ALTER TABLE "organization_requests" ADD CONSTRAINT "organization_requests_password_chk"
  CHECK ("status" = 'PENDING' OR "contact_password_hash" IS NULL);

-- A decided request records who decided and when; an approval names the
-- organization it created, a decline says why.
ALTER TABLE "organization_requests" ADD CONSTRAINT "organization_requests_review_chk"
  CHECK (
    ("status" = 'PENDING'  AND "reviewed_at" IS NULL AND "reviewed_by_id" IS NULL AND "organization_id" IS NULL)
    OR ("status" = 'APPROVED' AND "reviewed_at" IS NOT NULL AND "reviewed_by_id" IS NOT NULL AND "organization_id" IS NOT NULL)
    OR ("status" = 'DECLINED' AND "reviewed_at" IS NOT NULL AND "reviewed_by_id" IS NOT NULL AND "organization_id" IS NULL
        AND "review_note" IS NOT NULL AND length(btrim("review_note")) >= 10)
  );

-- One open request per contact person at a time.
CREATE UNIQUE INDEX "organization_requests_one_pending_per_contact"
  ON "organization_requests" ("contact_email") WHERE "status" = 'PENDING';

ALTER TABLE "registration_documents" ADD CONSTRAINT "registration_documents_size_chk"
  CHECK ("size_bytes" > 0);

ALTER TABLE "registration_documents" ADD CONSTRAINT "registration_documents_mime_chk"
  CHECK ("mime_type" IN ('application/pdf', 'image/jpeg', 'image/png'));
