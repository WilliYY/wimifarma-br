// Browser storage is only a pointer. Authorization and payment state come from the server.
// Never persist payer details, payment credentials or the list of purchases here.
export const LINK_PREFIX = "wimifarma-checkout-link-v1:";
export const LINK_CHANGE = "wimifarma:checkout-link";
const validId = /^[a-zA-Z0-9_-]{1,80}$/;
const lifetime = 86_400_000;
const attemptKey = (owner: string) => `wimifarma-attempt-v1:${owner}`;
const linkKey = (owner: string) => LINK_PREFIX + owner;
export type PaymentLink = { revision: string; orderId: string; created: number };
type Attempt = { revision: string; signature: string; id: string; created: number };

function read(key: string, session = false): unknown {
  try {
    const value = JSON.parse((session ? sessionStorage : localStorage).getItem(key) ?? "null");
    if (!value || !Number.isSafeInteger(value.created) || value.created > Date.now() + 60_000 ||
        Date.now() - value.created >= lifetime || typeof value.revision !== "string" || !value.revision) return null;
    return value;
  } catch { return null; }
}

export function paymentLink(owner: string): PaymentLink | null {
  const record = read(linkKey(owner)) as PaymentLink | null;
  return record && typeof record.orderId === "string" && validId.test(record.orderId) ? record : null;
}

export function linkPayment(owner: string, revision: string, orderId: string) {
  if (!validId.test(orderId)) return;
  try {
    localStorage.setItem(linkKey(owner), JSON.stringify({ revision, orderId, created: Date.now() }));
    window.dispatchEvent(new Event(LINK_CHANGE));
  } catch { /* The initiating tab still has its session fallback. */ }
}

export function unlinkPayment(owner: string, orderId: string) {
  try {
    if (paymentLink(owner)?.orderId !== orderId) return;
    localStorage.removeItem(linkKey(owner));
    window.dispatchEvent(new Event(LINK_CHANGE));
  } catch { /* A replay can only settle the same journal revision. */ }
}

export function checkoutAttempt(owner: string, revision: string, signature: string, sessionKey: string, preferredId?: string): Attempt {
  const key = attemptKey(owner);
  for (const previous of [read(key), read(sessionKey, true)] as (Attempt | null)[]) {
    if (previous?.revision === revision && previous.signature === signature && typeof previous.id === "string" &&
        /^[0-9a-f-]{36}$/i.test(previous.id) && (!preferredId || previous.id === preferredId)) return previous;
  }
  const value = { revision, signature, id: preferredId ?? crypto.randomUUID(), created: Date.now() };
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Session fallback. */ }
  return value;
}

export function forgetAttempt(owner: string, id: string) {
  try {
    const key = attemptKey(owner);
    if ((read(key) as Attempt | null)?.id === id) localStorage.removeItem(key);
  } catch { /* Optional storage. */ }
}

// Across tabs, serialize the decision to create or resume. The server also locks the
// request UUID and checks its owner and payload, even when Web Locks is unavailable.
export async function withCheckoutLock<T>(owner: string, run: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request(`wimifarma-checkout:${owner}`, run);
  }
  return run();
}

export const paymentTerminal = (status: string) =>
  ["PAID", "FAILED", "CANCELED", "REFUNDED", "PARTIALLY_REFUNDED", "DISPUTED"].includes(status);

export function sessionBelongsTo(orderId: string, owner: string) {
  try {
    const saved = sessionStorage.getItem(`wimifarma-payment-owner:${orderId}`);
    if (saved) return saved === owner;
    if (sessionStorage.getItem(`wimifarma-payment-revision:${orderId}`)) return false;
    const previous = sessionStorage.getItem(`wimifarma-payment-attempt:${orderId}`);
    return (!owner || owner === "guest") && (!previous || previous === "wimifarma-checkout-attempt:guest");
  } catch { return false; }
}

export function clearSessionPointers(orderId: string) {
  try {
    const pointer = `wimifarma-payment-attempt:${orderId}`;
    const key = sessionStorage.getItem(pointer);
    if (key?.startsWith("wimifarma-checkout-attempt:")) {
      const resume = key.replace("wimifarma-checkout-attempt:", "wimifarma-active-payment:");
      if (sessionStorage.getItem(resume) === orderId) {
        sessionStorage.removeItem(resume);
        sessionStorage.removeItem(key);
      }
    }
    sessionStorage.removeItem(pointer);
  } catch { /* Session storage is optional. */ }
}
