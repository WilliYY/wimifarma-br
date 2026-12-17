import { z } from "zod";
import { isNotifyOnlyPendingLogistics } from "../products/notify-only";
import { isPickupOnly } from "../products/pickup-only";
import { resolveSupplierOffer, type CommerceProduct } from "../supplier-catalog/commerce";
import { correiosCheckoutServiceCodes } from "./correios-checkout";
import { shippingDraftSchema } from "./product-draft";
import { validateShippingProduct, type ShippingProduct } from "./rules";
import type { ShippingSettings } from "./schema";

const approval = z.object({
  action: z.literal("ANB_ESTIMATED_CORREIOS"),
  productId: z.string().min(1), ean: z.string().regex(/^\d{13}$/), name: z.string().min(1),
  updatedAt: z.iso.datetime(), offerId: z.string().min(1),
  source: z.string().url().startsWith("https://").max(1200),
  form: z.enum(["solid", "drops", "dryInhaler"]),
  originalPackage: z.literal(true), ambientConfirmed: z.literal(true),
  leakageProtectionAndLabel: z.boolean(), serviceApproval: z.tuple([z.literal("03298"), z.literal("03220")]),
  weightGrams: z.number().int().positive(), widthCm: z.number().positive(),
  heightCm: z.number().positive(), lengthCm: z.number().positive(),
}).strict();

type Candidate = CommerceProduct & ShippingProduct & { status: string; deletedAt: Date | null };

/** Explicit, server-side batch review. Caller locks the product/offers and audits the exact plan. */
export function reviewAnbEstimatedShipping(product: Candidate, input: unknown, settings: ShippingSettings, role: string, now = Date.now()) {
  if (role !== "ADMIN") throw new Error("Revisão restrita ao administrador.");
  const item = approval.parse(input);
  const raw = product.shippingProfile;
  const current = shippingDraftSchema.parse(raw);
  if (product.status !== "ACTIVE" || product.deletedAt !== null || product.inventorySource !== "DISTRIBUTOR" ||
    product.prescriptionType !== "ORDINARY" || !product.requiresPrescription || product.isPopularPharmacy ||
    !isPickupOnly(raw) || current.pickupOnly !== true || current.measurementBasis !== "estimated" || isNotifyOnlyPendingLogistics(raw) ||
    product.id !== item.productId || product.ean !== item.ean || product.eanNormalized !== "0" + item.ean ||
    product.name !== item.name || product.updatedAt.toISOString() !== item.updatedAt) {
    throw new Error("Produto fora do escopo ou cadastro alterado.");
  }
  const offer = resolveSupplierOffer(product, 1, now);
  if (!offer || offer.id !== item.offerId || offer.supplier !== "ANB" || !(offer.substitutionTaxCents && offer.substitutionTaxCents > 0)) {
    throw new Error("Exige a mesma oferta ANB elegível, vigente e com ST.");
  }
  const name = product.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const drops = /\b(gotejador|oftalmic\w*|colirio)\b/.test(name);
  const inhaler = /\bpo para inalacao\b/.test(name);
  const solid = /\b(comprimidos?|capsulas?|drageas?)\b/.test(name);
  if (/\b(injet\w*|ampolas?|sprays?|aerossol\w*|nebuliz\w*|suspens\w*|xaropes?|geladeira|termolabil\w*|controlad\w*)\b/.test(name) ||
    (!drops && /\b(solucao|liquido|gotas)\b|\d\s*ml\b/.test(name)) ||
    (drops && (solid || inhaler || !item.leakageProtectionAndLabel)) ||
    (inhaler && !solid) || (!drops && !solid) || item.form !== (drops ? "drops" : inhaler ? "dryInhaler" : "solid")) {
    throw new Error("Forma ou acondicionamento incompatível.");
  }
  if (current.cargoKinds?.some(cargo => cargo !== "medication" && !(drops && cargo === "liquid")) ||
    current.approvedServiceIds?.length || (raw && typeof raw === "object" && "approvedCorreiosServiceCodes" in raw)) {
    throw new Error("Exige revisão separada das restrições preexistentes.");
  }
  if (!current.weightGrams || !current.widthCm || !current.heightCm || !current.lengthCm ||
    item.weightGrams < current.weightGrams || item.widthCm < current.widthCm ||
    item.heightCm < current.heightCm || item.lengthCm < current.lengthCm) {
    throw new Error("A estimativa vigente deve estar completa e não pode ser reduzida.");
  }
  const profile = {
    anbCurrentOfferRequired: true, enabled: true, transportReviewed: true, measurementBasis: "estimated",
    weightGrams: item.weightGrams, widthCm: item.widthCm, heightCm: item.heightCm, lengthCm: item.lengthCm,
    reference: current.reference, cargoKinds: drops ? ["medication", "liquid"] : ["medication"],
    approvedServiceIds: [], approvedCorreiosServiceCodes: item.serviceApproval,
  };
  const reviewed = { ...product, shippingProfile: profile };
  validateShippingProduct(reviewed);
  if (correiosCheckoutServiceCodes(settings, [reviewed]).length !== 2 ||
    resolveSupplierOffer(reviewed, 1, now)?.id !== item.offerId) throw new Error("Serviço ou oferta indisponível.");
  return profile;
}
