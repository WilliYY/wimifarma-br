import assert from "node:assert/strict";
import test from "node:test";
import { brasiliaWeek, selectWeeklyOffers, hasCurrentOfferAvailability, weeklyOfferDiscount } from "./weekly-selection";

const date = new Date("2026-12-01T15:00:00Z");
const product = (id: string) => ({ id, stock: 2, price: "20", promotionalPrice: null as string | null });

test("semana começa segunda à meia-noite de Brasília, inclusive na virada do ano", () => {
  assert.equal(brasiliaWeek(new Date("2026-12-07T02:59:59Z")), "2026-11-30");
  assert.equal(brasiliaWeek(new Date("2026-12-07T03:00:00Z")), "2026-12-07");
  assert.equal(brasiliaWeek(new Date("2027-01-01T12:00:00Z")), "2026-12-28");
});

test("prioriza descontos reais e completa até 200 sem alterar preços nem duplicar IDs", () => {
  const rows = Array.from({ length: 260 }, (_, i) => product(String(i)));
  rows[259].promotionalPrice = "15";
  const before = JSON.stringify(rows);
  const result = selectWeeklyOffers([...rows, rows[0]], date);
  assert.equal(result.length, 200);
  assert.equal(result[0].id, "259");
  assert.equal(new Set(result.map(row => row.id)).size, 200);
  assert.equal(JSON.stringify(rows), before);
  assert.deepEqual(result, selectWeeklyOffers([...rows].reverse(), new Date("2026-12-06T20:00:00Z")));
  const nextWeek = selectWeeklyOffers(rows, new Date("2026-12-07T03:00:00Z"));
  const currentIds = new Set(result.map(row => row.id));
  assert.ok(nextWeek.filter(row => !currentIds.has(row.id)).length >= 30);
});

test("catálogo curto não inventa estoque e exclui controlados, receita e valores inválidos", () => {
  const valid = product("valid");
  assert.deepEqual(selectWeeklyOffers([valid, { ...valid, id: "zero", stock: 0 },
    { ...valid, id: "controlled", prescriptionType: "CONTROLLED" },
    { ...valid, id: "rx", requiresPrescription: true },
    { ...valid, id: "popular", isPopularPharmacy: true },
    { ...valid, id: "invalid", price: "NaN" }, { ...valid, id: "free", price: "0" }], date), [valid]);
  assert.deepEqual(selectWeeklyOffers([], date), []);
});

test("encomenda sem prova vigente não participa mesmo com saldo de vitrine", () => {
  const now = date.getTime();
  const base = { ...product("supplier"), inventorySource: "DISTRIBUTOR" as const, ean: "1234567890128" };
  const offer = { id: "offer", supplier: "ANB", eanNormalized: "01234567890128", unitCostCents: 1000,
    available: true, stockQuantity: 5, allocationQuantity: 5, reservedQuantity: 0, committedQuantity: 0,
    observedAt: new Date(now - 60_000), validUntil: new Date(now + 60_000) };
  assert.equal(hasCurrentOfferAvailability(base, now), false);
  assert.equal(hasCurrentOfferAvailability({ ...base, supplierOffers: [offer] }, now), true);
  assert.equal(hasCurrentOfferAvailability({ ...base, supplierOffers: [{ ...offer, validUntil: new Date(now) }] }, now), false);
  assert.equal(hasCurrentOfferAvailability({ ...base, supplierOffers: [{ ...offer, allocationQuantity: 0 }] }, now), false);
  assert.equal(hasCurrentOfferAvailability({ ...base, supplierOffers: [{ ...offer, stockQuantity: null }] }, now), false);
  const unconfirmedCheaperOffer = { ...offer, id: "cheaper", supplier: "PROFARMA", unitCostCents: 600, substitutionTaxCents: 0, stockQuantity: null };
  assert.equal(hasCurrentOfferAvailability({ ...base, supplierOffers: [offer, unconfirmedCheaperOffer] }, now), false);
  assert.equal(hasCurrentOfferAvailability({ ...base, supplierOffers: [offer, { ...unconfirmedCheaperOffer, stockQuantity: 2 }] }, now), true);
  assert.equal(hasCurrentOfferAvailability({ ...base, inventorySource: "PHARMACY", stock: 2 }, now), true);
});

