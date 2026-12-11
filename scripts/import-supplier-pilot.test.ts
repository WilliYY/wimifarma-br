import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { resolveSupplierOffer, toSaleProduct, type CommerceProduct, type SupplierCommerceOffer } from "../src/features/supplier-catalog/commerce";

const ean = "07896004708539";
const bundled = build({ entryPoints: ["scripts/import-supplier-pilot.ts"], bundle: true, write: false,
  platform: "node", format: "cjs", packages: "external",
  plugins: [{ name: "synthetic-supplier-import", setup(builder) {
    builder.onResolve({ filter: /lib\/prisma$|^node:fs\/promises$|^dotenv\/config$/ }, args =>
      args.path !== "node:fs/promises" || args.importer.endsWith("import-supplier-pilot.ts") ? { path: args.path, namespace: "fixture" } : undefined);
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path.endsWith("prisma")
      ? "export const getPrisma=()=>fixture.db;" : args.path === "node:fs/promises"
        ? "export const readFile=async()=>JSON.stringify(fixture.manifest);" : "" }));
  } }] });

async function run(apply = true, alternative: "DM" | "PROFARMA" = "DM") {
  const now = Date.now();
  let product: (CommerceProduct & { id: string }) | undefined;
  const offers: SupplierCommerceOffer[] = [];
  const audits: unknown[] = [];
  const manifest = { products: [{ ean: "7896004708539", name: "Produto sintético", slug: "produto-sintetico",
    brand: "Teste", category: "Medicamentos", activeIngredients: ["Sintético"],
    description: "Descrição sintética de apresentação para testes internos sem promessa clínica ou associação com catálogo real.",
    requiresPrescription: true, prescriptionType: "ORDINARY",
    offers: [5000, 6000].map((unitCostCents, index) => ({ supplier: index ? alternative : "ANB", externalCode: `synthetic-${index}`,
      unitCostCents, substitutionTaxCents: 0, retailCeilingCents: 15000, available: true, stockQuantity: 5,
      observedAt: new Date(now - 1000).toISOString(), validUntil: new Date(now + 60_000).toISOString() })) }] };
  const tx = { $queryRaw: async () => [], user: { findFirst: async () => ({ id: "synthetic-admin" }) },
    product: { findMany: async () => [], create: async ({ data }: { data: CommerceProduct }) => {
      product = { ...data, id: "synthetic", supplierOffers: offers }; return product;
    } }, supplierCatalogOffer: { create: async ({ data }: { data: SupplierCommerceOffer }) => {
      offers.push({ ...data, id: `offer-${offers.length}`, reservedQuantity: 0, committedQuantity: 0 });
    } }, auditLog: { create: async (data: unknown) => { audits.push(data); } } };
  const fixture = { manifest, db: { $transaction: async (callback: (transaction: typeof tx) => unknown) => callback(tx), $disconnect: async () => {} } };
  const fakeProcess = { argv: ["node", "script", "--file", "synthetic.json", "--actor-id", "synthetic-admin", ...(apply ? ["--apply"] : [])], exitCode: 0 };
  const errors: unknown[] = [];
  const loaded = { exports: {} };
  await vm.runInNewContext((await bundled).outputFiles[0].text, { module: loaded, exports: loaded.exports,
    require: createRequire(import.meta.url), fixture, process: fakeProcess, console: { log() {}, error: (error: unknown) => errors.push(error) }, Buffer, URL });
  assert.equal(fakeProcess.exitCode, 0, errors.join("\n"));
  return { product, offers, audits, now };
}

test("nova inclusão persiste a base do menor custo elegível junto do preço", async () => {
  const { product, offers, audits, now } = await run();
  assert.ok(product);
  assert.deepEqual(JSON.parse(JSON.stringify(product)).supplierPricingBasis, { ean, unitCostCents: 5000 });
  assert.equal(product.price, "80.00");
  assert.equal(offers.length, 2);
  assert.equal(audits.length, 1);
  assert.equal(toSaleProduct(product, now).price, "80.00");
});

test("troca para oferta menor e vencimento mantêm base; markup manual recalcula e teto continua obrigatório", async () => {
  const { product, offers, now } = await run(true, "PROFARMA");
  assert.ok(product);
  offers[0].available = false;
  offers[1].unitCostCents = 4000;
  assert.equal(resolveSupplierOffer(product, 1, now)?.supplier, "PROFARMA");
  assert.equal(toSaleProduct(product, now).price, "80.00");
  const afterExpiry = now + 60_001;
  assert.equal(toSaleProduct(product, afterExpiry).price, "80.00");
  product.supplierMarkupBps = 2000;
  assert.equal(toSaleProduct(product, afterExpiry).price, "60.00");
  offers[1].retailCeilingCents = 5999;
  assert.equal(resolveSupplierOffer({ ...product, supplierDemandAllowed: true }, 1, afterExpiry), null);
  assert.equal(toSaleProduct(product, afterExpiry).availableForPurchase, false);
});

test("prévia não cria produto, oferta ou auditoria", async () => {
  const result = await run(false);
  assert.equal(result.product, undefined);
  assert.equal(result.offers.length, 0);
  assert.equal(result.audits.length, 0);
});
