import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { resolveSupplierOffer, withCommerceAvailability } from "./commerce";
import { recordAnbDisplayObservation, recordSupplierAbsence, recordSupplierQuote, type SupplierQuoteInput } from "./quote-monitor";
import { isUnusualSupplierIncrease } from "./quote-policy";

const ean = "01234567890128";
const now = Date.now();
const input: SupplierQuoteInput = { productId: "synthetic", supplier: "ANB", externalCode: "synthetic-anb", eanNormalized: ean,
  unitCostCents: 4800, retailCeilingCents: 10000, substitutionTaxCents: null, allocationQuantity: 5,
  available: true, stockQuantity: 2, observedAt: new Date(now - 1000).toISOString(), validUntil: new Date(now + 290_000).toISOString() };

function fixture({ previousCost = 5000, reservation = false } = {}) {
  const product = { id: input.productId, status: "ACTIVE", inventorySource: "DISTRIBUTOR" as const, ean, eanNormalized: ean, price: "99.00", stock: 0,
    supplierPricingBasis: null as unknown, supplierMarkupBps: 6000,
    supplierOffers: [{ ...input, id: "offer", eanNormalized: ean, unitCostCents: previousCost, observedAt: new Date(now - 86_400_000),
      validUntil: new Date(now - 1), reservedQuantity: 0, committedQuantity: 0, revision: 1 }] };
  const observations = new Map<string, Record<string, unknown>>();
  const tx = {
    $queryRaw: async () => [],
    product: {
      findUnique: async () => product,
      update: async ({ data }: { data: { supplierPricingBasis: unknown } }) => Object.assign(product, data),
    },
    supplierCatalogOffer: {
      upsert: async ({ create, update }: { create: object; update: object }) => Object.assign(product.supplierOffers[0], update ?? create),
      update: async ({ data }: { data: object }) => Object.assign(product.supplierOffers[0], data),
    },
    supplierInventoryReservation: { findFirst: async () => reservation ? { id: "active" } : null },
    supplierQuoteObservation: {
      findFirst: async ({ where }: { where: { observedAt: { gt: Date }; status: { in: string[] } } }) =>
        [...observations.values()].find(row => row.observedAt instanceof Date && row.observedAt > where.observedAt.gt &&
          typeof row.stockQuantity === "number" && where.status.in.includes(String(row.status))) ?? null,
      findUnique: async ({ where }: { where: { productId_supplier_eanNormalized_observedAt: { observedAt: Date } } }) => observations.get(where.productId_supplier_eanNormalized_observedAt.observedAt.toISOString()),
      create: async ({ data }: { data: { observedAt: Date } }) => {
        const id = data.observedAt.toISOString();
        const stored = { id, ...data };
        observations.set(id, stored);
        return stored;
      },
      update: async ({ where, data }: { where: { id: string }; data: object }) => Object.assign(observations.get(where.id)!, data),
    },
  } as unknown as Prisma.TransactionClient;
  return { tx, product, observations, setReservation: (active: boolean) => { reservation = active; } };
}

test("atualização da base preserva só o piso aprovado do mesmo EAN", async () => {
  for (const scenario of ["valid", "invalid-floor", "other-ean"]) {
    const { tx, product } = fixture();
    product.supplierPricingBasis = { ean: scenario === "other-ean" ? "other" : ean, unitCostCents: 5000, arbitrary: "discard",
      cheapItemFloor: { version: 1, unitPriceCents: scenario === "invalid-floor" ? 601 : 500, arbitrary: "discard" } };
    const result = await recordSupplierQuote(tx, { ...input, unitCostCents: 5100 }, { apply: true });
    assert.equal(result.status, "APPLIED");
    assert.deepEqual(product.supplierPricingBasis, { ean, unitCostCents: 5100,
      ...(scenario === "valid" ? { cheapItemFloor: { version: 1, unitPriceCents: 500 } } : {}) });
  }
});

