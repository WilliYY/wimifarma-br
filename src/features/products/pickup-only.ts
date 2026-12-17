/** Read before parsing profiles: malformed declarations also block delivery. */
export function isPickupOnly(profile: unknown): boolean {
  return profile !== null && typeof profile === "object" &&
    Object.hasOwn(profile, "pickupOnly");
}

/** Keep current ANB supply mandatory after a separate transport approval. */
export function requiresCurrentAnbOffer(profile: unknown): boolean {
  return isPickupOnly(profile) || (profile !== null && typeof profile === "object" &&
    Object.hasOwn(profile, "anbCurrentOfferRequired"));
}

/** Ordinary edits never release the delivery restriction. */
export function preservePickupOnly(current: unknown, next: unknown): unknown {
  if (next === undefined || !requiresCurrentAnbOffer(current)) return next;
  if (!isPickupOnly(current)) {
    return { ...(next !== null && typeof next === "object" && !Array.isArray(next) ? next : {}), anbCurrentOfferRequired: true };
  }
  return { ...(next !== null && typeof next === "object" && !Array.isArray(next) ? next : {}), pickupOnly: true,
    enabled: false, transportReviewed: false };
}

export function pickupOnlyProfile() {
  return { pickupOnly: true as const, enabled: false as const, transportReviewed: false as const,
    measurementBasis: "unknown" as const, weightGrams: null, widthCm: null, heightCm: null, lengthCm: null, reference: null };
}
