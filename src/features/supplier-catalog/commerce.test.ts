import assert from "node:assert/strict";
import test from "node:test";
import { prepareCheckoutOrder } from "@/features/orders/checkout";
import { restockAvailability } from "@/features/restock/rules";
import { gtinVariants, normalizeGtin, resolvePickupConfirmationOffer, resolveSupplierOffer, toPickupSaleProduct, toSaleProduct, withCommerceAvailability } from "./commerce";
import { isCheapItemFloorEligibleClassification, readApprovedCheapItemFloor } from "./quote-policy";

test("DTO de venda corrige somente identidade Cimegripe conferida e preserva regras comerciais e registro original", () => {
  const row = { name: "Cimegrip20cp", ean: "7896523200576", brand: "Cimed", activeIngredients: [], stock: 7, price: "15.99", promotionalPrice: null, requiresPrescription: false, prescriptionType: "UNREVIEWED", isPopularPharmacy: false, slug: "cimegrip-20cp" };
  const persisted = structuredClone(row);
  const snapshot = { productName: row.name, productId: "synthetic", unitPrice: row.price };
  const beforeSnapshot = structuredClone(snapshot);
  const raw = withCommerceAvailability(row);
  const sale = toSaleProduct(row);
  assert.equal(sale.name, "Cimegripe 400 mg + 4 mg + 4 mg 20 cápsulas");
  assert.deepEqual(sale.activeIngredients, ["Paracetamol", "Maleato de clorfeniramina", "Cloridrato de fenilefrina"]);
  const { name: _saleName, activeIngredients: _saleIngredients, ...saleRest } = sale;
  const { name: _rawName, activeIngredients: _rawIngredients, ...rawRest } = raw;
  void [_saleName, _saleIngredients, _rawName, _rawIngredients];
  assert.deepEqual(saleRest, { ...rawRest, stock: raw.purchaseLimit });
  assert.deepEqual(row, persisted);
  assert.deepEqual(snapshot, beforeSnapshot);
  assert.equal(toSaleProduct({ ...row, ean: "7896523210889" }).name, row.name);
});

const now = Date.parse("2026-10-17T15:00:00Z");
const offer = { id: "offer-a", supplier: "ANB", eanNormalized: "01234567890128", unitCostCents: 1000, retailCeilingCents: 2000, available: true, stockQuantity: null, allocationQuantity: 5, reservedQuantity: 0, committedQuantity: 0, observedAt: new Date(now - 1000), validUntil: new Date(now + 1000) };
const product = { inventorySource: "DISTRIBUTOR" as const, ean: "1234567890128", eanNormalized: offer.eanNormalized, stock: 17, price: "99.00", promotionalPrice: "98.00", supplierOffers: [offer] };

test("retirada usa Avise-me com saldo zero e reabre com saldo elegível", () => {
  const empty = { ...offer, stockQuantity: 0 };
  const row = { ...product, id: "test-pickup", name: "Produto sintético", slug: "test-pickup",
    status: "ACTIVE" as const, deletedAt: null, stock: 0, requiresPrescription: false, isPopularPharmacy: false, supplierOffers: [empty] };
  const unavailable = toPickupSaleProduct(row, now);
  assert.equal(unavailable.pickupRequiresConfirmation, false);
  assert.equal(unavailable.stock, 0);
  assert.deepEqual(restockAvailability(row, now), { eligible: true, available: false });
  const staleCart = prepareCheckoutOrder([unavailable], [{ productId: row.id, quantity: 1, expectedUnitPriceCents: 1600 }]);
  assert.equal(staleCart.ok ? null : staleCart.code, "OUT_OF_STOCK");

  const alternative = { ...offer, id: "offer-b", supplier: "PROFARMA", stockQuantity: 2, substitutionTaxCents: 0 };
  const replenished = { ...row, supplierOffers: [empty, alternative] };
  const available = toPickupSaleProduct(replenished, now);
  assert.equal(available.pickupRequiresConfirmation, false);
  assert.equal(available.availableForPurchase, true);
  assert.deepEqual(restockAvailability(replenished, now), { eligible: true, available: true });
  assert.equal(prepareCheckoutOrder([available], [{ productId: row.id, quantity: 1, expectedUnitPriceCents: 1600 }]).ok, true);
  assert.equal(toPickupSaleProduct({ ...row, inventorySource: "PHARMACY", stock: 2 }, now).stock, 2);
});

