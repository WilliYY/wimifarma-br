import { requiresPurchaseAssistance, type ProductPurchaseRules } from "@/features/products/purchase-policy";

export type MiaubyAvailability = "AVAILABLE" | "ON_DEMAND" | "UNAVAILABLE" | "ASSISTED";

export const miaubyAvailabilityLabels: Record<MiaubyAvailability, string> = {
  AVAILABLE: "Disponível na farmácia",
  ON_DEMAND: "Disponibilidade a confirmar",
  UNAVAILABLE: "Indisponível",
  ASSISTED: "Atendimento com farmacêutico",
};

/** Receives canonical public commerce terms; never infers stock from price. */
export function miaubyCatalogAvailability(product: ProductPurchaseRules & {
  inventorySource?: "PHARMACY" | "DISTRIBUTOR";
  availableForPurchase: boolean;
}) {
  const availability: MiaubyAvailability = !product.availableForPurchase ? "UNAVAILABLE"
    : requiresPurchaseAssistance(product) ? "ASSISTED"
      : product.inventorySource === "DISTRIBUTOR" ? "ON_DEMAND" : "AVAILABLE";
  const notices = availability === "UNAVAILABLE" ? ["Indisponível no momento. Consulte a equipe."]
    : availability === "ON_DEMAND" ? ["Reconfirmar disponibilidade, preço e prazo com a equipe antes do atendimento."]
      : availability === "ASSISTED" ? ["Consulte o farmacêutico para conferir disponibilidade e atendimento."] : [];
  if (product.prescriptionType === "ANTIMICROBIAL") notices.push("Exige envio da receita para pré-análise e conferência pelo farmacêutico antes da dispensação.");
  else if (product.requiresPrescription) notices.push("A receita deve ser conferida pelo farmacêutico antes da dispensação.");
  return { availability, availabilityNotice: notices.join(" ") };
}