test("PMC isolado não é promoção e fica depois do desconto real da loja", () => {
  const referenceOnly = { ...product("pmc-only"), catalogClassification: { kind: "MEDICINE", medicineClass: "OTHER", ethical: false, otc: true },
    pmcReference: { amountCents: 10000, column: "PMC 20%", publishedOn: "2026-12-01", sourceUrl: "https://www.gov.br/anvisa", presentation: "Sintética", laboratory: "Sintético", registration: "123", rates: [] } };
  const promotion = { ...product("promotion"), promotionalPrice: "19" };
  const before = JSON.stringify([referenceOnly, promotion]);
  assert.deepEqual(selectWeeklyOffers([referenceOnly, promotion], date).map(row => row.id), ["promotion", "pmc-only"]);
  const referenceRows = Array.from({ length: 20 }, (_, index) => ({ ...referenceOnly, id: `pmc-${index}` }));
  for (const observedAt of [date, new Date("2026-12-08T15:00:00Z")]) {
    assert.equal(selectWeeklyOffers([...referenceRows, promotion], observedAt)[0].id, "promotion");
  }
  assert.equal(JSON.stringify([referenceOnly, promotion]), before);
});

const perfume = { kind: "PERFUMERY", medicineClass: "UNCLASSIFIED", ethical: false, otc: false };
const generic = { kind: "MEDICINE", medicineClass: "GENERIC", ethical: false, otc: true };

test("mistura genéricos isentos e perfumaria entre ofertas equivalentes e limita a seleção a 200", () => {
  const other = Array.from({ length: 230 }, (_, i) => product(`other-${i}`));
  const perfumery = Array.from({ length: 230 }, (_, i) => ({ ...product(`perfume-${i}`), catalogClassification: perfume }));
  const generics = Array.from({ length: 40 }, (_, i) => ({ ...product(`generic-${i}`), catalogClassification: generic }));
  const prescription = { ...product("rx"), catalogClassification: { ...generic, otc: false }, requiresPrescription: true };
  const ambiguousGeneric = { ...product("unclassified-generic"), category: "Genéricos", promotionalPrice: "1" };
  const promotion = { ...product("real-promotion"), promotionalPrice: "12" };
  const rows = [...other, ...perfumery, ...generics, prescription, ambiguousGeneric, promotion];
  const result = selectWeeklyOffers(rows, date);
  assert.equal(result.length, 200);
  assert.equal(result[0].id, "real-promotion");
  assert.deepEqual(result.slice(1, 5).map(item => item.id.split("-")[0]), ["generic", "perfume", "generic", "perfume"]);
  assert.equal(result.filter(item => item.id.startsWith("generic-")).length, 40);
  assert.ok(result.slice(1).every(item => /^(generic|perfume)-/.test(item.id)));
  assert.deepEqual(selectWeeklyOffers(rows.slice().reverse(), date), result);
  const nextWeek = selectWeeklyOffers(rows, new Date("2026-12-07T03:00:00Z"));
  const previous = new Set(result.map(item => item.id));
  assert.ok(nextWeek.some(item => !previous.has(item.id)));
});

test("o selo usa o desconto real da seleção sem arredondar para 90 nem anunciar medicamentos", () => {
  const generic90 = { ...product("generic"), promotionalPrice: "1", catalogClassification: generic };
  const unidentifiedMedicine = { ...product("unconfirmed"), promotionalPrice: "1", category: "Genéricos" };
  const almost90 = { ...product("almost"), price: "100", promotionalPrice: "10.01", catalogClassification: perfume };
  const exactly90 = { ...almost90, id: "exact", promotionalPrice: "10" };
  const soldOut = { ...exactly90, id: "sold-out", stock: 0, promotionalPrice: "1" };
  assert.equal(weeklyOfferDiscount([generic90, unidentifiedMedicine, product("current"), soldOut]), null);
  assert.equal(weeklyOfferDiscount([generic90, almost90, soldOut]), 89);
  assert.equal(weeklyOfferDiscount([exactly90]), 90);
});
