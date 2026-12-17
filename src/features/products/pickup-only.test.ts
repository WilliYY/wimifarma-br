import assert from "node:assert/strict";
import test from "node:test";
import { isPickupOnly, requiresCurrentAnbOffer, pickupOnlyProfile, preservePickupOnly } from "./pickup-only";
import { approvePickupOnlyPublication } from "./pickup-publication-policy";
import { productUpdateSchema } from "./schema";
import { resolveSupplierOffer, toSaleProduct } from "../supplier-catalog/commerce";
import { validateShippingProduct } from "../shipping/rules";
import { permittedShippingServices } from "../shipping/eligibility";
import { invalidateShippingProfile } from "../shipping/product-draft";

const now = Date.now();
const offer = { id: "synthetic-offer", supplier: "ANB", eanNormalized: "07896181915638", unitCostCents: 1000,
  available: true, stockQuantity: 10, allocationQuantity: 10, reservedQuantity: 0, committedQuantity: 0,
  observedAt: new Date(now - 60_000), validUntil: new Date(now + 60_000) };
const product = { id: "synthetic", status: "ACTIVE", inventorySource: "DISTRIBUTOR" as const, name: "Sabonete sintético 90 g",
  category: "Higiene", ean: "7896181915638", requiresPrescription: false, prescriptionType: "UNREVIEWED" as const,
  isPopularPharmacy: false, stock: 0, price: 16, supplierMarkupBps: 6000, supplierOffers: [offer],
  shippingProfile: pickupOnlyProfile(), updatedAt: new Date(now) };

test("retirada exclusiva exige opt-in ADMIN e rascunho ANB elegível sem assistência", () => {
  const current = { ...product, status: "DRAFT", shippingProfile: null };
  assert.equal(approvePickupOnlyPublication(current, product, "ADMIN", false, now).offerId, offer.id);
  const planned = { ...pickupOnlyProfile(), pickupOnly: undefined, measurementBasis: "estimated", weightGrams: 300, lengthCm: 20, widthCm: 15, heightCm: 10,
    provenance: { source: "synthetic-planning" } };
  const saved = approvePickupOnlyPublication({ ...current, shippingProfile: planned }, product, "ADMIN", false, now).profile;
  assert.equal(saved.weightGrams, 300);
  assert.equal(saved.measurementBasis, "estimated");
  assert.equal(saved.enabled, false);
  assert.deepEqual((saved as Record<string, unknown>).provenance, planned.provenance);
  for (const role of [undefined, "MANAGER", "STAFF", "CUSTOMER"]) {
    assert.throws(() => approvePickupOnlyPublication(current, product, role, false, now), /Somente ADMIN/);
  }
  for (const patch of [{ status: "DRAFT" }, { inventorySource: "PHARMACY" as const }, { requiresPrescription: true },
    { requiresPrescription: true, prescriptionType: "CONTROLLED" as const }, { requiresPrescription: true, prescriptionType: "ANTIMICROBIAL" as const },
    { isPopularPharmacy: true }]) {
    assert.throws(() => approvePickupOnlyPublication(current, { ...product, ...patch }, "ADMIN", false, now), /Retirada exclusiva/);
  }
  assert.throws(() => approvePickupOnlyPublication(product, product, "ADMIN", false, now), /rascunho/);
  assert.throws(() => approvePickupOnlyPublication(current, product, "ADMIN", true, now), /identidade/);
  assert.throws(() => approvePickupOnlyPublication({ ...current, shippingProfile: { notifyOnlyPendingLogistics: true } }, product, "ADMIN", false, now), /bloqueio/);
});

