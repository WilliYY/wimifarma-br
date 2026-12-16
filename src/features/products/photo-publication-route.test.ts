import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";
import { createRequire } from "node:module";

const version = "2026-10-19T12:00:00.000Z";
const bundles = Promise.all(["src/app/api/produtos/route.ts", "src/app/api/produtos/[id]/route.ts"].map(entry =>
  build({ entryPoints: [entry], bundle: true, write: false, platform: "node", format: "cjs", packages: "external", plugins: [{ name: "photo-fixture", setup(builder) {
    builder.onResolve({ filter: /features\/auth\/auth$|lib\/prisma$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path.endsWith("auth") ? "export const auth=fixture.auth;" : "export const getPrisma=()=>fixture.db;" }));
  } }] })));

async function harness(existing: boolean, withPhoto = false, status = "ACTIVE", role = "ADMIN", identity: { inventorySource?: string; ean?: string } = {}) {
  const product = { id: "synthetic-product", name: "Produto sintético", brand: "Teste", ean: identity.ean ?? "7896181915638", status,
    inventorySource: identity.inventorySource ?? "DISTRIBUTOR", requiresPrescription: false, prescriptionType: "UNREVIEWED", isPopularPharmacy: false,
    catalogClassification: { kind: "UNCLASSIFIED", medicineClass: "UNCLASSIFIED", ethical: false, otc: false },
    cashbackEnabled: false, cashbackRateBps: 200,
    seoTitle: "Título editorial aprovado", seoDescription: "Resumo editorial aprovado.", description: null,
    imageUrl: withPhoto ? "/uploads/products/photo.webp" : null, imageAssetId: withPhoto ? "asset" : null, imageUrls: [],
    price: "10.00", promotionalPrice: null, supplierMarkupBps: 6000, supplierOffers: [], createdAt: new Date(version), updatedAt: new Date(version), shippingProfile: null as unknown };
  const writes: Record<string, unknown>[] = [], audits: unknown[] = [];
  const save = ({ data }: { data: Record<string, unknown> }) => { writes.push(data); Object.assign(product, Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined))); return product; };
  const tx = { $queryRaw: async () => [],
    product: { findFirst: async () => null, findUnique: async () => existing ? product : null,
      create: async (input: { data: Record<string, unknown> }) => save(input), updateMany: async (input: { data: Record<string, unknown> }) => { save(input); return { count: 1 }; }, findUniqueOrThrow: async () => product },
    productImage: { findUnique: async () => ({ id: "asset", url: "/uploads/products/photo.webp" }), findFirst: async () => ({ id: "asset" }),
      findMany: async () => [{ id: "asset", url: "/uploads/products/photo.webp" }, { id: "other", url: "/uploads/products/other.webp" }] },
    auditLog: { findFirst: async () => null, create: async (input: unknown) => { audits.push(input); } },
    orderItem: { findFirst: async () => null },
  };
  const loaded = { exports: {} as { POST(request: Request): Promise<Response>; PATCH(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> } };
  vm.runInNewContext((await bundles)[existing ? 1 : 0].outputFiles[0].text, {
    module: loaded, exports: loaded.exports, require: createRequire(import.meta.url), Request, Response, URL, console,
    TextDecoder, Uint8Array, setTimeout, clearTimeout, fixture: { auth: async () => ({ user: { id: "synthetic-admin", role } }),
      db: { ...tx, $transaction: async (run: (db: typeof tx) => unknown) => run(tx) } },
  });
  return { product, writes, audits, run: (changes: Record<string, unknown>) => {
    const body = { name: product.name, brand: product.brand, ean: product.ean, price: 10, status: "ACTIVE",
      ...(existing ? { expectedUpdatedAt: version } : { inventorySource: product.inventorySource }), ...changes };
    const request = new Request("https://store.example/api/produtos", { method: existing ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return existing ? loaded.exports.PATCH(request, { params: Promise.resolve({ id: product.id }) }) : loaded.exports.POST(request);
  } };
}

test("product API creation keeps distributor draft pending photo and shipping review", async () => {
  const f = await harness(false);
  assert.equal((await f.run({})).status, 422);
  assert.equal(f.writes.length, 0);
  assert.equal((await f.run({ imageAssetId: "asset" })).status, 422);
  assert.equal(f.writes.length, 0);
  assert.equal((await f.run({ imageAssetId: "asset", status: "DRAFT" })).status, 201);
  assert.equal(f.writes.length, 1);
  assert.match(JSON.stringify(f.audits), /imageAssetId/);
});

test("PATCH publica retirada exclusiva somente por ADMIN, com foto e oferta ANB, preservando bloqueio nas edições", async () => {
  for (const scenario of ["valid", "no-opt-in", "manager", "no-photo", "expired", "no-stock", "other-supplier", "assisted", "identity", "held"]) {
    const f = await harness(true, scenario !== "no-photo", "DRAFT", scenario === "manager" ? "MANAGER" : "ADMIN");
    const now = Date.now();
    Object.assign(f.product, { supplierOffers: [{ id: "synthetic-offer", supplier: scenario === "other-supplier" ? "PROFARMA" : "ANB",
      eanNormalized: "07896181915638", unitCostCents: 1000, available: true, stockQuantity: scenario === "no-stock" ? 0 : 10,
      allocationQuantity: 10, reservedQuantity: 0, committedQuantity: 0,
      observedAt: new Date(now - 120_000), validUntil: new Date(now + (scenario === "expired" ? -60_000 : 60_000)) }] });
    if (scenario === "held") f.product.shippingProfile = { notifyOnlyPendingLogistics: true };
    const response = await f.run({ publishPickupOnly: scenario === "no-opt-in" ? undefined : true, photoReviewConfirmed: scenario !== "manager",
      ...(scenario === "assisted" ? { requiresPrescription: true } : {}), ...(scenario === "identity" ? { name: "Outra identidade sintética" } : {}) });
    assert.equal(response.status, scenario === "valid" ? 200 : scenario === "manager" ? 403 : 422, scenario);
    if (scenario !== "valid") { assert.equal(f.writes.length, 0, scenario); continue; }
    assert.match(JSON.stringify(f.product.shippingProfile), /"pickupOnly":true/);
    assert.match(JSON.stringify(f.audits), /pickupOnlyPublication/);
    assert.equal((await f.run({ price: 12 })).status, 200);
    assert.match(JSON.stringify(f.product.shippingProfile), /"pickupOnly":true/);
    assert.equal((await f.run({ shippingProfile: { enabled: false, transportReviewed: false, measurementBasis: "unknown", weightGrams: null,
      widthCm: null, heightCm: null, lengthCm: null, reference: null } })).status, 200);
    assert.match(JSON.stringify(f.product.shippingProfile), /"pickupOnly":true/);
  }
});

test("MANAGER cannot append another product photo while retaining the cover", async () => {
  const f = await harness(true, true, "ACTIVE", "MANAGER");
  assert.equal((await f.run({ imageAssetId: "asset", imageUrls: ["/uploads/products/other.webp"] })).status, 403);
  assert.equal(f.writes.length, 0);
});

test("incidental ADMIN price saves do not approve a photo and identity changes need new selection", async () => {
  const f = await harness(true, true);
  assert.equal((await f.run({ imageAssetId: "asset", price: 12 })).status, 200);
  assert.equal(JSON.stringify(f.audits).includes('photoReview'), false);
  assert.equal((await f.run({ name: "Outra apresentação 30 ml", imageAssetId: "asset" })).status, 403);
  assert.equal((await f.run({ name: "Outra apresentação 30 ml", imageAssetId: "asset", photoReviewConfirmed: true })).status, 422);
  assert.equal((await f.run({ name: "Outra apresentação 30 ml", imageAssetId: "asset", photoReviewConfirmed: true, status: "DRAFT" })).status, 200);
  assert.equal(JSON.stringify(f.audits).includes('photoReview'), true);
});

test("product API prevents photo removal unless drafted, including omitted inventorySource", async () => {
  const f = await harness(true, true);
  assert.equal((await f.run({ imageAssetId: null, imageUrl: null })).status, 422);
  assert.equal(f.writes.length, 0);
  assert.equal((await f.run({ imageAssetId: null, imageUrl: null, status: "DRAFT" })).status, 200);
});

test("product API keeps legacy active price edits and blocks draft activation without a photo", async () => {
  const active = await harness(true);
  assert.equal((await active.run({ price: 12 })).status, 200);
  const draft = await harness(true, false, "DRAFT");
  assert.equal((await draft.run({})).status, 422);
  assert.equal(draft.writes.length, 0);
});

test("PATCH sem status preserva ACTIVE ou DRAFT ao atualizar preço e estoque", async () => {
  for (const status of ["ACTIVE", "DRAFT"]) {
    const f = await harness(true, false, status, "ADMIN", { inventorySource: "PHARMACY" });
    assert.equal((await f.run({ status: undefined, price: 12, stock: 5 })).status, 200);
    assert.equal(f.product.status, status);
    assert.equal(f.writes[0].status, status);
    assert.equal(f.writes[0].price, 12);
    assert.equal(f.writes[0].stock, 5);
  }
});

test("PATCH invalida metadados editoriais ao mudar descrição ou identidade", async () => {
  for (const changes of [{ description: "Nova descrição visível." }, { name: "Outra apresentação 30 mL" }, { name: "PRODUTO SINTÉTICO" }, { brand: "Outra marca" }, { ean: "7896181915546" }]) {
    const f = await harness(true, false, "DRAFT", "ADMIN", { inventorySource: "PHARMACY" });
    assert.equal((await f.run({ ...changes, status: "DRAFT" })).status, 200);
    assert.equal(f.product.seoTitle, null);
    assert.equal(f.product.seoDescription, null);
  }
});

test("PATCH preserva metadados editoriais em alteração comercial e rejeita injeção de overrides", async () => {
  const f = await harness(true, false, "DRAFT", "ADMIN", { inventorySource: "PHARMACY" });
  assert.equal((await f.run({ price: 12, status: "DRAFT", seoTitle: "Injetado", seoDescription: "Injetado" })).status, 200);
  assert.equal(f.product.seoTitle, "Título editorial aprovado");
  assert.equal(f.product.seoDescription, "Resumo editorial aprovado.");
});

test("novo produto físico aceita EAN válido ou ausente e recusa EAN inválido", async () => {
  for (const ean of ["12345", "00000000", "00000000000000"]) {
    const invalid = await harness(false, false, "ACTIVE", "ADMIN", { inventorySource: "PHARMACY" });
    assert.equal((await invalid.run({ ean })).status, 422);
    assert.equal(invalid.writes.length, 0);
  }
  for (const ean of [undefined, "", "7896181915638"]) {
    const valid = await harness(false, false, "ACTIVE", "ADMIN", { inventorySource: "PHARMACY" });
    assert.equal((await valid.run({ ean, status: "DRAFT" })).status, 201);
    assert.equal(valid.writes.length, 1);
  }
});

const reviewedShipping = { enabled: true, transportReviewed: true, measurementBasis: "measured", weightGrams: 250,
  widthCm: 10, heightCm: 8, lengthCm: 15, cargoKinds: ["general"], approvedServiceIds: [1] };

test("API blocks new ACTIVE and approval injection; saved DRAFT can activate after freight review", async () => {
  const fresh = await harness(false, false, "DRAFT", "ADMIN", { inventorySource: "PHARMACY" });
  assert.equal((await fresh.run({ status: "ACTIVE" })).status, 422);
  assert.equal((await fresh.run({ status: "DRAFT", shippingProfile: reviewedShipping })).status, 422);
  assert.equal(fresh.writes.length, 0);
  assert.equal((await fresh.run({ status: undefined })).status, 201);
  assert.equal(fresh.writes[0].status, "DRAFT");
  const pending = await harness(true, true, "DRAFT");
  assert.equal((await pending.run({ photoReviewConfirmed: true })).status, 422);
  assert.equal(pending.writes.length, 0);
  pending.product.shippingProfile = reviewedShipping;
  assert.equal((await pending.run({ photoReviewConfirmed: true })).status, 200);
  assert.equal(pending.writes[0].status, "ACTIVE");
});

test("API activation uses invalidated shipping profile after identity change", async () => {
  const pending = await harness(true, true, "DRAFT");
  pending.product.shippingProfile = reviewedShipping;
  assert.equal((await pending.run({ name: "Outra apresentação 20 ml", photoReviewConfirmed: true })).status, 422);
  assert.equal(pending.writes.length, 0);
  const manager = await harness(true, true, "DRAFT", "MANAGER");
  assert.equal((await manager.run({ shippingProfile: { ...reviewedShipping, enabled: false, transportReviewed: false } })).status, 403);
  assert.equal(manager.writes.length, 0);
});

test("legacy ACTIVE identity replacement needs DRAFT and freight review; normalized text and price edits remain allowed", async () => {
  for (const changes of [{ name: "Outra apresentação 20 ml" }, { ean: "7896004708539" }]) {
    const legacy = await harness(true, true, "ACTIVE");
    legacy.product.shippingProfile = reviewedShipping;
    assert.equal((await legacy.run({ ...changes, photoReviewConfirmed: true })).status, 422);
    assert.equal((await legacy.run({ ...changes, status: undefined, photoReviewConfirmed: true })).status, 422);
    assert.equal(legacy.writes.length, 0);
    assert.equal((await legacy.run({ ...changes, photoReviewConfirmed: true, status: "DRAFT" })).status, 200);
    assert.equal(legacy.writes[0].status, "DRAFT");
    const shipping = legacy.writes[0].shippingProfile as { enabled: boolean; transportReviewed: boolean };
    assert.equal(shipping.enabled, false);
    assert.equal(shipping.transportReviewed, false);
  }
  const legacy = await harness(true, true, "ACTIVE");
  assert.equal((await legacy.run({ name: "PRODUTO SINTÉTICO", price: 12, stock: 4, description: "Texto corrigido sem trocar a apresentação." })).status, 200);
  assert.equal(legacy.writes[0].status, "ACTIVE");
});

test("edição preserva EAN legado inalterado/omitido e recusa novo EAN inválido", async () => {
  for (const changes of [{ ean: "LEGADO" }, { ean: undefined }]) {
    const legacy = await harness(true, true, "ACTIVE", "ADMIN", { inventorySource: "PHARMACY", ean: "LEGADO" });
    assert.equal((await legacy.run(changes)).status, 200);
    assert.equal(legacy.writes[0].ean, "LEGADO");
    assert.equal(legacy.writes[0].eanNormalized, null);
  }
  for (const ean of ["12345", "00000000", "00000000000000"]) {
    const invalid = await harness(true, true, "ACTIVE", "ADMIN", { inventorySource: "PHARMACY" });
    assert.equal((await invalid.run({ ean })).status, 422);
    assert.equal(invalid.writes.length, 0);
  }
  const cleared = await harness(true, true, "ACTIVE", "ADMIN", { inventorySource: "PHARMACY", ean: "LEGADO" });
  assert.equal((await cleared.run({ ean: "" })).status, 422);
  assert.equal(cleared.writes.length, 0);
  assert.equal((await cleared.run({ ean: "", status: "DRAFT" })).status, 200);
  assert.equal(cleared.writes[0].ean, null);
});

test("EAN omitido do distribuidor mantém identidade e a exclusão continua bloqueada", async () => {
  const preserved = await harness(true, true);
  preserved.product.requiresPrescription = true;
  preserved.product.prescriptionType = "ORDINARY";
  preserved.product.catalogClassification = { kind: "MEDICINE", medicineClass: "GENERIC", ethical: false, otc: false };
  assert.equal((await preserved.run({ ean: undefined, price: 12, requiresPrescription: true })).status, 200);
  assert.equal(preserved.writes[0].ean, "7896181915638");
  assert.equal(preserved.writes[0].eanNormalized, "07896181915638");
  assert.equal((preserved.writes[0].catalogClassification as { medicineClass: string }).medicineClass, "GENERIC");
  assert.equal(preserved.writes[0].prescriptionType, "ORDINARY");
  const cleared = await harness(true, true);
  assert.equal((await cleared.run({ ean: "" })).status, 422);
  assert.equal(cleared.writes.length, 0);
  for (const ean of ["LEGADO", "00000000"]) {
    const sourceChanged = await harness(true, true, "ACTIVE", "ADMIN", { inventorySource: "PHARMACY", ean });
    assert.equal((await sourceChanged.run({ inventorySource: "DISTRIBUTOR", ean: undefined })).status, 422);
    assert.equal(sourceChanged.writes.length, 0);
  }
});


test("generic product edits preserve notify-only across omitted and replaced shipping drafts", async () => {
  const hold = { notifyOnlyPendingLogistics: true, measurementBasis: "unknown", enabled: false, transportReviewed: false, weightGrams: null, widthCm: null, heightCm: null, lengthCm: null, reference: null };
  for (const shippingProfile of [undefined, { ...hold, notifyOnlyPendingLogistics: undefined }, { ...hold, notifyOnlyPendingLogistics: false }, null, { ...hold, notifyOnlyPendingLogistics: "true" }]) {
    const f = await harness(true, true, "ACTIVE"); f.product.shippingProfile = hold;
    const response = await f.run({ shippingProfile });
    assert.equal(response.status, shippingProfile === null || shippingProfile?.notifyOnlyPendingLogistics === false || shippingProfile?.notifyOnlyPendingLogistics === "true" ? 422 : 200);
    if (response.status === 200) assert.equal((f.product.shippingProfile as typeof hold).notifyOnlyPendingLogistics, true);
    else assert.equal(f.writes.length, 0);
  }
});


test("product APIs: seleção manual força 1% sem taxa, rejeita 2% e mantém WimiCoins", async () => {
  for (const existing of [false, true]) {
    const f = await harness(existing, false, "DRAFT", "ADMIN", { inventorySource: "PHARMACY" });
    assert.equal((await f.run({ status: "DRAFT", cashbackEnabled: true, wimicoinsEnabled: true, wimicoinsRateBps: 200 })).status, existing ? 200 : 201);
    assert.equal(f.writes[0].cashbackRateBps, 100);
    assert.equal(f.writes[0].wimicoinsRateBps, 200);
    const invalid = await harness(existing, false, "DRAFT", "ADMIN", { inventorySource: "PHARMACY" });
    assert.equal((await invalid.run({ status: "DRAFT", cashbackEnabled: true, cashbackRateBps: 200 })).status, 422);
    assert.equal(invalid.writes.length, 0);
  }
});

test("product create: classificação de genérico não ativa cashback sem seleção ADMIN", async () => {
  const f = await harness(false, false, "DRAFT", "ADMIN", { inventorySource: "PHARMACY" });
  assert.equal((await f.run({ status: "DRAFT", catalogClassification: { kind: "MEDICINE", medicineClass: "GENERIC", ethical: false, otc: true } })).status, 201);
  assert.equal(f.writes[0].cashbackEnabled, undefined);
});
