-- Counts attempts, so limits hold across API processes and restarts.
CREATE TABLE "RateLimit" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("key")
);
