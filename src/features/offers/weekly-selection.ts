import { resolveCommerceTerms, resolveSupplierOffer, type CommerceProduct } from "@/features/supplier-catalog/commerce";
import { brasiliaDay, dailyRank } from "@/features/products/home-collections";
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

export function selectWeeklyOffers<T extends WeeklyProduct>(products: readonly T[], date: Date): T[] {
  const eligible = [...new Map(products.filter(product => {
    const price = Number(product.promotionalPrice ?? product.price);
    const classification = readClassification(product.catalogClassification);
    return product.stock > 0 && Number.isFinite(price) && price > 0 && !product.requiresPrescription && !product.isPopularPharmacy
      && (!product.prescriptionType || product.prescriptionType === "UNREVIEWED")
      && classificationIsConsistent(classification, { ...product, requiresPrescription: Boolean(product.requiresPrescription), isPopularPharmacy: Boolean(product.isPopularPharmacy) })
      && (classification.kind !== "MEDICINE" || classification.otc)
      && !(classification.kind === "UNCLASSIFIED" && /medicamentos?/i.test(product.category ?? ""));
  }).map(product => [product.id, product])).values()];
  const week = brasiliaWeek(date);
  const weekNumber = Math.floor(Date.parse(week) / (7 * 86_400_000));
  const rotate = (rows: T[]) => {
    const ordered = rows.sort((a, b) => dailyRank("weekly-offers", a.id) - dailyRank("weekly-offers", b.id) || a.id.localeCompare(b.id));
    const step = Math.max(1, Math.floor(ordered.length / 4));
    const offset = ordered.length ? (((weekNumber * step) % ordered.length) + ordered.length) % ordered.length : 0;
    return [...ordered.slice(offset), ...ordered.slice(0, offset)];
  };
  // Promotions remain promotions. Other selected items retain their actual current price.
  return [...rotate(eligible.filter(isDiscountedOffer)), ...rotate(eligible.filter(product => !isDiscountedOffer(product)))].slice(0, WEEKLY_OFFER_TARGET);
}
