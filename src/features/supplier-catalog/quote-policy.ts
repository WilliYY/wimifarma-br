import { readClassification } from "@/features/products/catalog-operations";

export const CHEAP_ITEM_MAX_BASIS_CENTS = 500;
export const CHEAP_ITEM_MIN_MARKUP_CENTS = 100;

export function readSupplierPricingBasis(value: unknown, ean: string): number | null {
  if (!value || typeof value !== "object" || !("ean" in value) || value.ean !== ean || !("unitCostCents" in value)) return null;
  const cents = value.unitCostCents;
  return typeof cents === "number" && Number.isSafeInteger(cents) && cents > 0 && cents <= 100_000_000 ? cents : null;
}

export function readApprovedCheapItemFloor(value: unknown, ean: string): number | null {
  if (readSupplierPricingBasis(value, ean) === null || !value || typeof value !== "object" || !("cheapItemFloor" in value)) return null;
  const floor = value.cheapItemFloor;
  if (!floor || typeof floor !== "object" || !("version" in floor) || floor.version !== 1 || !("unitPriceCents" in floor)) return null;
  const cents = floor.unitPriceCents;
  return typeof cents === "number" && Number.isSafeInteger(cents) && cents > CHEAP_ITEM_MIN_MARKUP_CENTS &&
    cents <= CHEAP_ITEM_MAX_BASIS_CENTS + CHEAP_ITEM_MIN_MARKUP_CENTS ? cents : null;
}

export function isCheapItemFloorEligibleClassification(classification: unknown): boolean {
  const item = readClassification(classification);
  return ["HYGIENE", "PERFUMERY", "SUPPLEMENT", "FOOD", "OTHER"].includes(item.kind) &&
    item.medicineClass === "UNCLASSIFIED" && !item.ethical && !item.otc;
}

export function isUnusualSupplierIncrease(before: number, after: number): boolean {
  const difference = after - before;
  return difference >= 1500 || (difference >= 50 && difference * 100 >= before * 30);
}
