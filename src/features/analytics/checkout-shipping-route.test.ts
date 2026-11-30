import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";
import { NextResponse } from "next/server";

const bundle = build({ entryPoints: ["src/app/api/fretes/cotacao/route.ts"], bundle: true, write: false, platform: "node", format: "cjs", packages: "external", plugins: [{ name: "quote-metric-fixture", setup(builder) {
  builder.onResolve({ filter: /^next\/server$|lib\/prisma$|features\/shipping\/service$/ }, args => ({ path: args.path, namespace: "fixture" }));
  builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path === "next/server"
    ? "export const NextResponse=globalThis.fixture.NextResponse;export const after=globalThis.fixture.after;"
    : args.path.endsWith("prisma") ? "export const getPrisma=globalThis.fixture.database;" : "export const quoteCart=globalThis.fixture.quote;" }));
} }] });

async function fixture({ environment = "production", quoteFailure = false, databaseFailure = false, schedulingFailure = false, options = [{ quoteToken: "signed-synthetic-token", priceCents: 1234 }] } = {}) {
  const writes: unknown[] = [], jobs: (() => Promise<void>)[] = [], warnings: unknown[][] = [], quoteCalls: unknown[][] = [];
  let databaseCalls = 0;
  const loaded = { exports: {} as { POST(request: Request): Promise<Response> } };
  vm.runInNewContext((await bundle).outputFiles[0].text, { module: loaded, exports: loaded.exports, require: createRequire(import.meta.url), Request, Response, Headers, URL, Buffer, TextDecoder, Date, Intl,
    process: { env: { NODE_ENV: environment } }, console: { warn: (...args: unknown[]) => warnings.push(args) }, fixture: {
      NextResponse,
      after: (job: () => Promise<void>) => { if (schedulingFailure) throw new Error("private-scheduling-detail"); jobs.push(job); },
      database: () => {
        databaseCalls++;
        const tx = {
          $queryRaw: async () => undefined,
          checkoutShippingQuoteDailyMetric: { upsert: async (args: unknown) => {
            if (databaseFailure) throw new Error("private-db-detail");
            writes.push(JSON.parse(JSON.stringify(args)));
          } },
        };
        return { $transaction: async (write: (client: typeof tx) => Promise<void>) => write(tx) };
      },
      quote: async (...args: unknown[]) => { quoteCalls.push(args); if (quoteFailure) throw new Error("private-provider-detail"); return options; },
    } });
  const valid = { postalCode: "01001000", items: [{ productId: "synthetic-private-product", quantity: 1, expectedUnitPriceCents: 2000 }] };
  const request = (body: unknown = valid, headers: Record<string, string> = {}) => new Request("https://store.example.invalid/api/fretes/cotacao", { method: "POST", headers: { origin: "https://store.example.invalid", "content-type": "application/json", "X-Wimifarma-Shipping-Benefit": "1", cookie: "private-cookie", referer: "https://store.example.invalid/private-path?private-query", ...headers }, body: JSON.stringify(body) });
  return { post: loaded.exports.POST, request, writes, jobs, warnings, quoteCalls, databaseCalls: () => databaseCalls, flush: async () => { for (const job of jobs.splice(0)) await job(); } };
}

test("quote result is recorded after the response without changing tokens, body or headers", async () => {
  for (const options of [[{ quoteToken: "signed-synthetic-token", priceCents: 1234 }], []]) {
    const f = await fixture({ options });
    const response = await f.post(f.request());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await response.json(), { data: options });
    assert.equal(f.databaseCalls(), 0);
    assert.equal(f.jobs.length, 1);
    await f.flush();
    assert.equal(f.writes.length, 1);
    const write = f.writes[0] as { create: { result: string } };
    assert.equal(write.create.result, options.length ? "WITH_OPTIONS" : "NO_OPTIONS");
    const payload = JSON.stringify(f.writes);
    for (const sentinel of ["01001000", "synthetic-private-product", "private-cookie", "private-path", "private-query", "signed-synthetic-token", "1234"]) assert.equal(payload.includes(sentinel), false, sentinel);
  }
});

test("provider errors count once; database and after failures cannot alter the shipping response or expose details", async () => {
  const f = await fixture({ quoteFailure: true });
  const response = await f.post(f.request());
  assert.equal(response.status, 503);
  assert.equal((await response.text()).includes("private-provider-detail"), false);
  await f.flush();
  assert.equal((f.writes[0] as { create: { result: string } }).create.result, "ERROR");
  for (const options of [{ databaseFailure: true }, { schedulingFailure: true }]) {
    const failed = await fixture(options);
    assert.equal((await failed.post(failed.request())).status, 200);
    await failed.flush();
    assert.equal(failed.writes.length, 0);
    assert.equal(JSON.stringify(failed.warnings).includes("private-"), false);
    assert.equal(failed.warnings.length, 1);
  }
});

test("DNT, GPC, test and development traffic cause no background job or database work", async () => {
  for (const headers of [{ DNT: "1" }, { "Sec-GPC": "1" }] as Record<string, string>[]) {
    const f = await fixture();
    assert.equal((await f.post(f.request(undefined, headers))).status, 200);
    assert.equal(f.jobs.length, 0);
    assert.equal(f.databaseCalls(), 0);
  }
  for (const environment of ["test", "development"]) {
    const f = await fixture({ environment });
    assert.equal((await f.post(f.request())).status, 200);
    assert.equal(f.jobs.length, 0);
  }
});

test("checkout does not queue more than one metric write and admits another after failure", async () => {
  const f = await fixture({ databaseFailure: true });
  assert.equal((await f.post(f.request())).status, 200);
  assert.equal((await f.post(f.request())).status, 200);
  assert.equal(f.quoteCalls.length, 2);
  assert.equal(f.jobs.length, 1);
  await f.flush();
  assert.equal(f.databaseCalls(), 1);
  assert.equal(f.warnings.length, 1);
  assert.equal((await f.post(f.request())).status, 200);
  assert.equal(f.jobs.length, 1);
  await f.flush();
  assert.equal(f.databaseCalls(), 2);
});

test("invalid or rate-limited requests do not enter the measured quote denominator", async () => {
  const f = await fixture();
  for (const [body, headers, status] of [
    [{}, {}, 422], [undefined, { origin: "https://untrusted.example.invalid" }, 403],
    [undefined, { "X-Wimifarma-Shipping-Benefit": "0" }, 409],
    [undefined, { "content-type": "text/plain" }, 415], [{ overflow: "x".repeat(33000) }, {}, 413],
  ] as const) assert.equal((await f.post(f.request(body, headers))).status, status);
  assert.equal(f.jobs.length, 0);
  assert.equal(f.quoteCalls.length, 0);
  for (let index = 0; index < 15; index++) {
    await f.post(f.request(undefined, { "x-real-ip": "synthetic-limited" }));
    await f.flush();
  }
  assert.equal(f.writes.length, 15);
  assert.equal((await f.post(f.request(undefined, { "x-real-ip": "synthetic-limited" }))).status, 429);
  assert.equal(f.jobs.length, 0);
  assert.equal(f.writes.length, 15);
});
