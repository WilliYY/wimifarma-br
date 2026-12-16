/** Read before parsing profiles: malformed declarations also block delivery. */
export function isPickupOnly(profile: unknown): boolean {
  return profile !== null && typeof profile === "object" &&
    Object.hasOwn(profile, "pickupOnly");
}

/** Ordinary edits never release the delivery restriction. */
export function preservePickupOnly(current: unknown, next: unknown): unknown {
  if (!isPickupOnly(current) || next === undefined) return next;
  return { ...(next !== null && typeof next === "object" && !Array.isArray(next) ? next : {}), pickupOnly: true,
    enabled: false, transportReviewed: false };
}

export function pickupOnlyProfile() {
  return { pickupOnly: true as const, enabled: false as const, transportReviewed: false as const,
    measurementBasis: "unknown" as const, weightGrams: null, widthCm: null, heightCm: null, lengthCm: null, reference: null };
}
