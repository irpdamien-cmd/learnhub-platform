-- Payment lines and signatures stay append-only. The one exception: while LearnHub removes its
-- demonstration students (accounts ending in @demo.learnhub.test), their own lines may go with them.
CREATE FUNCTION is_demo_user(uid UUID) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM "User" WHERE id = uid AND role = 'STUDENT' AND email LIKE '%@demo.learnhub.test')
$$;

CREATE FUNCTION forbid_change_except_demo() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner UUID;
BEGIN
  IF current_setting('learnhub.removing_demo', true) = 'on' THEN
    IF TG_TABLE_NAME = 'LedgerEntry' THEN
      SELECT "userId" INTO owner FROM "Student" WHERE id = OLD."studentId";
    ELSIF TG_TABLE_NAME = 'AgreementSignature' THEN
      owner := OLD."userId";
    END IF;
    IF owner IS NOT NULL AND is_demo_user(owner) THEN
      RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END $$;

DROP TRIGGER ledger_append_only ON "LedgerEntry";
CREATE TRIGGER ledger_append_only BEFORE UPDATE OR DELETE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION forbid_change_except_demo();
DROP TRIGGER signature_append_only ON "AgreementSignature";
CREATE TRIGGER signature_append_only BEFORE UPDATE OR DELETE ON "AgreementSignature" FOR EACH ROW EXECUTE FUNCTION forbid_change_except_demo();