const hygieneClassification = { kind: "HYGIENE", medicineClass: "UNCLASSIFIED", ethical: false, otc: false };
const approvedBasis = { ean: offer.eanNormalized, unitCostCents: 100, cheapItemFloor: { version: 1, unitPriceCents: 500 } };
const cheapProduct = { ...product, supplierPricingBasis: approvedBasis, catalogClassification: hygieneClassification,
  supplierOffers: [{ ...offer, unitCostCents: 100, retailCeilingCents: 1000 }] };

test("piso aprovado aceita só base válida, EAN exato e centavos inteiros entre 101 e 600", () => {
  assert.equal(readApprovedCheapItemFloor(approvedBasis, offer.eanNormalized), 500);
  for (const value of [null, {}, { ...approvedBasis, ean: product.ean }, { ...approvedBasis, unitCostCents: 0 },
    ...[100, 601, 101.5, "500", NaN].map(unitPriceCents => ({ ...approvedBasis, cheapItemFloor: { version: 1, unitPriceCents } })),
    { ...approvedBasis, cheapItemFloor: { version: 2, unitPriceCents: 500 } }]) {
    assert.equal(readApprovedCheapItemFloor(value, offer.eanNormalized), null);
  }
  for (const unitPriceCents of [101, 600]) assert.equal(readApprovedCheapItemFloor({ ...approvedBasis, cheapItemFloor: { version: 1, unitPriceCents } }, offer.eanNormalized), unitPriceCents);
});

test("piso exige classificação não medicamentosa canônica e coerente", () => {
  for (const kind of ["HYGIENE", "PERFUMERY", "SUPPLEMENT", "FOOD", "OTHER"]) {
    assert.equal(isCheapItemFloorEligibleClassification({ ...hygieneClassification, kind }), true);
  }
  for (const value of [null, { kind: "HYGIENE" }, { ...hygieneClassification, kind: "UNCLASSIFIED" },
    { ...hygieneClassification, kind: "MEDICINE" }, { ...hygieneClassification, medicineClass: "GENERIC" },
    { ...hygieneClassification, otc: true }, { ...hygieneClassification, ethical: true }]) {
    assert.equal(isCheapItemFloorEligibleClassification(value), false);
    assert.equal(resolveSupplierOffer({ ...cheapProduct, catalogClassification: value }, 1, now)?.unitPriceCents, 160);
  }
});

test("piso aprovado eleva só o preço inferior e não vaza metadata na venda pública", () => {
  const selected = resolveSupplierOffer(cheapProduct, 1, now);
  assert.equal(selected?.unitPriceCents, 500);
  assert.equal(selected?.approvedCheapItemFloorCents, 500);
  assert.equal(resolveSupplierOffer({ ...cheapProduct, supplierPricingBasis: { ...approvedBasis, unitCostCents: 400 } }, 1, now)?.unitPriceCents, 640);
  assert.equal(resolveSupplierOffer({ ...cheapProduct, supplierPricingBasis: { ...approvedBasis, unitCostCents: 400 } }, 1, now)?.approvedCheapItemFloorCents, 500);
  const sale = withCommerceAvailability(cheapProduct, now);
  assert.equal(sale.price, "5.00");
  assert.equal("supplierPricingBasis" in sale, false);
  assert.equal("approvedCheapItemFloorCents" in sale, false);
  for (const patch of [{ requiresPrescription: true }, { isPopularPharmacy: true }, { prescriptionType: "CONTROLLED" }]) {
    const restricted = resolveSupplierOffer({ ...cheapProduct, ...patch }, 1, now);
    assert.equal(restricted?.unitPriceCents, 160);
    assert.equal(restricted && "approvedCheapItemFloorCents" in restricted, false);
  }
  for (const supplierPricingBasis of [undefined, { ...approvedBasis, ean: "other" }, { ...approvedBasis, cheapItemFloor: { version: 1, unitPriceCents: 601 } }]) {
    const selected = resolveSupplierOffer({ ...cheapProduct, supplierPricingBasis }, 1, now);
    assert.equal(selected?.unitPriceCents, 160);
    assert.equal(selected && "approvedCheapItemFloorCents" in selected, false);
  }
});

