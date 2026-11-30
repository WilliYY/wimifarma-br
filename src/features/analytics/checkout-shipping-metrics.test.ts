import assert from "node:assert/strict";
import test from "node:test";
import {
  checkoutQuoteMetricDay, acceptsCheckoutQuoteMetrics, recordCheckoutQuoteMetric,
  getCheckoutQuoteSummary, parseCheckoutQuoteSummaryDays,
} from "./checkout-shipping-metrics";

test("quote metrics use the request day in Brasilia, including the UTC midnight boundary", () => {
  assert.equal(checkoutQuoteMetricDay(new Date("2026-12-01T02:59:59Z")).toISOString(), "2026-11-30T00:00:00.000Z");
  assert.equal(checkoutQuoteMetricDay(new Date("2026-12-01T03:00:00Z")).toISOString(), "2026-12-01T00:00:00.000Z");
});

test("production-only metrics honor DNT and Global Privacy Control without reading identity", () => {
  assert.equal(acceptsCheckoutQuoteMetrics(new Headers(), "production"), true);
  for (const environment of ["test", "development"] as const) assert.equal(acceptsCheckoutQuoteMetrics(new Headers(), environment), false);
  for (const name of ["DNT", "Sec-GPC"]) {
    assert.equal(acceptsCheckoutQuoteMetrics(new Headers({ [name]: "1" }), "production"), false);
    assert.equal(acceptsCheckoutQuoteMetrics(new Headers({ [name]: "0" }), "production"), true);
  }
});

test("the counter reads only DNT and Sec-GPC; test traffic reads no headers", () => {
  const reads: string[] = [];
  const headers = { get: (name: string) => { reads.push(name); return null; } } as Headers;
  assert.equal(acceptsCheckoutQuoteMetrics(headers, "production"), true);
  assert.deepEqual(reads, ["DNT", "Sec-GPC"]);
  reads.length = 0;
  assert.equal(acceptsCheckoutQuoteMetrics(headers, "test"), false);
  assert.deepEqual(reads, []);
});

test("write is an atomic aggregate increment with only a day, bounded result and count", async () => {
  const calls: unknown[] = [];
  const config: unknown[] = [];
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray) => { config.push(sql[0]); },
    checkoutShippingQuoteDailyMetric: { upsert: async (args: unknown) => { calls.push(args); } },
  };
  const database = { $transaction: async (write: (client: typeof tx) => Promise<void>, limits: unknown) => {
    config.push(limits);
    await write(tx);
  } };
  const day = new Date("2026-11-30T00:00:00Z");
  for (const result of ["WITH_OPTIONS", "NO_OPTIONS", "ERROR"] as const) {
    await recordCheckoutQuoteMetric(database, day, result);
    assert.deepEqual(calls.at(-1), { where: { day_result: { day, result } }, create: { day, result, count: 1 }, update: { count: { increment: 1 } } });
  }
  await assert.rejects(recordCheckoutQuoteMetric(database, day, "postal-code-sentinel" as "ERROR"));
  await assert.rejects(recordCheckoutQuoteMetric(database, new Date("invalid"), "ERROR"));
  assert.equal(calls.length, 3);
  assert.deepEqual(config, Array.from({ length: 3 }, () => [
    { maxWait: 150, timeout: 500 },
    "SELECT set_config('lock_timeout', '150ms', true), set_config('statement_timeout', '250ms', true)",
  ]).flat());
});

test("summary bounds the query to at most 31 days and 93 aggregate rows; no customer fields", async () => {
  assert.equal(parseCheckoutQuoteSummaryDays(new URLSearchParams()), 7);
  assert.equal(parseCheckoutQuoteSummaryDays(new URLSearchParams("days=31")), 31);
  for (const query of ["days=0", "days=32", "days=-1", "days=1.5", "days=1e2", "days=", "days=1&days=2"]) {
    assert.throws(() => parseCheckoutQuoteSummaryDays(new URLSearchParams(query)));
  }
  let query: unknown;
  const database = { checkoutShippingQuoteDailyMetric: { findMany: async (args: unknown) => {
    query = args;
    return [{ day: new Date("2026-11-30T00:00:00Z"), result: "WITH_OPTIONS" as const, count: 4 }, { day: new Date("2026-11-30T00:00:00Z"), result: "ERROR" as const, count: 2 }];
  } } };
  const summary = await getCheckoutQuoteSummary(database, 2, new Date("2026-12-01T02:00:00Z"));
  assert.deepEqual(query, { where: { day: { gte: new Date("2026-11-29T00:00:00Z"), lte: new Date("2026-11-30T00:00:00Z") } }, select: { day: true, result: true, count: true }, orderBy: [{ day: "asc" }, { result: "asc" }], take: 6 });
  assert.deepEqual(summary, { timeZone: "America/Sao_Paulo", days: [
    { day: "2026-11-29", withOptions: 0, noOptions: 0, error: 0 },
    { day: "2026-11-30", withOptions: 4, noOptions: 0, error: 2 },
  ], totals: { withOptions: 4, noOptions: 0, error: 2 } });
  await assert.rejects(getCheckoutQuoteSummary(database, 32));
});

test("database failures propagate to the caller and never fabricate an empty measured period", async () => {
  const failure = async () => { throw new Error("private-database-detail"); };
  await assert.rejects(recordCheckoutQuoteMetric({ $transaction: failure }, new Date("2026-11-30T00:00:00Z"), "ERROR"));
  await assert.rejects(getCheckoutQuoteSummary({ checkoutShippingQuoteDailyMetric: { findMany: failure } }, 7));
});
