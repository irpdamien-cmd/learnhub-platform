-- CreateEnum
CREATE TYPE "Audience" AS ENUM ('STUDENT', 'TEACHER', 'STAFF');

-- CreateEnum
CREATE TYPE "OfficeDocumentKind" AS ENUM ('POLICY', 'PROCEDURE', 'TEMPLATE', 'CONTRACT', 'OTHER');

-- CreateEnum
CREATE TYPE "CertificateKind" AS ENUM ('YEAR', 'COURSE');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "photoKey" TEXT,
ADD COLUMN     "photoMime" TEXT;

-- CreateTable
CREATE TABLE "Agreement" (
    "id" UUID NOT NULL,
    "audience" "Audience" NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Agreement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgreementSignature" (
    "id" UUID NOT NULL,
    "agreementId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "ip" TEXT,
    "signedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgreementSignature_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficeDocument" (
    "id" UUID NOT NULL,
    "kind" "OfficeDocumentKind" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "forStaff" BOOLEAN NOT NULL DEFAULT true,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "fileName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedById" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfficeDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficeDocumentShare" (
    "documentId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sharedById" UUID NOT NULL,
    "sharedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfficeDocumentShare_pkey" PRIMARY KEY ("documentId","userId")
);

-- CreateTable
CREATE TABLE "Certificate" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "studentId" UUID NOT NULL,
    "kind" "CertificateKind" NOT NULL,
    "data" JSONB NOT NULL,
    "issuedById" UUID NOT NULL,
    "issuedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMPTZ,
    "withdrawNote" TEXT,

    CONSTRAINT "Certificate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficeClass" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "note" TEXT,
    "startsAt" TIMESTAMPTZ NOT NULL,
    "endsAt" TIMESTAMPTZ NOT NULL,
    "cancelledAt" TIMESTAMPTZ,
    "createdById" UUID NOT NULL,

    CONSTRAINT "OfficeClass_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficeAttendance" (
    "officeClassId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "recordedById" UUID NOT NULL,
    "recordedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfficeAttendance_pkey" PRIMARY KEY ("officeClassId","studentId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Agreement_audience_version_key" ON "Agreement"("audience", "version");

-- CreateIndex
CREATE INDEX "AgreementSignature_userId_idx" ON "AgreementSignature"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AgreementSignature_agreementId_userId_key" ON "AgreementSignature"("agreementId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "OfficeDocument_storageKey_key" ON "OfficeDocument"("storageKey");

-- CreateIndex
CREATE INDEX "OfficeDocument_archived_kind_idx" ON "OfficeDocument"("archived", "kind");

-- CreateIndex
CREATE INDEX "OfficeDocumentShare_userId_idx" ON "OfficeDocumentShare"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Certificate_number_key" ON "Certificate"("number");

-- CreateIndex
CREATE INDEX "Certificate_studentId_idx" ON "Certificate"("studentId");

-- CreateIndex
CREATE INDEX "OfficeClass_schoolId_startsAt_idx" ON "OfficeClass"("schoolId", "startsAt");

-- CreateIndex
CREATE INDEX "OfficeAttendance_studentId_idx" ON "OfficeAttendance"("studentId");

-- AddForeignKey
ALTER TABLE "AgreementSignature" ADD CONSTRAINT "AgreementSignature_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "Agreement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgreementSignature" ADD CONSTRAINT "AgreementSignature_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficeDocumentShare" ADD CONSTRAINT "OfficeDocumentShare_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "OfficeDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficeDocumentShare" ADD CONSTRAINT "OfficeDocumentShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Certificate" ADD CONSTRAINT "Certificate_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficeClass" ADD CONSTRAINT "OfficeClass_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficeAttendance" ADD CONSTRAINT "OfficeAttendance_officeClassId_fkey" FOREIGN KEY ("officeClassId") REFERENCES "OfficeClass"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficeAttendance" ADD CONSTRAINT "OfficeAttendance_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Signed agreements stay exactly as they were.
CREATE TRIGGER agreement_append_only BEFORE UPDATE OR DELETE ON "Agreement" FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER signature_append_only BEFORE UPDATE OR DELETE ON "AgreementSignature" FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- One valid certificate of each kind for the same year or course.
CREATE UNIQUE INDEX certificate_once ON "Certificate" ("studentId", kind, (data ->> 'period')) WHERE "withdrawnAt" IS NULL;
ALTER TABLE "OfficeClass" ADD CONSTRAINT office_class_times CHECK ("startsAt" < "endsAt");