test("piso acima do teto torna a oferta inelegível e vencimento não revoga aprovação", () => {
  const capped = resolveSupplierOffer({ ...cheapProduct, supplierOffers: [{ ...cheapProduct.supplierOffers[0], retailCeilingCents: 499 }] }, 1, now);
  assert.equal(capped, null);
  const alternatives = resolveSupplierOffer({ ...cheapProduct, supplierOffers: [
    { ...cheapProduct.supplierOffers[0], retailCeilingCents: 499 },
    { ...cheapProduct.supplierOffers[0], id: "pf-cheap", supplier: "PROFARMA", substitutionTaxCents: 0, unitCostCents: 110, retailCeilingCents: 500 },
  ] }, 1, now);
  assert.equal(alternatives?.supplier, "PROFARMA");
  assert.equal(alternatives?.unitPriceCents, 500);
  assert.equal(resolveSupplierOffer({ ...cheapProduct, supplierOffers: [{ ...cheapProduct.supplierOffers[0], retailCeilingCents: 159 }] }, 1, now), null);
  const historic = { ...cheapProduct, supplierDemandAllowed: true, supplierOffers: [{ ...cheapProduct.supplierOffers[0], observedAt: new Date(now - 2000), validUntil: new Date(now - 1000) }] };
  const before = structuredClone(historic);
  assert.equal(resolveSupplierOffer(historic, 1, now)?.unitPriceCents, 500);
  assert.equal(resolveSupplierOffer({ ...historic, supplierDemandAllowed: false }, 1, now), null);
  assert.deepEqual(historic, before);
});

test("normaliza GTIN válido sem misturar apresentações de embalagem", () => {
  assert.equal(normalizeGtin("1234567890128"), "01234567890128");
  assert.equal(normalizeGtin("1234567890129"), null);
  assert.equal(normalizeGtin("abc1234567890128"), null);
  assert.deepEqual(gtinVariants("1234567890128"), ["1234567890128", "01234567890128"]);
  assert.deepEqual(gtinVariants("11234567890125"), ["11234567890125"]);
});

test("resolve menor custo elegível e respeita cota, saldo real e estrutura da observação", () => {
  assert.equal(resolveSupplierOffer(product, 5, now)?.unitPriceCents, 1600);
  assert.equal(resolveSupplierOffer(product, 6, now), null);
  for (const changes of [{ available: false }, { stockQuantity: 0 }, { reservedQuantity: 5 }, { committedQuantity: 5 }, { observedAt: new Date(now + 1) }, { validUntil: offer.observedAt }, { eanNormalized: "11234567890125" }, { unitCostCents: -1 }]) {
    assert.equal(resolveSupplierOffer({ ...product, supplierOffers: [{ ...offer, ...changes }] }, 1, now), null);
  }
  const best = resolveSupplierOffer({ ...product, supplierOffers: [{ ...offer, id: "b", supplier: "PROFARMA" }, { ...offer, id: "a", supplier: "ANB" }] }, 1, now);
  assert.equal(best?.id, "a");
});

test("GAM e DM ficam fora da compra sem alterar percentual, cotas ou estoque físico", () => {
  const gam = { ...offer, id: "gam", supplier: "GAM", unitCostCents: 800, reservedQuantity: 1, committedQuantity: 1 };
  const current = { ...product, supplierMarkupBps: 2000, supplierOffers: [offer,
    { ...offer, id: "dm", supplier: "DM", unitCostCents: 900 },
    { ...offer, id: "pf", supplier: "PROFARMA", unitCostCents: 500 }, gam] };
  const before = structuredClone(current);
  const best = resolveSupplierOffer(current, 3, now);
  assert.equal(best?.supplier, "ANB");
  assert.equal(best?.unitPriceCents, 1200);
  assert.equal(best?.purchaseLimit, 5);
  assert.equal(resolveSupplierOffer(current, 4, now)?.supplier, "ANB");
  for (const patch of [{ eanNormalized: "11234567890125" }, { validUntil: new Date(now) }, { available: false }]) {
    assert.equal(resolveSupplierOffer({ ...current, supplierOffers: [offer, { ...gam, ...patch }] }, 1, now)?.supplier, "ANB");
  }
  const physical = withCommerceAvailability({ ...current, inventorySource: "PHARMACY" }, now);
  assert.equal(physical.price, "99.00");
  assert.equal(physical.stock, 17);
  assert.deepEqual(current, before);
});

