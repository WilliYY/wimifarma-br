import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";
import { NextRequest, type NextResponse } from "next/server";
import { signVisitorId } from "./visitor-identity";

type Preference = { id: string; city: string; state: string; analytics: boolean; alertGrant: string | null; revision: string; expiresAt: Date };
type Filter = { id?: string; alertGrant?: string; expiresAt?: { gt: Date } };
const origin = "https://wimifarma.invalid";
const secret = "synthetic-secret-for-location-tests";
const cookieName = "wimi-location";
const bundle = build({
  entryPoints: ["src/app/api/visitas/localizacao/route.ts", "src/features/analytics/visitor-location.ts"],
  outdir: "fixtures", bundle: true, write: false, platform: "node", format: "cjs", packages: "external",
  plugins: [{ name: "location-fixture", setup(builder) {
    builder.onResolve({ filter: /lib\/prisma$|orders\/postal-code$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /lib\/prisma$/, namespace: "fixture" }, () => ({ contents: "export const getPrisma = () => globalThis.fixture.db;" }));
    builder.onLoad({ filter: /orders\/postal-code$/, namespace: "fixture" }, () => ({
      contents: "export const lookupPostalCode = globalThis.fixture.lookup; export class PostalCodeError extends Error {}",
    }));
  } }],
});

async function fixture() {
  const files = (await bundle).outputFiles;
  const rows = new Map<string, Preference>();
  const lookups: string[] = [];
  let onLookup = async () => {};
  const db = { visitorLocationPreference: {
    async create({ data }: { data: Preference }) { rows.set(data.id, data); },
    async findUnique({ where }: { where: { id: string } }) { return rows.get(where.id) ?? null; },
    async updateMany({ where, data }: { where: { id: string; revision: string }; data: Omit<Preference, "id"> }) {
      if (rows.get(where.id)?.revision !== where.revision) return { count: 0 };
      rows.set(where.id, { ...data, id: where.id });
      return { count: 1 };
    },
    async deleteMany({ where }: { where: { id: string } }) { rows.delete(where.id); },
    async findFirst({ where }: { where: Filter }) {
      return [...rows.values()].find(row => (where.id === undefined || row.id === where.id) &&
        (where.alertGrant === undefined || row.alertGrant === where.alertGrant) &&
        (!where.expiresAt || row.expiresAt.getTime() > where.expiresAt.gt.getTime())) ?? null;
    },
    async groupBy() {
      return [{city: "Curitiba", state: "PR", _count: {id: 5}}, {city: "Ivaté", state: "PR", _count: {id: 2}}];
    },
  } };
  function load<T>(filename: string) {
    const compiled = files.find(file => file.path.endsWith(`/${filename}.js`) || file.path.endsWith(`\\${filename}.js`));
    assert.ok(compiled);
    const compiledModule = { exports: {} as T };
    vm.runInNewContext(compiled.text, {
      module: compiledModule, exports: compiledModule.exports, require: createRequire(import.meta.url),
      process: { env: { AUTH_URL: origin, AUTH_SECRET: secret } }, Buffer, URL, Date, TextDecoder, setTimeout, clearTimeout,
      fixture: { db, lookup: async (postalCode: string) => {
        lookups.push(postalCode);
        await onLookup();
        return { city: "Ivaté", state: "PR", street: "Dado sintético", neighborhood: "Dado sintético" };
      } },
    });
    return compiledModule.exports;
  }
  const routes = load<Record<"GET" | "POST" | "DELETE", (request: NextRequest) => Promise<NextResponse>>>("route");
  const helper = load<typeof import("./visitor-location")>("visitor-location");
  function request(method: "GET" | "POST" | "DELETE", body?: unknown, cookie?: string, site = origin) {
    return routes[method](new NextRequest(origin + "/api/visitas/localizacao", {
      method, headers: { origin: site, "content-type": "application/json", ...(cookie ? { cookie: `${cookieName}=${cookie}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }));
  }
  return { rows, lookups, request, helper, db, interceptLookup(fn: () => Promise<void>) { onLookup = fn; } };
}

test("only an explicit same-origin choice can trigger the postal lookup", async () => {
  const f = await fixture();
  const choice = { postalCode: "87525-000", analytics: true, cartAlert: false };
  assert.equal((await f.request("POST", choice, undefined, "https://external.invalid")).status, 403);
  assert.equal((await f.request("POST", { ...choice, coordinates: [12, 24] })).status, 422);
  assert.equal((await f.request("POST", { ...choice, analytics: false })).status, 422);
  assert.equal(f.lookups.length, 0);
  assert.equal(f.rows.size, 0);
  assert.equal((await f.request("GET")).status, 200);
});

test("persists only municipality with two independent permissions and rejects a visitor cookie from another purpose", async () => {
  const f = await fixture();
  const choice = { postalCode: "87525-000", analytics: true, cartAlert: false };
  const result = await f.request("POST", choice);
  assert.equal(result.status, 200);
  const token = result.cookies.get(cookieName)?.value;
  assert.ok(token);
  assert.match(result.headers.get("set-cookie") ?? "", /HttpOnly/i);
  assert.match(result.headers.get("set-cookie") ?? "", /Max-Age=2592000/i);
  const [row] = f.rows.values();
  assert.equal(row.alertGrant, null);
  assert.equal(row.analytics, true);
  assert.deepEqual(Object.keys(row).sort(), ["alertGrant", "analytics", "city", "expiresAt", "id", "revision", "state"]);
  const alternate = signVisitorId(row.id, secret);
  assert.deepEqual(await (await f.request("GET", undefined, alternate)).json(), { data: null });
  assert.equal((await f.request("POST", { analytics: false, cartAlert: true }, token)).status, 200);
  assert.equal(f.rows.size, 1);
  assert.equal(f.lookups.length, 1);
  assert.equal(f.rows.get(row.id)?.analytics, false);
  assert.ok(f.rows.get(row.id)?.alertGrant);
});

test("a POST still resolving the CEP cannot recreate a preference revoked in another tab", async () => {
  const f = await fixture();
  const choice = { postalCode: "87525000", analytics: true, cartAlert: true };
  const result = await f.request("POST", choice);
  const token = result.cookies.get(cookieName)?.value;
  assert.ok(token);
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  f.interceptLookup(() => { started.resolve(); return resume.promise; });
  const delayed = f.request("POST", choice, token);
  await started.promise;
  assert.equal((await f.request("DELETE", undefined, token)).status, 204);
  resume.resolve();
  assert.equal((await delayed).status, 409);
  assert.equal(f.rows.size, 0);
});

test("revocation and expiry remove location from pending alerts, including after a fresh opt-in", async () => {
  const f = await fixture();
  const choice = { postalCode: "87525000", analytics: false, cartAlert: true };
  const result = await f.request("POST", choice);
  const token = result.cookies.get(cookieName)?.value;
  const [row] = f.rows.values();
  assert.ok(token && row.alertGrant);
  const db = f.db as unknown as Parameters<typeof f.helper.cartAlertWithLocation>[0];
  const message = 'Carrinho de teste';
  assert.match(await f.helper.cartAlertWithLocation(db, message, row.alertGrant), /Ivaté\/PR$/);
  row.expiresAt = new Date(0);
  assert.equal(await f.helper.cartAlertWithLocation(db, message, row.alertGrant), message);
  assert.equal((await f.request("DELETE", undefined, token)).status, 204);
  assert.equal(f.rows.size, 0);
  await f.request("POST", choice);
  assert.equal(await f.helper.cartAlertWithLocation(db, message, row.alertGrant), message);
});
