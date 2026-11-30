export const CHECKOUT_QUOTE_TIME_ZONE = "America/Sao_Paulo";
export const CHECKOUT_QUOTE_MAX_SUMMARY_DAYS = 31;
export type CheckoutQuoteResult = "WITH_OPTIONS" | "NO_OPTIONS" | "ERROR";

type MetricTransaction = {
  $queryRaw: (sql: TemplateStringsArray) => PromiseLike<unknown>;
  checkoutShippingQuoteDailyMetric: {
    upsert: (args: {
      where: { day_result: { day: Date; result: CheckoutQuoteResult } };
      create: { day: Date; result: CheckoutQuoteResult; count: number };
      update: { count: { increment: number } };
    }) => PromiseLike<unknown>;
  };
};
type MetricWriter = {
  $transaction: (write: (tx: MetricTransaction) => Promise<void>, limits: { maxWait: number; timeout: number }) => PromiseLike<unknown>;
};
type MetricReader = {
  checkoutShippingQuoteDailyMetric: {
    findMany: (args: {
      where: { day: { gte: Date; lte: Date } };
      select: { day: true; result: true; count: true };
      orderBy: [{ day: "asc" }, { result: "asc" }];
      take: number;
    }) => PromiseLike<{ day: Date; result: CheckoutQuoteResult; count: number }[]>;
  };
};

export function acceptsCheckoutQuoteMetrics(headers: Headers, environment = process.env.NODE_ENV) {
  return environment === "production" && headers.get("DNT")?.trim() !== "1" && headers.get("Sec-GPC")?.trim() !== "1";
}

/** A date-only key: the quote's start day in Brasilia, represented at UTC midnight. */
export function checkoutQuoteMetricDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: CHECKOUT_QUOTE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find(value => value.type === type)!.value;
  return new Date(`${part("year")}-${part("month")}-${part("day")}T00:00:00.000Z`);
}

export async function recordCheckoutQuoteMetric(database: MetricWriter, day: Date, result: CheckoutQuoteResult) {
  if (!["WITH_OPTIONS", "NO_OPTIONS", "ERROR"].includes(result) || !Number.isFinite(day.getTime()) || day.toISOString().slice(11) !== "00:00:00.000Z") {
    throw new Error("Invalid checkout quote metric.");
  }
  await database.$transaction(async tx => {
    await tx.$queryRaw`SELECT set_config('lock_timeout', '150ms', true), set_config('statement_timeout', '250ms', true)`;
    await tx.checkoutShippingQuoteDailyMetric.upsert({
      where: { day_result: { day, result } },
      create: { day, result, count: 1 },
      update: { count: { increment: 1 } },
    });
  }, { maxWait: 150, timeout: 500 });
}

export function parseCheckoutQuoteSummaryDays(query: URLSearchParams) {
  const values = query.getAll("days");
  if (!values.length) return 7;
  const days = Number(values[0]);
  if (values.length !== 1 || !/^[1-9]\d?$/.test(values[0]) || !Number.isInteger(days) || days > CHECKOUT_QUOTE_MAX_SUMMARY_DAYS) {
    throw new Error("Invalid checkout quote summary period.");
  }
  return days;
}

export async function getCheckoutQuoteSummary(database: MetricReader, days: number, now = new Date()) {
  if (!Number.isInteger(days) || days < 1 || days > CHECKOUT_QUOTE_MAX_SUMMARY_DAYS) throw new Error("Invalid checkout quote summary period.");
  const lastDay = checkoutQuoteMetricDay(now);
  const firstDay = new Date(lastDay.getTime() - (days - 1) * 86_400_000);
  const rows = await database.checkoutShippingQuoteDailyMetric.findMany({
    where: { day: { gte: firstDay, lte: lastDay } },
    select: { day: true, result: true, count: true },
    orderBy: [{ day: "asc" }, { result: "asc" }],
    take: days * 3,
  });
  const entries = Array.from({ length: days }, (_, index) => ({ day: new Date(firstDay.getTime() + index * 86_400_000).toISOString().slice(0, 10), withOptions: 0, noOptions: 0, error: 0 }));
  const resultKeys = { WITH_OPTIONS: "withOptions", NO_OPTIONS: "noOptions", ERROR: "error" } as const;
  for (const row of rows) {
    const entry = entries.find(value => value.day === row.day.toISOString().slice(0, 10));
    if (!entry || !Number.isInteger(row.count) || row.count < 0 || row.count > 2_147_483_647 || !Object.hasOwn(resultKeys, row.result)) throw new Error("Invalid stored checkout quote metric.");
    entry[resultKeys[row.result]] = row.count;
  }
  const totals = entries.reduce((total, entry) => ({ withOptions: total.withOptions + entry.withOptions, noOptions: total.noOptions + entry.noOptions, error: total.error + entry.error }), { withOptions: 0, noOptions: 0, error: 0 });
  return { timeZone: CHECKOUT_QUOTE_TIME_ZONE, days: entries, totals };
}
