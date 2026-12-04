import assert from "node:assert/strict";
import test from "node:test";
import { toSaleProduct } from "@/features/supplier-catalog/commerce";
import { miaubyAvailabilityLabels, miaubyCatalogAvailability } from "./catalog-availability";

test("rótulo do fornecedor orienta a confirmação pela equipe", () => {
  assert.equal(miaubyAvailabilityLabels.ON_DEMAND, "Disponibilidade a confirmar");
  assert.doesNotMatch(miaubyAvailabilityLabels.ON_DEMAND, /sob encomenda/i);
});

test("oferta histórica aceita pela política de demanda nunca é estoque imediato na Miauby", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const product = {
    inventorySource: "DISTRIBUTOR" as const, stock: 0, price: "99.00", ean: "1234567890128",
    requiresPrescription: false, isPopularPharmacy: false,
    supplierOffers: [{ id: "synthetic", supplier: "SYNTHETIC", eanNormalized: "01234567890128",
      unitCostCents: 1000, available: true, stockQuantity: 3, allocationQuantity: 3,
      reservedQuantity: 0, committedQuantity: 0,
      observedAt: new Date(now - 86_400_000), validUntil: new Date(now - 3_600_000) }],
  };
  const snapshot = structuredClone(product);
  const sale = toSaleProduct(product, now);
  assert.equal(sale.availableForPurchase, true, "preserva a política canônica de encomenda");
  assert.equal(miaubyCatalogAvailability(sale).availability, "ON_DEMAND");
  assert.match(miaubyCatalogAvailability(sale).availabilityNotice, /Reconfirmar disponibilidade, preço e prazo/);
  assert.deepEqual(product, snapshot, "não altera oferta, datas ou estoque");
  const unavailable = toSaleProduct({ ...product, supplierOffers: [{ ...product.supplierOffers[0], stockQuantity: 0 }] }, now);
  assert.equal(unavailable.availableForPurchase, false);
  assert.equal(miaubyCatalogAvailability(unavailable).availability, "UNAVAILABLE");
});
