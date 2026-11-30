-- Daily aggregate only: no request, customer, browser or shipping payload.
CREATE TYPE "CheckoutShippingQuoteResult" AS ENUM ('WITH_OPTIONS', 'NO_OPTIONS', 'ERROR');

CREATE TABLE "CheckoutShippingQuoteDailyMetric" (
    "day" DATE NOT NULL,
    "result" "CheckoutShippingQuoteResult" NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CheckoutShippingQuoteDailyMetric_pkey" PRIMARY KEY ("day", "result"),
    CONSTRAINT "CheckoutShippingQuoteDailyMetric_count_nonnegative" CHECK ("count" >= 0)
);