test("DM menor custo não dirige compra e preserva o produto físico e a oferta anterior", () => {
  const dm = { ...offer, id: "dm", supplier: "DM", unitCostCents: 900 };
  const current = { ...product, supplierOffers: [offer, dm] };
  const before = structuredClone(current);
  assert.equal(resolveSupplierOffer(current, 1, now)?.supplier, "ANB");
  const dto = withCommerceAvailability(current, now);
  assert.equal(dto.price, "16.00");
  assert.equal(dto.stock, 17);
  assert.equal("supplierOffers" in dto, false);
  assert.deepEqual(current, before);
  for (const changes of [{ eanNormalized: "11234567890125" }, { validUntil: new Date(now) },
    { retailCeilingCents: 1439 }, { available: false }, { stockQuantity: 0 }]) {
    assert.equal(resolveSupplierOffer({ ...current, supplierOffers: [offer, { ...dm, ...changes }] }, 1, now)?.supplier, "ANB");
  }
  const physical = withCommerceAvailability({ ...current, inventorySource: "PHARMACY" }, now);
  assert.equal(physical.stock, 17);
  assert.equal(physical.price, "99.00");
  assert.equal(physical.promotionalPrice, "98.00");
});

test("DTO público oculta custos e imagem interna, preservando estoque físico", () => {
  const dto = withCommerceAvailability({ ...product, requiresPrescription: true, imageUrl: "/api/admin/fornecedores/imagens/00000000-0000-4000-8000-000000000000.webp", imageAsset: { id: "img" } }, now);
  assert.equal(dto.stock, 17);
  assert.equal(dto.price, "16.00");
  assert.equal(dto.promotionalPrice, null);
  assert.equal(dto.purchaseLimit, 999);
  assert.equal(dto.availableForPurchase, true);
  assert.equal(dto.imageUrl, "/brand/medicamento-ilustrativo.webp");
  assert.equal(dto.imageAsset, null);
  assert.equal("supplierOffers" in dto, false);
  const expired = withCommerceAvailability(product, now + 2000);
  assert.equal(expired.purchaseLimit, 999);
  assert.equal(expired.availableForPurchase, true);
  assert.equal(expired.price, "16.00");
});

test("última oferta expirada mantém preço calculado, datas reais e reservas", () => {
  const expired = { ...offer, observedAt: new Date(now - 7 * 86_400_000), validUntil: new Date(now - 6 * 86_400_000), reservedQuantity: 1, committedQuantity: 1 };
  const current = { ...product, supplierDemandAllowed: true, supplierMarkupBps: 4000, supplierOffers: [expired] };
  const before = structuredClone(current);
  const selected = resolveSupplierOffer(current, 3, now);
  assert.equal(selected?.unitPriceCents, 1400);
  assert.equal(selected?.purchaseLimit, 999);
  assert.equal(resolveSupplierOffer({ ...current, supplierDemandAllowed: false }, 1, now), null);
  assert.equal(withCommerceAvailability(current, now).price, "14.00");
  assert.deepEqual(current, before);
  assert.equal(resolveSupplierOffer({ ...current, supplierOffers: [{ ...expired, stockQuantity: 0 }] }, 1, now), null);
  for (const changes of [{ available: false }, { unitCostCents: 0 }, { validUntil: expired.observedAt }, { validUntil: new Date(now) }, { retailCeilingCents: 1399 }, { eanNormalized: "11234567890125" }]) {
    assert.equal(resolveSupplierOffer({ ...current, supplierOffers: [{ ...expired, ...changes }] }, 1, now), null);
  }
  assert.equal(resolveSupplierOffer({ ...current, requiresPrescription: true, supplierOffers: [{ ...expired, retailCeilingCents: null }] }, 1, now), null);
  assert.equal(resolveSupplierOffer({ ...current, requiresPrescription: true, supplierOffers: [{ ...expired, supplier: "PROFARMA", substitutionTaxCents: null }] }, 1, now), null);
});