test("observação ANB por EAN guarda o preço de tela somente no histórico", async () => {
  const { tx, product, observations } = fixture();
  const draft = { productId: product.id, eanNormalized: ean, observedAt: new Date().toISOString(), displayPriceCents: 4200, evidenceDigest: "a".repeat(64) };
  const before = structuredClone(product);
  assert.equal((await recordAnbDisplayObservation(tx, draft)).status, "DISPLAY_PRICE_ONLY");
  assert.equal(observations.size, 0);
  assert.equal((await recordAnbDisplayObservation(tx, draft, { apply: true })).status, "DISPLAY_PRICE_ONLY");
  assert.equal(observations.get(draft.observedAt)?.displayPriceCents, 4200);
  assert.equal(observations.get(draft.observedAt)?.unitCostCents, undefined);
  assert.equal(observations.get(draft.observedAt)?.stockQuantity, undefined);
  assert.equal((await recordAnbDisplayObservation(tx, draft, { apply: true })).status, "ALREADY_RECORDED");
  await assert.rejects(recordAnbDisplayObservation(tx, { ...draft, displayPriceCents: 4201 }, { apply: true }), /observação diferente/);
  await assert.rejects(recordAnbDisplayObservation(tx, { ...draft, eanNormalized: "4006381333931" }, { apply: true }), /EAN do produto/);
  await assert.rejects(recordAnbDisplayObservation(tx, { ...draft, observedAt: new Date(Date.now() - 86_400_000).toISOString() }, { apply: true }), /horário/);
  assert.deepEqual(product, before);
  assert.equal(observations.size, 1);
});

test("saldo ANB explícito muda a compra e o Avise-me sem reprecificar, com recuperação e ordem cronológica", async () => {
  const { tx, product, observations } = fixture();
  const start = Date.now() - 100;
  const draft = { productId: product.id, eanNormalized: ean, observedAt: new Date(start).toISOString(),
    displayPriceCents: 4200, evidenceDigest: "a".repeat(64), stockQuantity: 0 };
  const before = structuredClone(product.supplierOffers[0]);
  await recordAnbDisplayObservation(tx, draft, { syncAvailability: true });
  assert.deepEqual(product.supplierOffers[0], before);
  await recordAnbDisplayObservation(tx, draft, { apply: true, syncAvailability: true });
  assert.deepEqual(product.supplierOffers[0], { ...before, stockQuantity: 0 });
  assert.equal(observations.get(draft.observedAt)?.stockQuantity, 0);
  assert.equal(withCommerceAvailability(product).availableForPurchase, false);
  const unknown = { ...draft, observedAt: new Date(start + 10).toISOString(), stockQuantity: undefined };
  await recordAnbDisplayObservation(tx, unknown, { apply: true, syncAvailability: true });
  assert.equal(withCommerceAvailability(product).availableForPurchase, false);
  const recovered = { ...draft, observedAt: new Date(start + 20).toISOString(), stockQuantity: 4 };
  await recordAnbDisplayObservation(tx, recovered, { apply: true, syncAvailability: true });
  await recordAnbDisplayObservation(tx, { ...draft, observedAt: new Date(start + 15).toISOString() }, { apply: true, syncAvailability: true });
  assert.deepEqual(product.supplierOffers[0], { ...before, stockQuantity: 4 });
  assert.equal(withCommerceAvailability(product).availableForPurchase, true);
  assert.equal((await recordAnbDisplayObservation(tx, recovered, { apply: true, syncAvailability: true })).status, "ALREADY_RECORDED");
  await assert.rejects(recordAnbDisplayObservation(tx, { ...recovered, stockQuantity: 0 }, { apply: true, syncAvailability: true }), /observação diferente/);
});

test("observação ANB de tela reconhece conflito com conferência comercial no mesmo horário", async () => {
  const { tx, product, observations } = fixture();
  const observedAt = new Date().toISOString();
  await recordSupplierQuote(tx, { ...input, observedAt }, { apply: true });
  await assert.rejects(recordAnbDisplayObservation(tx, {
    productId: product.id, eanNormalized: ean, observedAt, displayPriceCents: 4200, evidenceDigest: "a".repeat(64),
  }, { apply: true }), /observação diferente/);
  assert.equal(observations.size, 1);
  assert.equal(observations.get(observedAt)?.unitCostCents, 4800);
});

