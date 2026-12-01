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
  const product = { id: input.productId, inventorySource: "DISTRIBUTOR" as const, ean, eanNormalized: ean, price: "99.00", stock: 0,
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
    supplierCatalogOffer: { upsert: async ({ create }: { create: object }) => Object.assign(product.supplierOffers[0], create) },
    supplierInventoryReservation: { findFirst: async () => reservation ? { id: "active" } : null },
    supplierQuoteObservation: {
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

test("falta, promoção e pagamento em andamento preservam a oferta usada na venda", async () => {
  const { tx, product, observations } = fixture({ reservation: true });
  assert.equal((await recordSupplierQuote(tx, input, { apply: true })).status, "ACTIVE_RESERVATION");
  assert.equal((await recordSupplierQuote(tx, { ...input, evidence: "PROMOTION", observedAt: new Date(now - 600).toISOString() }, { apply: true })).status, "PROMOTION_RECORDED");
  assert.equal((await recordSupplierAbsence(tx, { productId: input.productId, eanNormalized: ean, observedAt: new Date(now - 500).toISOString(), supplier: "ANB", reason: "Saldo indisponível conferido" }, { apply: true })).status, "UNAVAILABLE");
  assert.equal(product.supplierOffers[0].unitCostCents, 5000);
  assert.equal(observations.size, 3);
  assert.equal(resolveSupplierOffer({ ...product, supplierDemandAllowed: true }, 1, now)?.unitPriceCents, 8000);
});
