-- Rules the database enforces no matter what the application code does.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Ledger and audit log are append-only.
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END $$;

CREATE TRIGGER ledger_append_only BEFORE UPDATE OR DELETE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER ledger_no_truncate BEFORE TRUNCATE ON "LedgerEntry"
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

ALTER TABLE "LedgerEntry" ADD CONSTRAINT ledger_amount_positive CHECK (amount > 0);
ALTER TABLE "LedgerEntry" ADD CONSTRAINT ledger_reversal_target CHECK ((kind = 'REVERSAL') = ("reversesId" IS NOT NULL));
ALTER TABLE "PaymentClaim" ADD CONSTRAINT claim_amount_positive CHECK (amount > 0);
ALTER TABLE "FeeItem" ADD CONSTRAINT fee_amount_positive CHECK (amount > 0);

-- One mobile money or bank reference can be claimed once; a rejected claim frees it.
CREATE UNIQUE INDEX claim_reference_once ON "PaymentClaim" (channel, upper(reference)) WHERE status <> 'REJECTED';

-- One live price per fee item.
CREATE UNIQUE INDEX fee_item_active ON "FeeItem" ("yearId", "schoolKind", code) WHERE active;
CREATE UNIQUE INDEX one_current_year ON "AcademicYear" (current) WHERE current;

-- No teacher, class or room in two places at once.
ALTER TABLE "Lesson" ADD CONSTRAINT lesson_times CHECK ("startsAt" < "endsAt");
ALTER TABLE "Lesson" ADD CONSTRAINT teacher_not_double_booked
  EXCLUDE USING gist ("teacherId" WITH =, tstzrange("startsAt", "endsAt") WITH &&) WHERE (status <> 'CANCELLED');
ALTER TABLE "Lesson" ADD CONSTRAINT class_not_double_booked
  EXCLUDE USING gist ("classId" WITH =, tstzrange("startsAt", "endsAt") WITH &&) WHERE (status <> 'CANCELLED');
ALTER TABLE "Lesson" ADD CONSTRAINT room_not_double_booked
  EXCLUDE USING gist ("roomId" WITH =, tstzrange("startsAt", "endsAt") WITH &&) WHERE (status <> 'CANCELLED' AND "roomId" IS NOT NULL);

-- One open attempt per student and assessment.
CREATE UNIQUE INDEX one_open_attempt ON "Attempt" ("assessmentId", "studentId") WHERE status = 'IN_PROGRESS';

-- An issued registration number changes only when the API flags an administrator correction.
CREATE FUNCTION protect_registration_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."registrationNumber" IS NOT NULL
     AND NEW."registrationNumber" IS DISTINCT FROM OLD."registrationNumber"
     AND current_setting('learnhub.correct_registration', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'registration number is fixed once issued' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER registration_number_fixed BEFORE UPDATE ON "Student"
  FOR EACH ROW EXECUTE FUNCTION protect_registration_number();

-- Everyone except the Main Administrator must belong to a school, apart from applicants.
ALTER TABLE "User" ADD CONSTRAINT staff_has_school
  CHECK (role IN ('MAIN_ADMIN', 'ACCOUNTANT', 'STUDENT') OR "schoolId" IS NOT NULL);
