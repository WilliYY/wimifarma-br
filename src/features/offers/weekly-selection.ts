import { resolveCommerceTerms, resolveSupplierOffer, type CommerceProduct } from "@/features/supplier-catalog/commerce";
import { brasiliaDay, dailyRank } from "@/features/products/home-collections";
import { groupCategoryNames } from "@/features/products/home-shortcuts";
import { classificationIsConsistent, readClassification } from "@/features/products/catalog-operations";
import { isDiscountedOffer } from "./daily-rotation";

export const WEEKLY_OFFER_TARGET = 200;

/** Monday's local calendar date, independent of the server timezone. */
export function brasiliaWeek(date: Date) {
  const local = new Date(`${brasiliaDay(date)}T12:00:00Z`);
  local.setUTCDate(local.getUTCDate() - (local.getUTCDay() + 6) % 7);
  return local.toISOString().slice(0, 10);
}

/** The offers showcase does not advertise the older on-demand fallback as current stock. */
export function hasCurrentOfferAvailability(product: CommerceProduct, now: number) {
  if ((product.inventorySource ?? "PHARMACY") === "PHARMACY") return resolveCommerceTerms(product, now).availableForPurchase;
  const pricedOffer = resolveSupplierOffer({ ...product, supplierDemandAllowed: true }, 1, now);
  if (!pricedOffer || pricedOffer.stockQuantity === null || pricedOffer.stockQuantity < 1) return false;
  // A verified offer from a second distributor does not validate the displayed price.
  return Boolean(resolveSupplierOffer({ ...product, supplierDemandAllowed: false, supplierOffers: [pricedOffer] }, 1, now));
}

type WeeklyProduct = {
  id: string; stock: number; price: string; promotionalPrice: string | null;
  requiresPrescription?: boolean; prescriptionType?: string; isPopularPharmacy?: boolean;
  category?: string | null; catalogClassification?: unknown;
};

function hasMedicineCategory(product: WeeklyProduct) {
  return Boolean(product.category && groupCategoryNames([{ name: product.category }], "medicines").length);
}

export function selectWeeklyOffers<T extends WeeklyProduct>(products: readonly T[], date: Date): T[] {
  const eligible = [...new Map(products.filter(product => {
    const price = Number(product.promotionalPrice ?? product.price);
    const classification = readClassification(product.catalogClassification);
    return product.stock > 0 && Number.isFinite(price) && price > 0 && !product.requiresPrescription && !product.isPopularPharmacy
      && (!product.prescriptionType || product.prescriptionType === "UNREVIEWED")
      && classificationIsConsistent(classification, { ...product, requiresPrescription: Boolean(product.requiresPrescription), isPopularPharmacy: Boolean(product.isPopularPharmacy) })
      && (classification.kind === "MEDICINE" ? classification.otc : !hasMedicineCategory(product));
  }).map(product => [product.id, product])).values()];
  const week = brasiliaWeek(date);
  const weekNumber = Math.floor(Date.parse(week) / (7 * 86_400_000));
  const rotate = (rows: T[]) => {
    const ordered = rows.sort((a, b) => dailyRank("weekly-offers", a.id) - dailyRank("weekly-offers", b.id) || a.id.localeCompare(b.id));
    const step = Math.max(1, Math.floor(ordered.length / 4));
    const offset = ordered.length ? (((weekNumber * step) % ordered.length) + ordered.length) % ordered.length : 0;
    return [...ordered.slice(offset), ...ordered.slice(0, offset)];
  };
  const choose = (rows: readonly T[]) => {
    const generic: T[] = [];
    const perfumery: T[] = [];
    const others: T[] = [];
    for (const product of rows) {
      const classification = readClassification(product.catalogClassification);
      if (classification.kind === "MEDICINE" && classification.medicineClass === "GENERIC") {
        generic.push(product);
      } else if (classification.kind !== "MEDICINE" && (classification.kind === "PERFUMERY" ||
        (product.category && groupCategoryNames([{ name: product.category }], "beauty").length))) {
        perfumery.push(product);
      } else {
        others.push(product);
      }
    }
    const genericWeek = rotate(generic);
    const perfumeryWeek = rotate(perfumery);
    const mixed: T[] = [];
    for (let i = 0; i < Math.max(genericWeek.length, perfumeryWeek.length); i++) {
      if (genericWeek[i]) mixed.push(genericWeek[i]);
      if (perfumeryWeek[i]) mixed.push(perfumeryWeek[i]);
    }
    return [...mixed, ...rotate(others)];
  };
  // Real promotions stay ahead of the products selected at their current price.
  return [...choose(eligible.filter(isDiscountedOffer)), ...choose(eligible.filter(product => !isDiscountedOffer(product)))].slice(0, WEEKLY_OFFER_TARGET);
}

/** Public claim from the unfiltered weekly selection. A fractional discount never rounds up. */
export function weeklyOfferDiscount(products: readonly WeeklyProduct[]): number | null {
  let maximum = 0;
  for (const product of products) {
    if (readClassification(product.catalogClassification).kind === "MEDICINE" ||
      hasMedicineCategory(product) || !isDiscountedOffer(product)) continue;
    const price = Math.round(Number(product.price) * 100);
    const sale = Math.round(Number(product.promotionalPrice) * 100);
    if (sale <= 0 || sale >= price) continue;
    maximum = Math.max(maximum, Math.floor((price - sale) * 100 / price));
  }
  return maximum || null;
}
