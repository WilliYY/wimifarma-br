"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { requiresPurchaseAssistance, type PrescriptionType } from "@/features/products/purchase-policy";
import { publicProductImageUrl } from "@/features/product-images/private-supplier-policy";
import { type CartReviewProposal } from "@/features/products/cart-review";
import { toast } from "sonner";
import { CartStorage, CART_LEGACY_KEY, CART_OPERATION_PREFIX, CART_BASE_PREFIX, type CartOperation } from "./cart-storage";
import { useCartEmailReminder } from "./use-cart-email-reminder";
import { clearSessionPointers, LINK_CHANGE, LINK_PREFIX, paymentLink, paymentTerminal, unlinkPayment } from "./checkout-links";

export type CartProduct = {
  pickupOnly?: boolean;
  pickupRequiresConfirmation?: boolean;
  supplierDemandAllowed?: boolean;
  inventorySource?: "PHARMACY" | "DISTRIBUTOR";
  catalogClassification?: unknown;
  id: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  category: string | null;
  unitPriceCents: number;
  originalPriceCents: number | null;
  stock: number;
  requiresPrescription: boolean;
  prescriptionType?: PrescriptionType;
  isPopularPharmacy: boolean;
};

export type CartItem = CartProduct & { quantity: number };

export type BasketChange = {
  item: CartItem;
  index: number;
} & (
  | { kind: "arrival"; source: HTMLElement; isNew: boolean }
  | { kind: "departure" }
);

const DIRECT_ADD_COOLDOWN_MS = 450;

