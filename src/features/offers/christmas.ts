import { classificationIsConsistent, readClassification } from "@/features/products/catalog-operations";
import { groupCategoryNames, isExplicitInfantCare } from "@/features/products/home-shortcuts";
import { isMedicineProduct } from "@/features/products/product-description";
import { normalizeProductSearch } from "@/features/products/public-search";
import { isWithinWeeklyCampaignCeiling } from "./campaign";
import { isDiscountedOffer } from "./daily-rotation";

export const christmasCampaign = {
  startsAt: Date.parse("2026-12-09T00:00:00-03:00"),
  endsAt: Date.parse("2026-12-26T00:00:00-03:00"),
} as const;

export function isChristmasCampaignActive(now = Date.now()) {
  return now >= christmasCampaign.startsAt && now < christmasCampaign.endsAt;
}

type ChristmasOfferProduct = Parameters<typeof isDiscountedOffer>[0] &
  Parameters<typeof isMedicineProduct>[0] & { name: string; inventorySource?: "PHARMACY" | "DISTRIBUTOR" };

export function canShowChristmasOffer(product: ChristmasOfferProduct) {
  if (product.inventorySource === "DISTRIBUTOR" || !isDiscountedOffer(product) || !isWithinWeeklyCampaignCeiling(product)) return false;
  const classification = readClassification(product.catalogClassification);
  const category = normalizeProductSearch(product.category ?? "");
  const identity = normalizeProductSearch(`${product.name} ${category}`);
  if (isMedicineProduct(product) || groupCategoryNames([{ name: category }], "medicines").length ||
    !classificationIsConsistent(classification, { ...product, requiresPrescription: Boolean(product.requiresPrescription) })) return false;

  // Broad categories such as "Infantil" and "Alimentos" can include NBCAL products.
  const infantFeeding = /\b(mamadeiras?|chupetas?|bicos?|protetor(?:es)? (?:de mamilo|mamilar(?:es)?)|lactentes?|(?:nutricao|alimentacao) infantil|compostos? lacteos?|aptamil|mucilon|nan|enfamil|nestogeno|milnutri|neocate|pregomin|papinhas?)\b/.test(identity);
  const infantIdentity = /\b(infanti(?:l|s)|bebes?|baby)\b/.test(identity);
  const campaignCategory = /\b(higiene|beleza|perfumaria|dermo|dermocosmeticos?|cosmeticos?|cabelos?|cuidados com as? (maos|pele)|maquiagem|desodorantes?|sabonetes?|chocolates?|balas e gomas|biscoitos e snacks)\b/.test(category);
  return !infantFeeding && (!infantIdentity || isExplicitInfantCare(product))
    && (campaignCategory || classification.kind === "HYGIENE" || classification.kind === "PERFUMERY");
}