test("saldo zero confirmado exclui só o fornecedor consultado e preserva estoque próprio", () => {
  const empty = { ...offer, stockQuantity: 0 };
  const fallback = { ...offer, id: "dm", supplier: "PROFARMA", stockQuantity: 2, substitutionTaxCents: 0, unitCostCents: 1100 };
  const current = { ...product, stock: 0, supplierOffers: [empty, fallback] };
  assert.equal(withCommerceAvailability(current, now).price, "17.60");
  assert.equal(withCommerceAvailability({ ...current, supplierOffers: [empty, { ...fallback, stockQuantity: 0 }] }, now).purchaseLimit, 0);
  assert.equal(withCommerceAvailability({ ...current, inventorySource: "PHARMACY", stock: 2, supplierOffers: [empty] }, now).purchaseLimit, 2);
});

test("oferta atual elegível tem prioridade sobre expirada mais barata", () => {
  const expired = { ...offer, id: "expired", supplier: "ANB", unitCostCents: 500, validUntil: new Date(now) };
  assert.equal(resolveSupplierOffer({ ...product, supplierDemandAllowed: true, supplierOffers: [expired, offer] }, 1, now)?.id, offer.id);
  assert.equal(resolveSupplierOffer({ ...product, supplierDemandAllowed: true, supplierOffers: [{ ...offer, available: false }, expired] }, 1, now)?.id, expired.id);
  assert.equal(resolveSupplierOffer({ ...product, supplierDemandAllowed: true, supplierOffers: [expired] }, 1, now)?.unitPriceCents, 800);
});

test("foto pública Rx permanece interna e o DTO usa ilustração sem alterar compra", () => {
  const dto = withCommerceAvailability({ ...product, requiresPrescription: true, imageUrl: "/uploads/products/approved.webp", imageAsset: { originalName: "internal-source.png" } }, now);
  assert.equal(dto.imageUrl, "/brand/medicamento-ilustrativo.webp");
  assert.equal(dto.imageAsset, null);
  assert.equal(dto.price, "16.00");
  assert.equal(dto.purchaseLimit, 999);
});

test("produto físico legado mantém preço e estoque", () => {
  const dto = withCommerceAvailability({ stock: 3, price: "10.00", promotionalPrice: "9.00" }, now);
  assert.equal(dto.price, "10.00");
  assert.equal(dto.promotionalPrice, "9.00");
  assert.equal(dto.stock, 3);
  assert.equal(dto.purchaseLimit, 3);
  assert.equal(dto.inventorySource, "PHARMACY");
});

test("receita exige teto CMED e não vende quando o acréscimo ultrapassa o limite",()=>{
  assert.equal(resolveSupplierOffer({...product,requiresPrescription:true,supplierOffers:[{...offer,retailCeilingCents:null}]},1,now),null);
  assert.equal(resolveSupplierOffer({...product,requiresPrescription:true,supplierOffers:[{...offer,retailCeilingCents:1599}]},1,now),null);
  assert.equal(resolveSupplierOffer({...product,requiresPrescription:true},1,now)?.unitPriceCents,1600);
});

test("medicamento Profarma sem ST perde para oferta válida do mesmo EAN", () => {
  const pf = { ...offer, id: "pf", supplier: "PROFARMA", unitCostCents: 500 };
  const medicine = { ...product, requiresPrescription: true, supplierOffers: [pf, offer] };
  assert.equal(resolveSupplierOffer(medicine, 1, now)?.supplier, "ANB");
  for (const substitutionTaxCents of [null, undefined, -1, 0.5, NaN]) {
    assert.equal(resolveSupplierOffer({ ...medicine, supplierOffers: [{ ...pf, substitutionTaxCents }] }, 1, now), null);
  }
  for (const substitutionTaxCents of [0, 95]) {
    const approved = resolveSupplierOffer({ ...medicine, supplierOffers: [{ ...pf, substitutionTaxCents }, offer] }, 1, now);
    assert.equal(approved?.supplier, "PROFARMA");
    assert.equal(approved?.unitPriceCents, 800); // Final cost already includes ST.
  }
  assert.equal(resolveSupplierOffer({ ...medicine, supplierOffers: [{ ...pf, substitutionTaxCents: 95, eanNormalized: "11234567890125" }, offer] }, 1, now)?.supplier, "ANB");
  const dto = withCommerceAvailability({ ...medicine, supplierOffers: [pf] }, now);
  assert.equal(dto.availableForPurchase, false);
  assert.equal("substitutionTaxCents" in dto, false);
});

