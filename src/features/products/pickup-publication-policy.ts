import { resolveSupplierOffer, type CommerceProduct } from "@/features/supplier-catalog/commerce";
import { requiresPharmacyShippingSupport } from "@/features/shipping/eligibility";
import { shippingDraftSchema } from "@/features/shipping/product-draft";
import { isNotifyOnlyPendingLogistics } from "./notify-only";
import { ProductMutationError } from "./mutations";
import { pickupOnlyProfile } from "./pickup-only";
import type { PrescriptionType } from "./purchase-policy";

/** Called under catalog/product locks, with effective identity and commercial fields. */
export function approvePickupOnlyPublication(current: { status: string; inventorySource: string; shippingProfile?: unknown },
  next: CommerceProduct & { status: string; category: string | null; requiresPrescription: boolean; prescriptionType: PrescriptionType; isPopularPharmacy: boolean },
  role: string | undefined, identityChanged: boolean, now = Date.now()) {
  if (role !== "ADMIN") throw new ProductMutationError("Somente ADMIN pode publicar para retirada exclusiva.", 403);
  if (current.status !== "DRAFT" || next.status !== "ACTIVE" || current.inventorySource !== "DISTRIBUTOR" ||
    next.inventorySource !== "DISTRIBUTOR" || identityChanged || isNotifyOnlyPendingLogistics(current.shippingProfile) ||
    requiresPharmacyShippingSupport(next)) {
    throw new ProductMutationError("Retirada exclusiva exige rascunho de distribuidor com identidade preservada, sem bloqueio ou atendimento assistido.");
  }
  // No demand/expired fallback and no fabricated allocation: require an eligible ANB offer now.
  const offer = resolveSupplierOffer({ ...next, supplierDemandAllowed: false,
    shippingProfile: pickupOnlyProfile(), supplierOffers: next.supplierOffers?.filter(item => item.supplier === "ANB") }, 1, now);
  if (!offer) throw new ProductMutationError("Retirada exclusiva exige oferta ANB elegível e vigente, com preço e disponibilidade conferidos.");
  const planned = shippingDraftSchema.safeParse(current.shippingProfile);
  // Existing estimates remain planning evidence, with no claim of measurement or carrier approval.
  const profile = planned.success && planned.data.measurementBasis === "estimated"
    ? { ...current.shippingProfile as typeof planned.data, pickupOnly: true as const, enabled: false as const, transportReviewed: false as const }
    : pickupOnlyProfile();
  return { profile, offerId: offer.id };
}
