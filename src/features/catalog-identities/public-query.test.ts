import assert from "node:assert/strict";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";
import { build } from "esbuild";
import type { PublicCatalogIdentity, PublicCatalogIdentityDetail } from "./types";

const record = {
  gtinCanonical: "07891234567895", ean: "7891234567895", name: "Sabonete sintético 90 g",
  categoryName: "Higiene", categorySlug: "higiene", identitySha256: "a".repeat(64),
  publicState: "PUBLIC", regulatoryStatus: "NON_MEDICINE", reviewIdentitySha256: "a".repeat(64),
  reviewedAt: new Date("2026-11-01T12:00:00Z"), reviewedBy: "admin-synthetic",
  reviewEvidence: "Synthetic manufacturer checked presentation", suppressedAt: null,
  sourceRecord: { supplier: "SANTA_CRUZ", privateCost: 123 }, sourceFileSha256: "b".repeat(64),
};

test("detail projects only Santa Cruz contact mode; list and private boundaries stay unchanged", async () => {
  const fixture = { row: { ...record, whatsappAvailabilityNotice: true }, queries: [] as string[] };
  const mocks: Record<string, string> = {
    "@/generated/prisma/client": `export const Prisma={empty:{sql:""},sql:(parts,...values)=>({sql:parts.map((part,i)=>part+(values[i]?.sql??"?")).join("")})};`,
    "@/lib/prisma": `export const getPrisma=()=>({$queryRaw:async query=>{fixture.queries.push(query.sql);return [fixture.row];}});`,
  };
  const bundle = await build({
    entryPoints: ["src/features/catalog-identities/public-query.ts"], bundle: true, write: false,
    platform: "node", format: "cjs", packages: "external",
    plugins: [{ name: "public-query-fixture", setup(builder) {
      builder.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: "fixture" } : undefined);
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: mocks[args.path], loader: "js" }));
    } }],
  });
  const loaded = { exports: {} as {
    getPublicCatalogIdentityByGtin(input: unknown): Promise<PublicCatalogIdentityDetail | null>;
    getPublicCatalogIdentities(): Promise<PublicCatalogIdentity[]>;
  } };
  vm.runInNewContext(bundle.outputFiles[0].text, { module: loaded, exports: loaded.exports, require: createRequire(import.meta.url), fixture });
  for (const supplier of ["SANTA_CRUZ", "Santa Cruz", "ANB", "DM", "", "SANTA_CRUZ "]) {
    fixture.row = { ...record, sourceRecord: { ...record.sourceRecord, supplier }, whatsappAvailabilityNotice: ["SANTA_CRUZ", "Santa Cruz"].includes(supplier) };
    const detail = await loaded.exports.getPublicCatalogIdentityByGtin(record.ean);
    assert.equal(detail?.whatsappAvailabilityNotice, ["SANTA_CRUZ", "Santa Cruz"].includes(supplier));
    assert.deepEqual(Object.keys(detail!).sort(), ["kind", "id", "gtinCanonical", "ean", "name", "categoryName", "categorySlug", "href", "whatsappAvailabilityNotice"].sort());
    assert.doesNotMatch(JSON.stringify(detail), /sourceRecord|supplier|privateCost|sourceFileSha256|SANTA_CRUZ|Santa Cruz/);
    assert.match(fixture.queries.at(-1)!, /COALESCE\(c."sourceRecord"->>'supplier' IN \('SANTA_CRUZ', 'Santa Cruz'\), false\) AS "whatsappAvailabilityNotice"/);
  }
  const list = await loaded.exports.getPublicCatalogIdentities();
  assert.equal(Object.hasOwn(list[0], "whatsappAvailabilityNotice"), false);
  assert.doesNotMatch(fixture.queries.at(-1)!, /sourceRecord|whatsappAvailabilityNotice/);
  for (const patch of [{ publicState: "PRIVATE" }, { publicState: "SUPPRESSED" }, { regulatoryStatus: "UNKNOWN" }, { suppressedAt: new Date() }, { reviewIdentitySha256: "c".repeat(64) }]) {
    Object.assign(fixture.row, record, { whatsappAvailabilityNotice: true }, patch);
    assert.equal(await loaded.exports.getPublicCatalogIdentityByGtin(record.ean), null);
  }
  const calls = fixture.queries.length;
  assert.equal(await loaded.exports.getPublicCatalogIdentityByGtin("invalid"), null);
  assert.equal(fixture.queries.length, calls);
});