test("ausência exata de outro distribuidor usa saldo zero só no modo de disponibilidade", async () => {
  const { tx, product } = fixture();
  const offer = Object.assign(product.supplierOffers[0], { supplier: "DM" });
  const absent = { productId: product.id, eanNormalized: ean, observedAt: new Date().toISOString(), supplier: "DM" as const, reason: "Saldo zero confirmado" };
  await recordSupplierAbsence(tx, absent, { syncAvailability: true });
  assert.equal(offer.stockQuantity, 2);
  await recordSupplierAbsence(tx, absent, { apply: true, syncAvailability: true });
  assert.equal(offer.stockQuantity, 0);
  assert.equal(offer.available, true);
  assert.equal(offer.unitCostCents, 5000);
});

test("ausência manual exige oferta/revisão exatas e preserva todos os outros campos", async () => {
  const { tx, product, observations } = fixture();
  const before = structuredClone(product);
  const absent = { productId: product.id, eanNormalized: ean, observedAt: new Date().toISOString(), supplier: "ANB" as const, reason: "Saldo zero conferido no fornecedor" };
  const options = { apply: true, syncAvailability: true, expectedOffer: { id: "offer", revision: 1 } };
  await recordSupplierAbsence(tx, absent, options);
  assert.deepEqual(product, { ...before, supplierOffers: [{ ...before.supplierOffers[0], stockQuantity: 0 }] });
  assert.equal(observations.size, 1);
  await assert.rejects(recordSupplierAbsence(tx, absent, options), /já está zerada/);
  assert.equal(observations.size, 1);
});

test("ausência manual recusa conflito e observação ultrapassada antes de escrever", async () => {
  for (const conflict of ["id", "revision", "supplier", "ean", "inactive", "withdrawn", "offer-time", "newer-stock", "same-time"]) {
    const { tx, product, observations } = fixture();
    const observedAt = new Date(Date.now() - 1000).toISOString();
    const offer = product.supplierOffers[0];
    if (conflict === "id") offer.id = "changed";
    if (conflict === "revision") offer.revision = 2;
    if (conflict === "supplier") Object.assign(offer, { supplier: "DM" });
    if (conflict === "ean") offer.eanNormalized = "04006381333931";
    if (conflict === "inactive") product.status = "DRAFT";
    if (conflict === "withdrawn") offer.available = false;
    if (conflict === "offer-time") offer.observedAt = new Date();
    if (conflict === "newer-stock" || conflict === "same-time") {
      const date = conflict === "same-time" ? new Date(observedAt) : new Date();
      observations.set(date.toISOString(), { observedAt: date, stockQuantity: 4, status: "DISPLAY_PRICE_ONLY" });
    }
    const before = structuredClone(product);
    const count = observations.size;
    await assert.rejects(recordSupplierAbsence(tx, { productId: product.id, eanNormalized: ean, observedAt, supplier: "ANB", reason: "Saldo zero conferido no fornecedor" },
      { apply: true, syncAvailability: true, expectedOffer: { id: "offer", revision: 1 } }), (error: unknown) => {
      assert.equal((error as { status: number }).status, 409, conflict);
      return true;
    });
    assert.deepEqual(product, before);
    assert.equal(observations.size, count);
  }
});

test("ausência manual revalida os cinco minutos depois da espera pelos locks", async t => {
  const { tx, product, observations } = fixture();
  const start = Date.now();
  let elapsed = 0;
  t.mock.method(Date, "now", () => start + elapsed);
  tx.$queryRaw = (async () => { elapsed = 300_000; return []; }) as typeof tx.$queryRaw;
  await assert.rejects(recordSupplierAbsence(tx, { productId: product.id, eanNormalized: ean, observedAt: new Date(start - 1).toISOString(),
    supplier: "ANB", reason: "Saldo zero conferido no fornecedor" },
  { apply: true, syncAvailability: true, expectedOffer: { id: "offer", revision: 1 } }), /Observe novamente/);
  assert.equal(product.supplierOffers[0].stockQuantity, 2);
  assert.equal(observations.size, 0);
});

