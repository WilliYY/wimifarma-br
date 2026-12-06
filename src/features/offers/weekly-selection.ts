import { resolveCommerceTerms, resolveSupplierOffer, type CommerceProduct } from "@/features/supplier-catalog/commerce";
import { brasiliaDay, dailyRank } from "@/features/products/home-collections";
import { groupCategoryNames } from "@/features/products/home-shortcuts";
import { classificationIsConsistent, readClassification } from "@/features/products/catalog-operations";
import { isDiscountedOffer, productOfferDiscount } from "./daily-rotation";
import { isWithinWeeklyCampaignCeiling } from "./campaign";
import { publicProductImageUrl } from "@/features/product-images/private-supplier-policy";
import { pixDiscountCents } from "@/features/payments/pix-discount";
import { permittedShippingServices, requiresPharmacyShippingSupport } from "@/features/shipping/eligibility";
import { correiosCheckoutServiceCodes } from "@/features/shipping/correios-checkout";
import { isKnownShippingService } from "@/features/shipping/cargo-policy";
import { shippingProfileSchema, type ShippingSettings } from "@/features/shipping/schema";
import { prescriptionTypes } from "@/features/products/purchase-policy";

export const WEEKLY_OFFER_TARGET = 200;
const dayMs = 86_400_000;
export const WEEKLY_SUPPLIER_STOCK_MIN = 10;
export const WEEKLY_SUPPLIER_STOCK_MAX_AGE = 3 * dayMs;
export const WEEKLY_STOCK_OBSERVATION_STATUSES = ["DISPLAY_PRICE_ONLY", "UNAVAILABLE", "APPLIED", "DROP_WITHIN_TOLERANCE", "DROP_BASE_KEPT", "WITHDRAWN"] as const;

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

type WeeklyStockObservation = {
  supplier: string;
  eanNormalized: string;
  observedAt: Date;
  stockQuantity: number | null;
  evidenceDigest: string | null;
  displayPriceCents: number | null;
  unitCostCents: number | null;
  status: string;
};

function isWeeklyStockObservation(observation: WeeklyStockObservation) {
  return WEEKLY_STOCK_OBSERVATION_STATUSES.some(status => status === observation.status)
    && /^[a-f0-9]{64}$/.test(observation.evidenceDigest ?? "")
    && Number.isSafeInteger(observation.stockQuantity) && observation.stockQuantity! >= 0;
}