test("trava de ST inclui MIP e preserva perfumaria, fraldas e estoque físico", () => {
  const pf = { ...offer, id: "pf", supplier: "PROFARMA" };
  const classification = { kind: "MEDICINE", medicineClass: "OTHER", ethical: false, otc: true };
  assert.equal(resolveSupplierOffer({ ...product, catalogClassification: classification, supplierOffers: [pf] }, 1, now), null);
  for (const kind of ["PERFUMERY", "HYGIENE"]) {
    assert.equal(resolveSupplierOffer({ ...product, catalogClassification: { ...classification, kind, medicineClass: "UNCLASSIFIED", otc: false }, supplierOffers: [pf] }, 1, now)?.supplier, "PROFARMA");
  }
  const physical = withCommerceAvailability({ ...product, inventorySource: "PHARMACY", requiresPrescription: true, supplierOffers: [pf] }, now);
  assert.equal(physical.stock, 17);
  assert.equal(physical.price, "99.00");
  assert.equal(physical.availableForPurchase, true);
});

test("classe ausente, incompleta ou inválida não comprova dispensa de ST", () => {
  const pf = { ...offer, supplier: "PROFARMA" };
  for (const catalogClassification of [null, undefined, { kind: "MEDICINE" }, { kind: "PERFUMERY" }, { kind: "UNCLASSIFIED", medicineClass: "UNCLASSIFIED", ethical: false, otc: false }]) {
    assert.equal(resolveSupplierOffer({ ...product, catalogClassification, supplierOffers: [pf] }, 1, now), null);
  }
});


test("notify-only blocks physical stock and current/expired supplier demand without leaking the profile", () => {
  for (const inventorySource of ["PHARMACY", "DISTRIBUTOR"] as const) {
    for (const validUntil of [new Date(now + 1000), new Date(now - 1)]) {
      for (const flag of [true, null, "false", 0]) {
        const sale = withCommerceAvailability({ ...product, inventorySource, supplierOffers: [{ ...offer, validUntil }], shippingProfile: { notifyOnlyPendingLogistics: flag } }, now);
        assert.equal(sale.purchaseLimit, 0);
        assert.equal(sale.availableForPurchase, false);
        assert.equal(Object.hasOwn(sale, "shippingProfile"), false);
      }
    }
  }
  assert.equal(withCommerceAvailability({ ...product, inventorySource: "PHARMACY", shippingProfile: {} }, now).purchaseLimit, 17);
});


test("novas compras ignoram DM/GAM/SantaCruz e origem desconhecida, mantendo Avise-me e estoque físico", () => {
  for (const supplier of ["DM", "GAM", "SANTA_CRUZ", "OUTRO", "anb"]) {
    const row = { ...product, supplierOffers: [{ ...offer, supplier, stockQuantity: 2 }] };
    const before = structuredClone(row);
    assert.equal(resolveSupplierOffer(row, 1, now), null);
    const sale = toSaleProduct(row, now);
    assert.equal(sale.availableForPurchase, false);
    assert.equal(sale.supplierDemandAllowed, false);
    assert.equal(sale.stock, 0);
    assert.deepEqual(restockAvailability({ ...row, status: "ACTIVE", deletedAt: null, requiresPrescription: false, isPopularPharmacy: false }, now), { eligible: true, available: false });
    assert.equal(resolvePickupConfirmationOffer({ ...row, supplierOffers: [{ ...row.supplierOffers[0], stockQuantity: 0 }] }, 1, now), null);
    assert.equal(toSaleProduct({ ...row, inventorySource: "PHARMACY" }, now).stock, 17);
    assert.deepEqual(row, before);
  }
});