test("ruptura manual preserva reservas e outro fornecedor ainda pode atender", async () => {
  const { tx, product } = fixture({ reservation: true });
  const offer = product.supplierOffers[0];
  Object.assign(offer, { reservedQuantity: 1, committedQuantity: 1 });
  const alternative = { ...offer, id: "pf-offer", supplier: "PROFARMA" as const, substitutionTaxCents: 0, externalCode: "synthetic-pf", reservedQuantity: 0, committedQuantity: 0 };
  product.supplierOffers.push(alternative);
  const before = structuredClone(alternative);
  await recordSupplierAbsence(tx, { productId: product.id, eanNormalized: ean, observedAt: new Date().toISOString(), supplier: "ANB",
    reason: "Indisponível no fornecedor nesta conferência" }, { apply: true, syncAvailability: true, expectedOffer: { id: "offer", revision: 1 } });
  assert.deepEqual(alternative, before);
  assert.equal(offer.reservedQuantity, 1);
  assert.equal(offer.committedQuantity, 1);
  assert.equal(withCommerceAvailability(product).availableForPurchase, true);
});

test("saldo positivo da ANB preserva oferta retirada manualmente", async () => {
  const { tx, product } = fixture();
  const offer = Object.assign(product.supplierOffers[0], { available: false, stockQuantity: 0 });
  await recordAnbDisplayObservation(tx, { productId: product.id, eanNormalized: ean, observedAt: new Date().toISOString(),
    displayPriceCents: 4200, evidenceDigest: "a".repeat(64), stockQuantity: 4 }, { apply: true, syncAvailability: true });
  assert.equal(offer.available, false);
  assert.equal(offer.stockQuantity, 0);
});

test("grava o custo observado de R$ 48 e mantém a base de R$ 50 na venda e no DTO", async () => {
  const { tx, product, observations } = fixture();
  const dry = await recordSupplierQuote(tx, input);
  assert.equal(dry.status, "DROP_WITHIN_TOLERANCE");
  assert.equal(observations.size, 0);
  assert.equal(product.supplierPricingBasis, null);
  const quote = await recordSupplierQuote(tx, input, { apply: true });
  assert.equal(quote.basisAfterCents, 5000);
  assert.equal(quote.offer?.unitCostCents, 4800);
  const sale = withCommerceAvailability(product, now);
  assert.equal(sale.price, "80.00");
  assert.equal("supplierPricingBasis" in sale, false);
  assert.equal("supplierOffers" in sale, false);
  await recordSupplierQuote(tx, input, { apply: true });
  assert.equal(observations.size, 1);
  assert.equal(observations.get(input.observedAt)?.evidenceDigest, createHash("sha256").update(JSON.stringify([
    input.externalCode, input.available, input.unitCostCents, input.stockQuantity, input.substitutionTaxCents,
    input.retailCeilingCents, input.allocationQuantity, null, null, input.validUntil, false, false,
  ])).digest("hex"));
  await assert.rejects(recordSupplierQuote(tx, { ...input, available: false }, { apply: true, manual: true }), /observação diferente/);
  assert.equal((await recordSupplierQuote(tx, { ...input, unitCostCents: 3500, observedAt: new Date(now - 500).toISOString() }, { apply: true })).status, "DROP_BASE_KEPT");
  assert.equal(withCommerceAvailability(product, now).price, "80.00");
});

test("quarentena por percentual e reais e aumento normal com teto conferido", async () => {
  assert.equal(isUnusualSupplierIncrease(100, 300), true);
  assert.equal(isUnusualSupplierIncrease(100, 149), false);
  assert.equal(isUnusualSupplierIncrease(50000, 51500), true);
  const { tx, product } = fixture({ previousCost: 100 });
  assert.equal((await recordSupplierQuote(tx, { ...input, unitCostCents: 300 }, { apply: true })).status, "SPIKE_REVIEW");
  assert.equal(product.supplierOffers[0].unitCostCents, 100);
  const confirmed = fixture({ previousCost: 100 });
  assert.equal((await recordSupplierQuote(confirmed.tx, { ...input, unitCostCents: 300 }, { apply: true, manual: true, confirmIncrease: true, increaseReason: "Custo e unidade conferidos no fornecedor." })).basisAfterCents, 300);
  const second = { ...input, unitCostCents: 320, observedAt: new Date(now - 500).toISOString() };
  assert.equal((await recordSupplierQuote(confirmed.tx, { ...second, retailCeilingCents: 500 }, { apply: true })).status, "INELIGIBLE");
  assert.equal((await recordSupplierQuote(confirmed.tx, { ...second, observedAt: new Date(now - 400).toISOString() }, { apply: true })).basisAfterCents, 320);
});