/** Confidence applies only to the supplier currently used to calculate the checkout price. */
export function weeklySupplierConfidence(product: CommerceProduct & {
  category?: string | null;
  supplierQuoteObservations?: readonly WeeklyStockObservation[];
}, now: number, settings: ShippingSettings | null, correiosEnabled: boolean) {
  if (product.inventorySource !== "DISTRIBUTOR" || !publicProductImageUrl(product) ||
    !settings?.enabled || settings.environment !== "production") return 0;
  const shipping = shippingProfileSchema.safeParse(product.shippingProfile);
  const shippingProduct = {
    ...product, name: product.name ?? "", category: product.category ?? null, requiresPrescription: product.requiresPrescription ?? false,
    shippingProfile: product.shippingProfile,
    isPopularPharmacy: product.isPopularPharmacy ?? false, prescriptionType: prescriptionTypes.find(type => type === product.prescriptionType),
  };
  if (!shipping.success || !shipping.data.enabled || requiresPharmacyShippingSupport(shippingProduct) ||
    !shipping.data.cargoKinds?.length || shipping.data.cargoKinds.includes("unspecified")) return 0;
  const configuredServices = settings.serviceIds.filter(id => isKnownShippingService(id) && shipping.data.approvedServiceIds?.includes(id));
  if (!permittedShippingServices(configuredServices, [shippingProduct]).length &&
    !(correiosEnabled && shipping.data.approvedCorreiosServiceCodes?.length &&
      correiosCheckoutServiceCodes(settings, [shippingProduct]).length)) return 0;

  const offer = resolveSupplierOffer({ ...product, supplierDemandAllowed: true }, 1, now);
  if (!offer || offer.stockQuantity === null) return 0;
  const committed = offer.reservedQuantity + offer.committedQuantity;
  const balance = offer.stockQuantity - committed;
  if (balance < WEEKLY_SUPPLIER_STOCK_MIN) return 0;
  const observations = (product.supplierQuoteObservations ?? []).filter(row => row.supplier === offer.supplier
    && row.eanNormalized === offer.eanNormalized && row.observedAt.getTime() >= now - 7 * dayMs
    && row.observedAt.getTime() <= now && isWeeklyStockObservation(row))
    .sort((left, right) => right.observedAt.getTime() - left.observedAt.getTime());
  const latest = observations[0];
  const freshAllocatedOffer = !latest || latest.observedAt < new Date(offer.observedAt)
    ? hasCurrentOfferAvailability(product, now) : false;
  if (freshAllocatedOffer) return 3;
  if (!latest || latest.observedAt.getTime() < now - WEEKLY_SUPPLIER_STOCK_MAX_AGE ||
    latest.stockQuantity! - committed < WEEKLY_SUPPLIER_STOCK_MIN) return 0;

  // Screen prices never set the selling price. They can flag offers for review.
  const observedPrice = latest.displayPriceCents ?? latest.unitCostCents;
  if (!Number.isSafeInteger(observedPrice) || observedPrice! < 1 ||
    observedPrice! >= offer.unitPriceCents - pixDiscountCents(offer.unitPriceCents)) return 0;

  const recentShortage = observations.some(row => row.stockQuantity === 0 && row.observedAt.getTime() >= now - dayMs);
  if (latest.observedAt.getTime() < now - dayMs || recentShortage) return 1;
  const ampleBalance = Math.min(balance, latest.stockQuantity! - committed) >= 50;
  const consecutivePositiveDays = !observations.some(row => row.stockQuantity === 0)
    && observations.some(row => row.stockQuantity! >= WEEKLY_SUPPLIER_STOCK_MIN
      && brasiliaDay(row.observedAt) !== brasiliaDay(latest.observedAt));
  return ampleBalance || consecutivePositiveDays ? 3 : 2;
}

type WeeklyProduct = {
  id: string; stock: number; price: string; promotionalPrice: string | null;
  requiresPrescription?: boolean; prescriptionType?: string; isPopularPharmacy?: boolean;
  category?: string | null; catalogClassification?: unknown; supplierConfidence?: number;
};

function hasMedicineCategory(product: WeeklyProduct) {
  return Boolean(product.category && groupCategoryNames([{ name: product.category }], "medicines").length);
}

export function selectWeeklyOffers<T extends WeeklyProduct>(products: readonly T[], date: Date): T[] {
  const eligible = [...new Map(products.filter(product => {
    const price = Number(product.promotionalPrice ?? product.price);
    const classification = readClassification(product.catalogClassification);
    return product.stock > 0 && Number.isFinite(price) && price > 0 && isWithinWeeklyCampaignCeiling(product) && !product.requiresPrescription && !product.isPopularPharmacy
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
  const chooseByStockConfidence = (rows: T[]) => [3, 2, 1, 0]
    .flatMap(confidence => choose(rows.filter(row => (row.supplierConfidence ?? 0) === confidence)));
  // Real promotions stay ahead of the products selected at their current price.
  const promotions = chooseByStockConfidence(eligible.filter(isDiscountedOffer));
  const featured = highestAdvertisableOffer(promotions);
  if (featured) {
    const index = promotions.indexOf(featured.product);
    promotions.splice(index, 1);
    promotions.unshift(featured.product);
  }
  return [...promotions, ...chooseByStockConfidence(eligible.filter(product => !isDiscountedOffer(product)))].slice(0, WEEKLY_OFFER_TARGET);
}

function highestAdvertisableOffer<T extends WeeklyProduct>(products: readonly T[]) {
  let best: { product: T; discount: number } | null = null;
  for (const product of products) {
    if (readClassification(product.catalogClassification).kind === "MEDICINE" ||
      hasMedicineCategory(product) || !isDiscountedOffer(product)) continue;
    const discount = productOfferDiscount(product);
    if (discount !== null && (!best || discount > best.discount)) best = { product, discount };
  }
  return best;
}

/** Percentage shown on the shortcut for the same available weekly selection. */
export function weeklyOfferDiscount(products: readonly WeeklyProduct[]): number | null {
  return highestAdvertisableOffer(products)?.discount ?? null;
}