test("retirada não usa oferta vencida, sem saldo, sem cota ou de outro fornecedor nem mesmo em demanda", () => {
  const current = { ...product, status: "DRAFT" };
  for (const patch of [{ supplier: "PROFARMA" }, { stockQuantity: null }, { stockQuantity: 0 }, { allocationQuantity: 0 },
    { reservedQuantity: 10 }, { available: false }, { validUntil: new Date(now - 1) }, { unitCostCents: 0 },
    { eanNormalized: "07896004708959" }]) {
    const changed = { ...product, supplierDemandAllowed: true, supplierOffers: [{ ...offer, ...patch }] };
    assert.equal(resolveSupplierOffer(changed, 1, now), null, JSON.stringify(patch));
    assert.equal(toSaleProduct(changed, now).availableForPurchase, false);
    assert.throws(() => approvePickupOnlyPublication(current, changed, "ADMIN", false, now), /oferta ANB/);
  }
  assert.equal(toSaleProduct(product, now).availableForPurchase, true);
  assert.equal(toSaleProduct(product, now).pickupOnly, true);
  assert.equal(toSaleProduct(product, now).supplierDemandAllowed, false);
  assert.equal(toSaleProduct(product, now + 60_001).stock, 0);
  // The existing demand policy remains unchanged outside the opt-in.
  assert.ok(resolveSupplierOffer({ ...product, shippingProfile: null, supplierDemandAllowed: true }, 1, now + 60_001));
});

test("marcador bruto impede transporte, inclusive malformado, e sobrevive a edições", () => {
  const measured = { enabled: true, transportReviewed: true, measurementBasis: "measured", weightGrams: 250,
    widthCm: 10, heightCm: 8, lengthCm: 15, cargoKinds: ["general"], approvedServiceIds: [1] };
  for (const value of [true, false, null, "false", undefined]) {
    const shippingProfile = { ...measured, pickupOnly: value };
    assert.equal(isPickupOnly(shippingProfile), true);
    assert.throws(() => validateShippingProduct({ ...product, shippingProfile }), /exclusivamente para retirada/);
    assert.deepEqual(permittedShippingServices([1, 2], [{ ...product, shippingProfile }]), []);
  }
  assert.deepEqual(invalidateShippingProfile(product.shippingProfile), pickupOnlyProfile());
  assert.equal(preservePickupOnly(product.shippingProfile, undefined), undefined, "omission preserves the database field");
  assert.equal((preservePickupOnly(product.shippingProfile, measured) as { pickupOnly: boolean }).pickupOnly, true);
  assert.equal((preservePickupOnly(product.shippingProfile, null) as { enabled: boolean }).enabled, false);
});

test("API aceita só a opção explícita e recusa marcador dentro do perfil", () => {
  const input = { name: product.name, brand: "Teste", price: 16, status: "ACTIVE", expectedUpdatedAt: new Date(now).toISOString() };
  assert.equal(productUpdateSchema.safeParse({ ...input, publishPickupOnly: true }).success, true);
  assert.equal(productUpdateSchema.safeParse(input).success, true);
  for (const publishPickupOnly of [false, "true", 1]) assert.equal(productUpdateSchema.safeParse({ ...input, publishPickupOnly }).success, false);
  assert.equal(productUpdateSchema.safeParse({ ...input, shippingProfile: pickupOnlyProfile() }).success, false);
});


test("oferta ANB continua obrigatória após liberação de entrega, inclusive marcador malformado", () => {
  for (const value of [true, false, null, "false", undefined, 0]) {
    const shippingProfile = { anbCurrentOfferRequired: value };
    assert.equal(requiresCurrentAnbOffer(shippingProfile), true);
    assert.equal(isPickupOnly(shippingProfile), false);
    const strict = { ...product, shippingProfile, supplierDemandAllowed: true };
    const sale = toSaleProduct(strict, now);
    assert.equal(sale.pickupOnly, undefined);
    assert.equal(sale.supplierDemandAllowed, false);
    assert.equal(sale.stock, 10);
    for (const patch of [{ supplier: "PROFARMA" }, { stockQuantity: null }, { stockQuantity: 0 },
      { allocationQuantity: 0 }, { reservedQuantity: 10 }, { available: false }, { validUntil: new Date(now - 1) }]) {
      const changed = { ...strict, supplierOffers: [{ ...offer, ...patch }] };
      assert.equal(resolveSupplierOffer(changed, 1, now), null, JSON.stringify(patch));
      assert.equal(toSaleProduct(changed, now).availableForPurchase, false);
    }
    assert.equal(resolveSupplierOffer(strict, 11, now), null);
  }
  assert.equal(requiresCurrentAnbOffer(pickupOnlyProfile()), true);
  for (const profile of [null, undefined, false, "anbCurrentOfferRequired", {}, Object.create({ anbCurrentOfferRequired: true })]) {
    assert.equal(requiresCurrentAnbOffer(profile), false);
  }
});