test("alta incomum exige revisão manual com motivo e só persiste motivo aplicado", async () => {
  const quote = { ...input, unitCostCents: 300 };
  for (const options of [{}, { confirmIncrease: true }, { manual: true, confirmIncrease: true }, { confirmIncrease: true, increaseReason: "Conferência manual da unidade e custo." }]) {
    const { tx, product, observations } = fixture({ previousCost: 100 });
    assert.equal((await recordSupplierQuote(tx, quote, { apply: true, ...options })).status, "SPIKE_REVIEW");
    assert.equal(product.supplierOffers[0].unitCostCents, 100);
    assert.equal(observations.get(input.observedAt)?.increaseReason ?? null, null);
  }
  const options = { apply: true, manual: true, confirmIncrease: true, increaseReason: "  Custo final e unidade conferidos na nota.  " };
  const { tx, product, observations, setReservation } = fixture({ previousCost: 100 });
  const first = await recordSupplierQuote(tx, quote, options);
  assert.equal(first.status, "APPLIED");
  assert.equal(observations.get(input.observedAt)?.increaseReason, options.increaseReason.trim());
  const stored = structuredClone(observations.get(input.observedAt));
  const retry = await recordSupplierQuote(tx, quote, options);
  assert.equal(retry.status, "APPLIED");
  assert.equal(retry.basisBeforeCents, first.basisBeforeCents);
  assert.deepEqual(observations.get(input.observedAt), stored);
  await assert.rejects(recordSupplierQuote(tx, quote, { ...options, increaseReason: "Outra justificativa para o mesmo custo." }), /observação diferente/);
  await assert.rejects(recordSupplierQuote(tx, { ...quote, unitCostCents: 301 }, options), /observação diferente/);
  assert.equal(product.supplierOffers[0].unitCostCents, 300);
  // A new active holding must not reinterpret an already applied input on retry.
  setReservation(true);
  assert.equal((await recordSupplierQuote(tx, quote, options)).status, "APPLIED");
  assert.deepEqual(observations.get(input.observedAt), stored);
});

test("ADMIN aprova a mesma observação pendente sem mudar o digest dos fatos e sem reescrever motivo aplicado", async () => {
  const { tx, observations, product } = fixture({ previousCost: 100 });
  const quote = { ...input, unitCostCents: 300 };
  assert.equal((await recordSupplierQuote(tx, quote, { apply: true })).status, "SPIKE_REVIEW");
  const digest = observations.get(input.observedAt)?.evidenceDigest;
  const options = { apply: true, manual: true, confirmIncrease: true, increaseReason: "Custo e apresentação conferidos na nota." };
  const approved = await recordSupplierQuote(tx, quote, options);
  assert.equal(approved.status, "APPLIED");
  assert.equal(product.supplierOffers[0].unitCostCents, 300);
  assert.equal(observations.size, 1);
  assert.equal(observations.get(input.observedAt)?.evidenceDigest, digest);
  assert.equal(observations.get(input.observedAt)?.increaseReason, options.increaseReason);
  const stored = structuredClone(observations.get(input.observedAt));
  assert.equal((await recordSupplierQuote(tx, quote, options)).basisBeforeCents, approved.basisBeforeCents);
  await assert.rejects(recordSupplierQuote(tx, quote, { ...options, increaseReason: "Uma justificativa diferente para esta alta." }), /observação diferente/);
  await assert.rejects(recordSupplierQuote(tx, quote, { apply: true }), /observação diferente/);
  await assert.rejects(recordSupplierQuote(tx, { ...quote, unitCostCents: 301 }, options), /observação diferente/);
  assert.deepEqual(observations.get(input.observedAt), stored);
});

