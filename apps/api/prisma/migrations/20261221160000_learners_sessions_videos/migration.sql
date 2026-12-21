-- Kinds of learner, prices per kind and course, personal sessions, and videos from YouTube.

CREATE TYPE "LearnerType" AS ENUM ('PRIMARY', 'SECONDARY', 'PRIVATE_CANDIDATE', 'PROFESSIONAL');
CREATE TYPE "SessionStatus" AS ENUM ('REQUESTED', 'ADMITTED', 'DECLINED', 'CANCELLED', 'HELD');
ALTER TYPE "ProgrammeKind" ADD VALUE 'PRIMARY';
ALTER TYPE "ProgrammeKind" ADD VALUE 'PROFESSIONAL';

ALTER TABLE "Combination" ALTER COLUMN "months" DROP NOT NULL;

-- Everyone who applied before this change did so under the rules for private candidates.
ALTER TABLE "Application" ADD COLUMN "learnerType" "LearnerType";
UPDATE "Application" SET "learnerType" = 'PRIVATE_CANDIDATE' WHERE status <> 'DRAFT';
ALTER TABLE "Student" ADD COLUMN "learnerType" "LearnerType" NOT NULL DEFAULT 'PRIVATE_CANDIDATE';
ALTER TABLE "Student" ALTER COLUMN "learnerType" DROP DEFAULT;

-- The papers each kind of learner must send replace the single list.
INSERT INTO "Setting" (key, value, "updatedAt")
  SELECT 'admission.documents', jsonb_build_object('PRIMARY', '["PASSPORT_PHOTO"]'::jsonb, 'SECONDARY', '["PASSPORT_PHOTO"]'::jsonb, 'PRIVATE_CANDIDATE', value, 'PROFESSIONAL', '["PASSPORT_PHOTO"]'::jsonb), now()
  FROM "Setting" WHERE key = 'admission.required_documents';
DELETE FROM "Setting" WHERE key = 'admission.required_documents';

ALTER TABLE "FeeItem" ADD COLUMN "learnerType" "LearnerType", ADD COLUMN "combinationId" UUID;
ALTER TABLE "FeeItem" ADD CONSTRAINT "FeeItem_combinationId_fkey" FOREIGN KEY ("combinationId") REFERENCES "Combination"("id") ON DELETE SET NULL ON UPDATE CASCADE;
UPDATE "FeeItem" SET "learnerType" = 'PRIVATE_CANDIDATE' WHERE "schoolKind" = 'OWN';
DROP INDEX fee_item_active;
CREATE UNIQUE INDEX fee_item_active ON "FeeItem" ("yearId", "schoolKind", "learnerType", "combinationId", code) NULLS NOT DISTINCT WHERE active;
-- The owner's prices of 21 December 2026.
INSERT INTO "FeeItem" (id, "yearId", "schoolKind", "learnerType", code, label, amount, frequency)
  SELECT gen_random_uuid(), y.id, 'OWN', p.type::"LearnerType", p.code, p.label, p.amount, p.frequency::"FeeFrequency"
  FROM "AcademicYear" y, (VALUES
    ('SECONDARY', 'REGISTRATION', 'Registration fee', 5000, 'ONCE'), ('SECONDARY', 'TERM', 'School fees', 30000, 'PER_TERM'),
    ('PRIMARY', 'REGISTRATION', 'Registration fee', 5000, 'ONCE'), ('PRIMARY', 'TERM', 'School fees', 25000, 'PER_TERM')
  ) AS p(type, code, label, amount, frequency)
  WHERE EXISTS (SELECT 1 FROM "FeeItem" f WHERE f."yearId" = y.id AND f."schoolKind" = 'OWN');

CREATE TABLE "PersonalSession" (
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "teacherId" UUID NOT NULL,
    "topic" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ NOT NULL,
    "endsAt" TIMESTAMPTZ NOT NULL,
    "price" INTEGER NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'REQUESTED',
    "note" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ,
    "roomName" TEXT,
    "openedAt" TIMESTAMPTZ,
    "studentJoinedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PersonalSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PersonalSession_roomName_key" ON "PersonalSession"("roomName");
CREATE INDEX "PersonalSession_teacherId_startsAt_idx" ON "PersonalSession"("teacherId", "startsAt");
CREATE INDEX "PersonalSession_studentId_startsAt_idx" ON "PersonalSession"("studentId", "startsAt");
CREATE INDEX "PersonalSession_status_startsAt_idx" ON "PersonalSession"("status", "startsAt");
ALTER TABLE "PersonalSession" ADD CONSTRAINT "PersonalSession_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PersonalSession" ADD CONSTRAINT "PersonalSession_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PersonalSession" ADD CONSTRAINT "PersonalSession_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PersonalSession" ADD CONSTRAINT session_times CHECK ("startsAt" < "endsAt");
ALTER TABLE "PersonalSession" ADD CONSTRAINT session_price_positive CHECK (price > 0);
ALTER TABLE "PersonalSession" ADD CONSTRAINT session_teacher_not_double_booked
  EXCLUDE USING gist ("teacherId" WITH =, tstzrange("startsAt", "endsAt") WITH &&) WHERE (status IN ('REQUESTED', 'ADMITTED', 'HELD'));
ALTER TABLE "PersonalSession" ADD CONSTRAINT session_student_not_double_booked
  EXCLUDE USING gist ("studentId" WITH =, tstzrange("startsAt", "endsAt") WITH &&) WHERE (status IN ('REQUESTED', 'ADMITTED', 'HELD'));

ALTER TABLE "LedgerEntry" ADD COLUMN "sessionId" UUID;
CREATE INDEX "LedgerEntry_sessionId_idx" ON "LedgerEntry"("sessionId");
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "PersonalSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PaymentClaim" ADD COLUMN "sessionId" UUID;
ALTER TABLE "PaymentClaim" ADD CONSTRAINT "PaymentClaim_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "PersonalSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MaterialVersion" ALTER COLUMN "storageKey" DROP NOT NULL;
ALTER TABLE "MaterialVersion" ADD COLUMN "youtubeId" TEXT;
-- A video is either a stored file or a YouTube video, never both and never neither.
ALTER TABLE "MaterialVersion" ADD CONSTRAINT version_one_source CHECK (("storageKey" IS NULL) <> ("youtubeId" IS NULL));
