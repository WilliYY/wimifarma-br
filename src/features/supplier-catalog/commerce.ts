import { isNotifyOnlyPendingLogistics } from "@/features/products/notify-only";
import { isPickupOnly, requiresCurrentAnbOffer } from "@/features/products/pickup-only";
import { publicProductImageUrl, publicProductImageUrls } from "@/features/product-images/private-supplier-policy";
import { priceWithMarkup } from "@/features/supplier-planning/planning";
import { prescriptionTypes, requiresPurchaseAssistance } from "@/features/products/purchase-policy";
import { MAX_ORDER_ITEM_QUANTITY } from "@/features/products/quantity";
import { hasRequiredSupplierTax, requiresSupplierTaxEvidence } from "@/features/supplier-planning/tax-eligibility";
import { normalizeGtin } from "@/features/products/gtin";
import { readClassification } from "@/features/products/catalog-operations";
import { resolveCmedReference, type PublicPmcReference } from "@/features/products/cmed-reference";
import { normalizeVerifiedMedicineProduct } from "@/features/products/medicine-presentation";
import { isCheapItemFloorEligibleClassification, readApprovedCheapItemFloor, readSupplierPricingBasis } from "./quote-policy";

export { normalizeGtin, gtinVariants } from "@/features/products/gtin";

export const supplierOfferInclude = { supplierOffers: true, supplierMarkupBps: true, supplierPricingBasis: true, catalogClassification: true, shippingProfile: true } as const;

export type SupplierCommerceOffer = {
  id: string;
  supplier: string;
  eanNormalized: string;
  unitCostCents: number;
  substitutionTaxCents?: number | null;
  retailCeilingCents?: number | null;
  available: boolean;
  stockQuantity: number | null;
  allocationQuantity: number;
  reservedQuantity: number;
  committedQuantity: number;
  observedAt: Date | string;
  validUntil: Date | string;
};

export type CommerceProduct = {
  name?: string;
  brand?: string | null;
  activeIngredients?: string[];
  shippingProfile?: unknown;
  supplierDemandAllowed?: boolean;
  catalogClassification?: unknown;
  imageAssetId?: string | null;
  supplierMarkupBps?: number;
  supplierPricingBasis?: unknown;
  inventorySource?: "PHARMACY" | "DISTRIBUTOR";
  ean?: string | null;
  eanNormalized?: string | null;
  stock: number;
  price: unknown;
  promotionalPrice?: unknown;
  requiresPrescription?: boolean;
  prescriptionType?: string;
  isPopularPharmacy?: boolean;
  imageUrl?: string | null;
  imageUrls?: string[];
  imageAsset?: unknown;
  supplierOffers?: SupplierCommerceOffer[];
  cmedReference?: unknown;
};

export const PURCHASE_SUPPLIERS = ["ANB", "PROFARMA"] as const;

export function isPurchaseSupplier(supplier: string) {
  return PURCHASE_SUPPLIERS.some(allowed => allowed === supplier);
}

type SupplierOfferProduct = Pick<CommerceProduct, "ean" | "eanNormalized" | "supplierOffers" | "requiresPrescription" | "prescriptionType" | "isPopularPharmacy" | "supplierMarkupBps" | "supplierPricingBasis" | "supplierDemandAllowed" | "catalogClassification" | "shippingProfile">;
type SupplierOfferOptions = { allowZeroStockForPickupConfirmation?: boolean };

export function resolveSupplierOffer(product: SupplierOfferProduct, quantity = 1, now = Date.now(), options?: SupplierOfferOptions) {
  return resolveOffer(product, quantity, now, options);
}

/** Technical validation for recorded observations; never authorizes a new purchase. */
export function resolveSupplierObservationOffer(product: SupplierOfferProduct, quantity = 1, now = Date.now()) {
  return resolveOffer(product, quantity, now, undefined, { observationOnly: true });
}

/** Call only after validating this order's ACTIVE reservation and exact offer. */
export function resolveReservedSupplierPaymentOffer(product: SupplierOfferProduct, reservedOfferId: string, quantity = 1, now = Date.now()) {
  return resolveOffer(product, quantity, now, undefined, { reservedOfferId });
}