type CartContextValue = {
  paymentOwner: string;
  pendingPayment: string | null;
  checkoutRevision: (source: CartItem[]) => string | null;
  settleCheckout: (revision: string) => void;
  resolvePayment: (orderId: string, status: string) => boolean;
  hydrated: boolean;
  items: CartItem[];
  itemCount: number;
  subtotalCents: number;
  emailReminder?: ReturnType<typeof useCartEmailReminder>;
  addProduct: (product: CartProduct, quantity?: number, options?: { onlyIfMissing?: boolean; source?: HTMLElement }) => boolean;
  subscribeBasketChange: (listener: (change: BasketChange) => void) => () => void;
  clearCart: () => void;
  removeProduct: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  applyCartReview: (proposal: CartReviewProposal) => void;
};

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children, emailReminderOwner, paymentOwner = emailReminderOwner ?? "guest" }: { children: React.ReactNode; emailReminderOwner?: string; paymentOwner?: string }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const emailReminder = useCartEmailReminder(emailReminderOwner, hydrated, items);
  const notifiedCart = useRef<string | null>(null);
  const cartNoticeQueue = useRef<Promise<void>>(Promise.resolve());

  const cartStorage = useRef<CartStorage | null>(null);
  const [pendingPayment, setPendingPayment] = useState<string | null>(null);
  const storageWarning = useRef(false);
  const directAdds = useRef(new Map<string, number>());
  const basketListeners = useRef(new Set<(change: BasketChange) => void>());
  const subscribeBasketChange = useCallback<CartContextValue["subscribeBasketChange"]>(listener => {
    const listeners = basketListeners.current;
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);
  const publish = useCallback((next: CartItem[]) => {
    setItems(current => current === next ? current : next);
  }, []);

  useEffect(() => {
    // Resolve localStorage lazily: its getter can throw in private/restricted contexts.
    const storage: Storage = {
      get length() { return window.localStorage.length; },
      key: index => window.localStorage.key(index),
      getItem: key => window.localStorage.getItem(key),
      setItem: (key, value) => window.localStorage.setItem(key, value),
      removeItem: key => window.localStorage.removeItem(key),
      clear: () => window.localStorage.clear(),
    };
    const store = new CartStorage(storage, () => {
      if (storageWarning.current) return;
      storageWarning.current = true;
      toast.warning("O navegador não conseguiu salvar ou limpar os dados da cesta. Mantenha esta aba aberta; as outras abas podem não receber as alterações.");
    });
    cartStorage.current = store;
    publish(store.read());
    setHydrated(true);
    const refresh = () => publish(store.read());
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === CART_LEGACY_KEY || event.key?.startsWith(CART_OPERATION_PREFIX) || event.key?.startsWith(CART_BASE_PREFIX)) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refresh);
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [publish]);

  const commit = useCallback((operation: CartOperation, observePrevious?: (items: readonly CartItem[]) => void) => {
    const next = cartStorage.current?.commit(operation, observePrevious);
    if (next) publish(next);
    return next;
  }, [publish]);

  const checkoutRevision = useCallback((source: CartItem[]) => {
    const store = cartStorage.current;
    if (!store) return null;
    const revision = store.checkoutRevision(source);
    if (!revision) publish(store.read());
    return revision;
  }, [publish]);
  const settleCheckout = useCallback((revision: string) => {
    const store = cartStorage.current;
    if (store) publish(store.settleCheckout(revision));
  }, [publish]);
  const resolvePayment = useCallback((orderId: string, status: string) => {
    if (!paymentTerminal(status)) return false;
    const link = paymentLink(paymentOwner);
    if (link?.orderId !== orderId) return false;
    if (status === "PAID") settleCheckout(link.revision);
    clearSessionPointers(orderId);
    // Leave the pointer on disk if the write only succeeded in memory. A new
    // document can verify the status and retry once storage is available.
    if (status === "PAID" && cartStorage.current?.unsavedCheckout === link.revision) return true;
    unlinkPayment(paymentOwner, orderId);
    return true;
  }, [paymentOwner, settleCheckout]);

  useEffect(() => {
    if (!hydrated) return;
    let active = true;
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      const link = paymentLink(paymentOwner);
      setPendingPayment(link && link.revision === checkoutRevision(items) ? link.orderId : null);
      controller?.abort();
      if (!link || cartStorage.current?.unsavedCheckout === link.revision || document.visibilityState === "hidden") return;
      const signal = (controller = new AbortController()).signal;
      // Status only. This must never start, retry or cancel a charge.
      void fetch(`/api/pagamentos/${link.orderId}?cart=1`, { method: "GET", cache: "no-store", signal })
        .then(async response => {
          if (!response.ok) return;
          const { data } = await response.json();
          if (active && !signal.aborted && data?.orderId === link.orderId) resolvePayment(link.orderId, data.status);
        }).catch(() => { /* Retain the link through transient errors and lost network. */ })
        .finally(() => {
          if (active && !signal.aborted && paymentLink(paymentOwner)?.orderId === link.orderId) timer = setTimeout(refresh, 45_000);
        });
    };
    const onStorage = (event: StorageEvent) => { if (!event.key || event.key.startsWith(LINK_PREFIX)) refresh(); };
    refresh();
    window.addEventListener("storage", onStorage);
    window.addEventListener(LINK_CHANGE, refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      controller?.abort();
      clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(LINK_CHANGE, refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [hydrated, paymentOwner, items, checkoutRevision, resolvePayment]);

  useEffect(() => {
    if (!hydrated) return;
    const payload = JSON.stringify({ items: (pendingPayment ? [] : items).map(item => ({ productId: item.id, quantity: item.quantity })) });
    if (notifiedCart.current === payload) return;
    let active = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const attempt = (canRetry: boolean) => {
      // An in-flight update invalidates the last snapshot, including an empty one.
      notifiedCart.current = null;
      cartNoticeQueue.current = cartNoticeQueue.current.then(async () => {
        if (!active) return;
        try {
          const response = await fetch("/api/miauby/carrinho", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true });
          if (response.ok && active) notifiedCart.current = payload;
          else if (active && canRetry && [429, 503].includes(response.status)) retry = setTimeout(() => attempt(false), 60_000);
        } catch { /* An alert must never interrupt shopping. */ }
      });
    };
    const timer = setTimeout(() => attempt(true), items.length && !pendingPayment ? 30_000 : 0);
    // Serialize requests so clearing waits for the initial signed cookie to arrive.
    return () => { active = false; clearTimeout(timer); if (retry) clearTimeout(retry); };
  }, [hydrated, items, pendingPayment]);

  const addProduct = useCallback<CartContextValue["addProduct"]>((product, quantity = 1, options) => {
    if (
      !Number.isFinite(quantity) || product.stock < 1 ||
      requiresPurchaseAssistance(product)
    ) {
      return false;
    }

    const source = options?.source;
    const now = source ? performance.now() : 0;
    const recent = directAdds.current;
    if (source) {
      for (const [id, expires] of recent) if (expires <= now) recent.delete(id);
      if (recent.has(product.id)) return false;
      recent.set(product.id, now + DIRECT_ADD_COOLDOWN_MS);
    }

    let previousQuantity = 0;
    const next = commit(
      { type: "add", product: { ...product, imageUrl: publicProductImageUrl(product) }, quantity, onlyIfMissing: options?.onlyIfMissing },
      source ? items => { previousQuantity = items.find(item => item.id === product.id)?.quantity ?? 0; } : undefined,
    );
    const index = next?.findIndex(item => item.id === product.id) ?? -1;
    const item = next?.[index];
    if (source && item && item.quantity > previousQuantity) {
      for (const listener of basketListeners.current) listener({ kind: "arrival", item, source, index, isNew: previousQuantity === 0 });
    }
    return index >= 0;
  }, [commit]);

  const commitRemoval = useCallback((operation: Extract<CartOperation, { type: "remove" | "quantity" }>) => {
    let previous: readonly CartItem[] = [];
    const next = commit(operation, items => { previous = items; });
    const index = previous.findIndex(item => item.id === operation.productId);
    if (index >= 0 && next && !next.some(item => item.id === operation.productId)) {
      for (const listener of basketListeners.current) listener({ kind: "departure", item: previous[index], index });
    }
  }, [commit]);
  const updateQuantity = useCallback((productId: string, quantity: number) => {
    if (!Number.isFinite(quantity)) return;
    const operation = { type: "quantity", productId, quantity } as const;
    if (Math.trunc(quantity) <= 0) commitRemoval(operation);
    else commit(operation);
  }, [commit, commitRemoval]);
  const removeProduct = useCallback((productId: string) => commitRemoval({ type: "remove", productId }), [commitRemoval]);
  const clearCart = useCallback(() => commit({ type: "clear" }), [commit]);
  const applyCartReview = useCallback((proposal: CartReviewProposal) => {
    // The journal also compares the source against freshly read cross-tab state.
    const current = cartStorage.current?.read();
    if (current) publish(current);
    if (items === proposal.source && current === proposal.source) commit({ type: "review", source: proposal.source, items: proposal.items });
  }, [commit, items, publish]);
  const itemCount = items.reduce((total, item) => total + item.quantity, 0);
  const subtotalCents = items.reduce(
    (total, item) => total + item.unitPriceCents * item.quantity,
    0,
  );

  const value = useMemo(
    () => ({
      checkoutRevision, paymentOwner, pendingPayment, resolvePayment, settleCheckout,
      addProduct,
      applyCartReview,
      clearCart,
      emailReminder,
      hydrated,
      itemCount,
      items,
      removeProduct,
      subtotalCents,
      subscribeBasketChange,
      updateQuantity,
    }),
    [checkoutRevision, paymentOwner, pendingPayment, resolvePayment, settleCheckout, addProduct, applyCartReview, clearCart, emailReminder, hydrated, itemCount, items, removeProduct, subtotalCents, subscribeBasketChange, updateQuantity],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart deve ser usado dentro de CartProvider.");
  return context;
}
