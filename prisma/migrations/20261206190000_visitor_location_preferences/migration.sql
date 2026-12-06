CREATE TABLE "VisitorLocationPreference" (
    "id" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "analytics" BOOLEAN NOT NULL,
    "alertGrant" TEXT,
    "revision" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VisitorLocationPreference_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VisitorLocationPreference_alertGrant_key" ON "VisitorLocationPreference"("alertGrant");
CREATE INDEX "VisitorLocationPreference_expiresAt_idx" ON "VisitorLocationPreference"("expiresAt");

ALTER TABLE "MiaubyEvent" ADD COLUMN "locationAlertGrant" TEXT;