test("motivo rejeita tipos, tamanho e controles e não vira prova de promoção ou reserva", async () => {
  for (const increaseReason of [null, 42, {}, true, "", "curto", "a".repeat(301), "Custo conferido\nna nota", "Custo conferido\u007fna nota"]) {
    const { tx, observations } = fixture({ previousCost: 100 });
    await assert.rejects(recordSupplierQuote(tx, { ...input, unitCostCents: 300 }, { apply: true, manual: true, confirmIncrease: true, increaseReason: increaseReason as string }), /justificativa/);
    assert.equal(observations.size, 0);
  }
  for (const mode of ["promotion", "reservation", "regular"] as const) {
    const { tx, observations } = fixture({ previousCost: mode === "regular" ? 290 : 100, reservation: mode === "reservation" });
    await recordSupplierQuote(tx, { ...input, unitCostCents: 300, evidence: mode === "promotion" ? "PROMOTION" : "REGULAR" }, { apply: true, manual: true, confirmIncrease: true, increaseReason: "Custo e unidade conferidos na nota." });
    assert.equal(observations.get(input.observedAt)?.increaseReason ?? null, null, mode);
  }
});

test("alta do fornecedor abaixo da base preservada também exige e registra motivo quando aplicada", async () => {
  const { tx, product, observations } = fixture({ previousCost: 100 });
  product.supplierPricingBasis = { ean, unitCostCents: 5000 };
  const quote = { ...input, unitCostCents: 300 };
  assert.equal((await recordSupplierQuote(tx, quote)).status, "SPIKE_REVIEW");
  const reason = "Alta do fornecedor conferida abaixo da base preservada.";
  const result = await recordSupplierQuote(tx, quote, { apply: true, manual: true, confirmIncrease: true, increaseReason: reason });
  assert.equal(result.status, "DROP_BASE_KEPT");
  assert.equal(result.basisAfterCents, 5000);
  assert.equal(product.supplierOffers[0].unitCostCents, 300);
  assert.equal(observations.get(input.observedAt)?.increaseReason, reason);
});

test("recuperar estoque com cotação mais barata mantém a base anterior", async () => {
  const { tx, product } = fixture();
  product.supplierOffers[0].stockQuantity = 0;
  const quote = await recordSupplierQuote(tx, input, { apply: true });
  assert.equal(quote.basisBeforeCents, 5000);
  assert.equal(quote.basisAfterCents, 5000);
  assert.equal(withCommerceAvailability(product).price, "80.00");
});

test("falta, promoção e pagamento em andamento preservam a oferta usada na venda", async () => {
  const { tx, product, observations } = fixture({ reservation: true });
  assert.equal((await recordSupplierQuote(tx, input, { apply: true })).status, "ACTIVE_RESERVATION");
  assert.equal((await recordSupplierQuote(tx, { ...input, evidence: "PROMOTION", observedAt: new Date(now - 600).toISOString() }, { apply: true })).status, "PROMOTION_RECORDED");
  assert.equal((await recordSupplierAbsence(tx, { productId: input.productId, eanNormalized: ean, observedAt: new Date(now - 500).toISOString(), supplier: "ANB", reason: "Saldo indisponível conferido" }, { apply: true })).status, "UNAVAILABLE");
  assert.equal(product.supplierOffers[0].unitCostCents, 5000);
  assert.equal(observations.size, 3);
  assert.equal(resolveSupplierOffer({ ...product, supplierDemandAllowed: true }, 1, now)?.unitPriceCents, 8000);
});


test("cotações DM/GAM continuam registradas sem dirigir a base comercial ou novas compras", async () => {
  for (const supplier of ["DM", "GAM"] as const) {
    const { tx, product, observations } = fixture();
    Object.assign(product.supplierOffers[0], { supplier, externalCode: "synthetic-other" });
    product.supplierPricingBasis = { ean, unitCostCents: 5000 };
    const basisBefore = structuredClone(product.supplierPricingBasis);
    const result = await recordSupplierQuote(tx, { ...input, supplier, externalCode: "synthetic-other", unitCostCents: 5100 }, { apply: true });
    assert.equal(result.status, "APPLIED");
    assert.equal(observations.size, 1);
    assert.equal(product.supplierOffers[0].unitCostCents, 5100);
    assert.deepEqual(product.supplierPricingBasis, basisBefore);
    assert.equal(withCommerceAvailability(product).availableForPurchase, false);
  }
});