function resolveOffer(product: SupplierOfferProduct, quantity: number, now: number, options?: SupplierOfferOptions,
  context?: { observationOnly?: boolean; reservedOfferId?: string }) {
  if (isNotifyOnlyPendingLogistics(product.shippingProfile)) return null;
  const currentAnbOfferRequired = requiresCurrentAnbOffer(product.shippingProfile);
  if (currentAnbOfferRequired) {
    product = { ...product, supplierDemandAllowed: false };
    options = undefined;
  }
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_ORDER_ITEM_QUANTITY || !Number.isFinite(now)) return null;
  const markup = product.supplierMarkupBps ?? 6000;
  if (!Number.isSafeInteger(markup) || markup < 0 || markup > 10000) return null;
  const ean = normalizeGtin(product.eanNormalized ?? product.ean);
  if (!ean) return null;
  const basis = readSupplierPricingBasis(product.supplierPricingBasis, ean);
  const approvedFloor = !product.requiresPrescription && !product.isPopularPharmacy &&
    (!product.prescriptionType || product.prescriptionType === "UNREVIEWED") && isCheapItemFloorEligibleClassification(product.catalogClassification)
    ? readApprovedCheapItemFloor(product.supplierPricingBasis, ean) : null;
  const isMedicine = requiresSupplierTaxEvidence(product);
  // Prefer current eligible observations. For the demand policy, retain the last
  // structurally valid offer without rewriting its dates or inventory accounting.
  // Zero stock is usable only by the pickup request that the pharmacy confirms.
  return (product.supplierOffers ?? []).flatMap(offer => {
    if (currentAnbOfferRequired && (offer.supplier !== "ANB" || offer.stockQuantity === null || offer.stockQuantity < 1)) return [];
    if (!isPurchaseSupplier(offer.supplier) && !context?.observationOnly &&
      (!context?.reservedOfferId || offer.id !== context.reservedOfferId)) return [];
    const observedAt = new Date(offer.observedAt).getTime();
    const validUntil = new Date(offer.validUntil).getTime();
    if (!offer.available || (offer.stockQuantity === 0 && !options?.allowZeroStockForPickupConfirmation) || !hasRequiredSupplierTax(offer, isMedicine) || normalizeGtin(offer.eanNormalized) !== ean ||
      !Number.isSafeInteger(offer.unitCostCents) || offer.unitCostCents < 1 || offer.unitCostCents > 100_000_000 ||
      !Number.isFinite(observedAt) || !Number.isFinite(validUntil) || observedAt > now ||
      (validUntil <= now && product.supplierDemandAllowed !== true) ||
      validUntil <= observedAt || validUntil - observedAt > 86_400_000 ||
      [offer.allocationQuantity, offer.reservedQuantity, offer.committedQuantity].some(value => !Number.isSafeInteger(value) || value < 0) ||
      (offer.stockQuantity !== null && (!Number.isSafeInteger(offer.stockQuantity) || offer.stockQuantity < 0))) return [];
    const pricingBaseCents = Math.max(basis ?? 0, offer.unitCostCents);
    const unitPriceCents = Math.max(priceWithMarkup(pricingBaseCents, markup), approvedFloor ?? 0);
    if (product.requiresPrescription && (!Number.isSafeInteger(offer.retailCeilingCents) || offer.retailCeilingCents! < 1)) return [];
    if (offer.retailCeilingCents != null && (!Number.isSafeInteger(offer.retailCeilingCents) || unitPriceCents > offer.retailCeilingCents)) return [];
    // The owner accepts supplier fulfilment above observed quantities. Keep the
    // observation and accounting intact; this limit bounds protocol/money only.
    const purchaseLimit = product.supplierDemandAllowed ? MAX_ORDER_ITEM_QUANTITY : Math.max(0, Math.min(offer.allocationQuantity, offer.stockQuantity ?? offer.allocationQuantity) - offer.reservedQuantity - offer.committedQuantity);
    if (purchaseLimit < quantity) return [];
    return [{ ...offer, purchaseLimit, unitPriceCents, pricingBaseCents,
      ...(approvedFloor !== null ? { approvedCheapItemFloorCents: approvedFloor } : {}) }];
  }).sort((a, b) => Number(new Date(a.validUntil).getTime() <= now) - Number(new Date(b.validUntil).getTime() <= now)
    || a.unitCostCents - b.unitCostCents || a.supplier.localeCompare(b.supplier) || a.id.localeCompare(b.id))[0] ?? null;
}

