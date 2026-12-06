/** Limite definido pela loja para a campanha semanal. */
export const WEEKLY_CAMPAIGN_CEILING_PERCENT = 90;

export function isWithinWeeklyCampaignCeiling(product: { price: string; promotionalPrice: string | null }) {
  if (product.promotionalPrice === null) return true;
  const regularCents = Math.round(Number(product.price) * 100);
  const saleCents = Math.round(Number(product.promotionalPrice) * 100);
  return Number.isSafeInteger(regularCents) && regularCents > 0 && Number.isSafeInteger(saleCents)
    && saleCents * 100 >= regularCents * (100 - WEEKLY_CAMPAIGN_CEILING_PERCENT);
}
