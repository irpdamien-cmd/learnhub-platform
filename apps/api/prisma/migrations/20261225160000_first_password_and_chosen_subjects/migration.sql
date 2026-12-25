-- An account made with a first password must choose its own at the first sign-in.
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;

-- A student may take only some subjects of the course, for example to repeat one. Empty means all of them.
ALTER TABLE "Student" ADD COLUMN "subjectIds" UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE "Application" ADD COLUMN "subjectIds" UUID[] NOT NULL DEFAULT '{}';