export function withCommerceAvailability<T extends CommerceProduct>(product: T, now = Date.now()): Omit<T, "shippingProfile" | "supplierMarkupBps" | "supplierPricingBasis" | "supplierOffers" | "price" | "promotionalPrice" | "inventorySource" | "imageUrl" | "imageUrls" | "imageAsset" | "imageAssetId" | "cmedReference"> & {
  inventorySource: "PHARMACY" | "DISTRIBUTOR"; supplierDemandAllowed?: boolean; price: string; promotionalPrice: string | null;
  pickupOnly?: boolean;
  purchaseLimit: number; availableForPurchase: boolean; imageUrl: string | null; imageUrls: string[]; imageAsset?: unknown;
  pmcReference: PublicPmcReference | null;
} {
  const { shippingProfile: _shipping, supplierMarkupBps: _markup, supplierPricingBasis: _basis, supplierOffers: _privateOffers, price: _price, promotionalPrice: _promo, inventorySource: _source, imageUrl: _image, imageUrls: _images, imageAsset: _asset, imageAssetId: _assetId, cmedReference: _cmed, ...safe } = product;
  void [_shipping, _markup, _basis, _privateOffers, _price, _promo, _source, _image, _images, _asset, _assetId, _cmed];
  const inventorySource = product.inventorySource ?? "PHARMACY";
  const imageUrl = publicProductImageUrl(product);
  const pmcReference = !product.isPopularPharmacy && readClassification(product.catalogClassification).kind === "MEDICINE"
    ? resolveCmedReference(product.cmedReference, product.eanNormalized ?? product.ean, now) : null;
  const terms = resolveCommerceTerms(product, now);
  if (inventorySource === "PHARMACY") return {
    ...safe, ...(isPickupOnly(product.shippingProfile) ? { pickupOnly: true } : {}), inventorySource, pmcReference, supplierDemandAllowed: false, imageUrl, imageUrls: publicProductImageUrls(product), imageAsset: imageUrl && !product.requiresPrescription ? product.imageAsset : null, ...terms,
  };
  return {
    ...safe, ...(isPickupOnly(product.shippingProfile) ? { pickupOnly: true } : {}), inventorySource, pmcReference, supplierDemandAllowed: !requiresCurrentAnbOffer(product.shippingProfile) && terms.availableForPurchase, imageUrl, imageUrls: publicProductImageUrls(product), imageAsset: null, ...terms,
  };
}

/** Shared by lightweight catalog ordering and the public sale DTO. */
export function resolveCommerceTerms(product: CommerceProduct, now = Date.now()) {
  if ((product.inventorySource ?? "PHARMACY") === "PHARMACY") {
    const held = isNotifyOnlyPendingLogistics(product.shippingProfile);
    return { purchaseLimit: held ? 0 : Math.max(0, product.stock), availableForPurchase: !held && product.stock > 0,
      price: String(product.price), promotionalPrice: product.promotionalPrice == null ? null : String(product.promotionalPrice) };
  }
  const offer = resolveSupplierOffer({ ...product, supplierDemandAllowed: true }, 1, now);
  return { purchaseLimit: offer?.purchaseLimit ?? 0, availableForPurchase: Boolean(offer),
    price: offer ? (offer.unitPriceCents / 100).toFixed(2) : String(product.price), promotionalPrice: null };
}

/** Legacy sale DTOs call their purchase limit `stock`; the database stock remains physical. */
export function toSaleProduct<T extends CommerceProduct>(product: T, now = Date.now()) {
  const sale = withCommerceAvailability(product, now);
  return normalizeVerifiedMedicineProduct({ ...sale, stock: sale.purchaseLimit });
}

/** Offers usable for manual pickup when no regular purchase can be made. */
export function resolvePickupConfirmationOffer(product: CommerceProduct, quantity = 1, now = Date.now()) {
  if (product.inventorySource !== "DISTRIBUTOR" || requiresPurchaseAssistance({
    requiresPrescription: product.requiresPrescription ?? false,
    isPopularPharmacy: product.isPopularPharmacy ?? false,
    prescriptionType: prescriptionTypes.find(type => type === product.prescriptionType),
  })) return null;
  const candidate = { ...product, supplierDemandAllowed: true };
  if (resolveSupplierOffer(candidate, 1, now)) return null;
  return resolveSupplierOffer({ ...candidate, supplierOffers: product.supplierOffers?.filter(offer => offer.stockQuantity === 0) },
    quantity, now, { allowZeroStockForPickupConfirmation: true });
}

export function toPickupSaleProduct<T extends CommerceProduct>(product: T, now = Date.now()) {
  // New pickups share the storefront's availability. Existing requests retain their saved status.
  return { ...toSaleProduct(product, now), pickupRequiresConfirmation: false };
}
