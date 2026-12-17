import assert from "node:assert/strict";
import test from "node:test";
import { reviewAnbEstimatedShipping } from "./anb-estimated";
import { defaultShippingSettings } from "./schema";
import { isPickupOnly, preservePickupOnly, requiresCurrentAnbOffer } from "../products/pickup-only";
import { resolveSupplierOffer } from "../supplier-catalog/commerce";
import { permittedShippingServices } from "./eligibility";

const now = Date.now();
const settings = { ...defaultShippingSettings, environment: "production" as const, enabled: true, originPostalCode: "87525000", originCity: "Ivaté", originState: "PR" as const };
const offer = { id: "quote", supplier: "ANB", eanNormalized: "07896181915638", unitCostCents: 1000,
  available: true, stockQuantity: 8, allocationQuantity: 1, reservedQuantity: 0, committedQuantity: 0,
  substitutionTaxCents: 100, retailCeilingCents: 1500, observedAt: new Date(now - 5000), validUntil: new Date(now + 60_000) };
const box = { lengthCm: 24, widthCm: 15, heightCm: 10, weightGrams: 300 };
const profile = { ...box, measurementBasis: "estimated", enabled: false, transportReviewed: false, pickupOnly: true };
const product = { id: "p1", name: "Exemplo 10 mg, 30 comprimidos", category: "Medicamentos", status: "ACTIVE",
  inventorySource: "DISTRIBUTOR" as const, ean: "7896181915638", eanNormalized: offer.eanNormalized, stock: 0, price: 11,
  requiresPrescription: true, prescriptionType: "ORDINARY" as const, isPopularPharmacy: false, supplierMarkupBps: 1000,
  supplierOffers: [offer], shippingProfile: profile, deletedAt: null, updatedAt: new Date(now) };
const review = { action: "ANB_ESTIMATED_CORREIOS", productId: product.id, name: product.name, ean: product.ean,
  updatedAt: product.updatedAt.toISOString(), offerId: offer.id, source: "https://example.org/bula",
  originalPackage: true, ambientConfirmed: true, leakageProtectionAndLabel: false, form: "solid", serviceApproval: ["03298", "03220"], ...box };

test("revisão explícita limita estimativa aos Correios diretos e conserva o vínculo comercial após edições", () => {
  const result = reviewAnbEstimatedShipping(product, review, settings, "ADMIN", now);
  assert.equal(result.measurementBasis, "estimated");
  assert.equal(isPickupOnly(result), false);
  assert.deepEqual(result.approvedCorreiosServiceCodes, ["03298", "03220"]);
  assert.deepEqual(permittedShippingServices([1, 2], [{ ...product, shippingProfile: result }]), []);
  for (const next of [result, preservePickupOnly(result, profileWithoutMarker()), preservePickupOnly(result, null)]) {
    assert.equal(requiresCurrentAnbOffer(next), true);
    const checkout = { ...product, shippingProfile: next, supplierDemandAllowed: true };
    assert.equal(resolveSupplierOffer(checkout, 1, now)?.purchaseLimit, 1);
    assert.equal(resolveSupplierOffer(checkout, 1, now + 60_001), null);
  }
});
function profileWithoutMarker() { return { ...box, measurementBasis: "estimated" }; }

test("recusa deriva, ator incorreto, base falsa, perda de restrições e ausência de saldo ou ST", () => {
  assert.throws(() => reviewAnbEstimatedShipping(product, review, settings, "STAFF", now));
  assert.throws(() => reviewAnbEstimatedShipping(product, review, { ...settings, enabled: false }, "ADMIN", now));
  for (const change of [{ ean: "0000000000000" }, { productId: "outro" }, { name: "outro" }, { offerId: "outro" },
    { updatedAt: new Date(0).toISOString() }, { source: "" }, { ambientConfirmed: false }, { weightGrams: 299 }, { form: "drops" },
    { serviceApproval: ["03298"] }, { measurementBasis: "measured" }]) {
    assert.throws(() => reviewAnbEstimatedShipping(product, { ...review, ...change }, settings, "ADMIN", now));
  }
  for (const change of [{ substitutionTaxCents: 0 }, { stockQuantity: 0 }, { stockQuantity: null }, { validUntil: new Date(now) },
    { supplier: "PROFARMA" }, { reservedQuantity: 1 }]) {
    assert.throws(() => reviewAnbEstimatedShipping({ ...product, supplierOffers: [{ ...offer, ...change }] }, review, settings, "ADMIN", now));
  }
  for (const change of [{ pickupOnly: false }, { measurementBasis: "measured" }, { notifyOnlyPendingLogistics: true },
    { cargoKinds: ["temperature_sensitive"] }, { enabled: true }]) {
    assert.throws(() => reviewAnbEstimatedShipping({ ...product, shippingProfile: { ...profile, ...change } }, review, settings, "ADMIN", now));
  }
  assert.throws(() => reviewAnbEstimatedShipping({ ...product, prescriptionType: "ANTIMICROBIAL" }, review, settings, "ADMIN", now));
});

test("colírio exige proteção contra vazamento e identificação", () => {
  const drops = { ...product, name: "Teste, frasco gotejador 5 mL" };
  const check = { ...review, name: drops.name, form: "drops" };
  assert.throws(() => reviewAnbEstimatedShipping(drops, check, settings, "ADMIN", now));
  const result = reviewAnbEstimatedShipping(drops, { ...check, leakageProtectionAndLabel: true }, settings, "ADMIN", now);
  assert.deepEqual(result.cargoKinds, ["medication", "liquid"]);
});
