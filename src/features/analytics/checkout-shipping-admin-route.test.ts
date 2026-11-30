import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";
import { NextResponse } from "next/server";

const bundle = build({ entryPoints: ["src/app/api/admin/fretes/cotacoes/resumo/route.ts"], bundle: true, write: false, platform: "node", format: "cjs", packages: "external", plugins: [{ name: "quote-summary-access", setup(builder) {
  builder.onResolve({ filter: /lib\/prisma$|features\/auth\/permissions$/ }, args => ({ path: args.path, namespace: "fixture" }));
  builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path.endsWith("prisma")
    ? "export const getPrisma=globalThis.fixture.database;"
    : 'export const adminRoutePermissions={"/admin/fretes":["ADMIN"]};export const requireApiRole=globalThis.fixture.guard;' }));
} }] });

async function fixture(role: string | null = "ADMIN", failure = false) {
  const calls: string[] = [], queries: unknown[] = [];
  const loaded = { exports: {} as { GET(request: Request): Promise<Response> } };
  vm.runInNewContext((await bundle).outputFiles[0].text, { module: loaded, exports: loaded.exports, require: createRequire(import.meta.url), Date, Intl, URL, fixture: {
    guard: async (roles: string[]) => {
      calls.push("guard");
      return roles.includes(role ?? "") ? { session: { role } } : { response: NextResponse.json({ error: "Não autorizado." }, { status: role ? 403 : 401 }) };
    },
    database: () => { calls.push("database"); return { checkoutShippingQuoteDailyMetric: { findMany: async (args: unknown) => { queries.push(args); if (failure) throw new Error("private-database-sentinel"); return []; } } }; },
  } });
  return { get: (query = "") => loaded.exports.GET(new Request(`https://store.example.invalid/api/admin/fretes/cotacoes/resumo${query}`)), calls, queries };
}

test("only ADMIN reads the bounded aggregate after authorization, with private no-store", async () => {
  for (const role of [null, "CUSTOMER", "STAFF", "MANAGER"]) {
    const f = await fixture(role);
    const response = await f.get();
    assert.equal(response.status, role ? 403 : 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(f.calls, ["guard"]);
  }
  const f = await fixture();
  const response = await f.get("?days=31");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(f.calls, ["guard", "database"]);
  const body = await response.json();
  assert.deepEqual(Object.keys(body.data).sort(), ["days", "timeZone", "totals"]);
  assert.equal(body.data.days.length, 31);
  assert.deepEqual(body.data.totals, { withOptions: 0, noOptions: 0, error: 0 });
  assert.equal((f.queries[0] as { take: number }).take, 93);
});

test("invalid summary periods are rejected before the database and failures return generic 503", async () => {
  for (const query of ["?days=0", "?days=32", "?days=1.5", "?days=999999999999", "?days=1&days=2"]) {
    const f = await fixture();
    const response = await f.get(query);
    assert.equal(response.status, 422);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(f.calls, ["guard"]);
  }
  const f = await fixture("ADMIN", true);
  const response = await f.get();
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const body = await response.text();
  assert.equal(body.includes("private-"), false);
  assert.equal(body.includes("totals"), false);
});
