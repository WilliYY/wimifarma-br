"use client";

import { productImageAlt } from "@/features/products/image-placeholder";

import Image from "next/image";
import { useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowRight,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  ShoppingCart,
} from "lucide-react";
import { useCart, type CartProduct } from "@/components/site/cart-provider";
import { ProductImagePlaceholder } from "@/components/site/product-image-placeholder";
import { orderQuantityLimit } from "@/features/products/quantity";
import { RestockButton } from "@/components/site/restock-button";
import { formatCurrency } from "@/lib/utils";
import { productDisplayName } from "@/features/products/display-name";
import { productSaleUnitLabel } from "@/features/products/product-presentation";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { requiresPurchaseAssistance } from "@/features/products/purchase-policy";
import { ProductQuantityContext, productQuantityUnits } from "./product-quantity";

function QuantitySelector({
  maxQuantity,
  onChange,
  quantity,
  productName,
  unitPlural,
}: {
  maxQuantity: number;
  onChange: (quantity: number) => void;
  quantity: number;
  productName: string;
  unitPlural: string;
}) {
  return (
    <div role="group" aria-label="Quantidade do produto" className="grid h-12 shrink-0 grid-cols-[2.75rem_3rem_2.75rem] items-center overflow-hidden rounded-xl border border-line bg-surface-subtle transition-colors hover:border-brand/35">
      <button
        aria-label="Diminuir quantidade"
        className="group flex h-full cursor-pointer items-center justify-center text-muted transition-colors hover:bg-brand-soft hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand disabled:cursor-default disabled:opacity-35"
        disabled={quantity <= 1}
        onClick={() => onChange(quantity - 1)}
        type="button"
      >
        <Minus className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" aria-hidden="true" />
      </button>
      <input aria-label={`Quantidade de ${unitPlural} de ${productName}`} className="min-w-0 bg-transparent text-center text-base font-black text-ink outline-brand [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none sm:text-sm" inputMode="numeric" max={maxQuantity} min={1} onChange={event => { const value = Number(event.target.value); if (Number.isSafeInteger(value) && value >= 1) onChange(value); }} title={`Digite a quantidade de ${unitPlural} (de 1 a ${maxQuantity})`} type="number" value={quantity} />
      <button
        aria-label="Aumentar quantidade"
        className="group flex h-full cursor-pointer items-center justify-center text-brand transition-colors hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand disabled:cursor-default disabled:opacity-35"
        disabled={quantity >= maxQuantity}
        onClick={() => onChange(quantity + 1)}
        type="button"
      >
        <Plus className="h-4 w-4 transition-transform duration-200 group-hover:scale-110 group-active:rotate-90" aria-hidden="true" />
      </button>
    </div>
  );
}

export function ProductPurchasePanel({ product }: { product: CartProduct }) {
  const router = useRouter();
  const { addProduct, hydrated, items } = useCart();
  const [localQuantity, setLocalQuantity] = useState(1);
  const sharedQuantity = useContext(ProductQuantityContext);
  const { quantity: requestedQuantity, setQuantity } = sharedQuantity ?? { quantity: localQuantity, setQuantity: setLocalQuantity };
  const [showPurchaseDock, setShowPurchaseDock] = useState(false);
  const purchasePanelRef = useRef<HTMLDivElement>(null);
  const requiresAssistance = requiresPurchaseAssistance(product);
  const maxQuantity = orderQuantityLimit(product);
  const units = productQuantityUnits(productSaleUnitLabel(product));
  const cartItem = items.find(item => item.id === product.id);
  const remaining = Math.max(0, maxQuantity - (cartItem?.quantity ?? 0));
  const canAddMore = remaining > 0;
  const quantity = canAddMore ? Math.min(requestedQuantity, remaining) : Math.max(1, maxQuantity);
  const formatQuantity = (value: number) => `${value} ${value === 1 ? units.singular : units.plural}`;
  const selectedQuantity = formatQuantity(quantity);
  const cartQuantity = cartItem ? formatQuantity(cartItem.quantity) : null;

  // O simulador de frete compartilha a quantidade mostrada na ficha.
  useEffect(() => {
    if (sharedQuantity && hydrated && cartItem && maxQuantity > 0 && requestedQuantity !== quantity) {
      sharedQuantity.setQuantity(quantity);
    }
  }, [sharedQuantity, hydrated, cartItem, maxQuantity, requestedQuantity, quantity]);

  useEffect(() => {
    let animationFrame: number | null = null;

    const updatePurchaseDock = () => {
      animationFrame = null;
      const purchasePanel = purchasePanelRef.current;
      setShowPurchaseDock(
        Boolean(purchasePanel && purchasePanel.getBoundingClientRect().bottom < 0),
      );
    };

    const scheduleUpdate = () => {
      if (animationFrame !== null) return;
      animationFrame = window.requestAnimationFrame(updatePurchaseDock);
    };

    updatePurchaseDock();
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("scroll", scheduleUpdate, { passive: true });

    return () => {
      if (animationFrame !== null) window.cancelAnimationFrame(animationFrame);
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("scroll", scheduleUpdate);
    };
  }, []);

  if (requiresAssistance) {
    return (
      <div data-product-purchase-panel className="mt-5 rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
        <p className="text-sm font-semibold leading-6 text-amber-900">
          Este item precisa de atendimento da equipe antes da compra.
        </p>
        <a
          className="group mt-4 inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pharma-green focus-visible:ring-offset-2"
          href={buildWhatsAppUrl(
            `Ola, gostaria de consultar ${product.name} e confirmar os documentos necessarios.`,
          )}
          rel="noreferrer"
          target="_blank"
        >
          <MessageCircle className="h-5 w-5 transition-transform duration-200 group-hover:scale-110" aria-hidden="true" />
          Consultar no WhatsApp
        </a>
      </div>
    );
  }

  if (product.pickupRequiresConfirmation) {
    return (
      <div data-product-purchase-panel className="mt-5 border-t border-line pt-5">
        <p className="text-sm font-semibold text-ink">Disponibilidade a confirmar</p>
        <p className="mt-1 text-sm leading-6 text-muted">Solicite retirada grátis na farmácia. Aguarde a confirmação da equipe e pague na loja ao retirar.</p>
        <button className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-5 text-sm font-bold text-white hover:bg-brand-dark focus-visible:outline-brand disabled:opacity-60" disabled={!hydrated} onClick={continuePurchase} type="button">
          <ShoppingBag aria-hidden="true" className="h-5 w-5" />Solicitar retirada
        </button>
      </div>
    );
  }

  if (product.stock < 1) {
    return (
      <div data-product-purchase-panel className="mt-5 border-t border-line pt-5">
        <p className="text-sm font-semibold text-muted" role="status">
          Produto indisponível
        </p>
        <div className="mt-3"><RestockButton product={product} /></div>
      </div>
    );
  }

  if (cartItem && cartItem.quantity > maxQuantity) {
    return (
      <div data-product-purchase-panel className="mt-5 border-t border-line pt-5">
        <p className="text-sm font-semibold text-ink" role="status">
          Você tem {cartQuantity} na cesta. O limite atual é de {formatQuantity(maxQuantity)}.
          Revise a quantidade antes de comprar.
        </p>
        <button
          className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-5 text-sm font-bold text-white hover:bg-brand-dark focus-visible:outline-brand"
          onClick={() => router.push("/carrinho")}
          type="button"
        >
          Revisar cesta
        </button>
      </div>
    );
  }

  function changeQuantity(nextQuantity: number) {
    if (nextQuantity > remaining) {
      toast.error(`Quantidade ajustada para ${formatQuantity(remaining)} pelo limite do produto.`);
    }
    setQuantity(Math.min(Math.max(nextQuantity, 1), remaining));
  }

  function addToBasket(source: HTMLButtonElement) {
    if (!hydrated || !canAddMore) return;
    if (items.length >= 30 && !cartItem) {
      toast.error("Seu carrinho ja tem 30 produtos diferentes.");
      return;
    }
    addProduct(product, quantity, { source });
  }

  function continuePurchase() {
    if (!hydrated) return;
    if (addProduct(product, quantity, { onlyIfMissing: true })) router.push("/checkout");
    else toast.error("Seu carrinho ja tem 30 produtos diferentes.");
  }

  return (
    <>
      <div
        data-product-purchase-panel
        className="product-purchase-area mt-4 border-t border-line pt-4 sm:mt-5 sm:pt-5"
        ref={purchasePanelRef}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {canAddMore ? (
            <div>
              <p className="mb-2 text-xs font-semibold text-muted">{cartItem ? "Quantidade a adicionar" : "Quantidade"}</p>
              <QuantitySelector
                maxQuantity={remaining}
                onChange={changeQuantity}
                quantity={quantity}
                productName={product.name}
                unitPlural={units.plural}
              />
            </div>
          ) : (
            <p className="text-sm font-semibold text-ink">{cartQuantity} na cesta</p>
          )}
          <div className="text-right" aria-live="polite" aria-atomic="true">
            <p className="text-xs text-muted">{cartQuantity && canAddMore ? "Valor de mais" : "Total de"} {selectedQuantity}</p>
            <strong className="mt-1 block text-xl font-bold text-ink tabular-nums">{formatCurrency(product.unitPriceCents * quantity / 100)}</strong>
          </div>
        </div>
        {cartQuantity && (
          <div className="mb-3 text-xs leading-5 text-muted" role="status" aria-atomic="true">
            <p className="font-semibold text-ink">
              {canAddMore ? `Você pode adicionar mais ${formatQuantity(remaining)}.` : `Limite de ${formatQuantity(maxQuantity)} atingido.`}
            </p>
            <p>Comprar agora mantém {cartQuantity} na cesta.{canAddMore && " Adicionar ao carrinho soma a quantidade selecionada."}</p>
          </div>
        )}
        <div className="grid gap-2.5">
          <button
            className="group inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-brand/30 bg-white px-4 py-2 text-sm font-bold text-brand transition-colors hover:border-brand hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-default disabled:opacity-60 sm:min-h-12 sm:px-5"
            onClick={event => addToBasket(event.currentTarget)}
            disabled={!hydrated || !canAddMore}
            type="button"
          >
            <ShoppingCart className="h-5 w-5 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-105" aria-hidden="true" />
            {canAddMore ? "Adicionar ao carrinho" : "Quantidade disponível já na cesta"}
          </button>
          <button
            className="group inline-flex min-h-13 cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand px-4 text-base font-bold text-white shadow-[0_8px_20px_rgba(200,16,46,0.16)] transition-colors hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 sm:min-h-14 sm:px-5"
            onClick={continuePurchase}
            disabled={!hydrated}
            type="button"
          >
            <ShoppingBag className="h-5 w-5 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-105" aria-hidden="true" />
            Comprar agora
            <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
          </button>
        </div>
      </div>

      {showPurchaseDock ? (
        <aside
          aria-label="Compra rapida do produto"
          className="fixed inset-x-0 bottom-0 z-40 animate-in border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_32px_rgba(17,24,39,0.08)] backdrop-blur duration-300 slide-in-from-bottom-4 motion-reduce:animate-none"
        >
          <div className="mx-auto flex min-h-20 max-w-7xl items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <div className="hidden min-w-0 flex-1 items-center gap-3 sm:flex">
              {product.imageUrl ? (
                <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-sm border border-line bg-white">
                  <Image
                    alt={productImageAlt(product.name, product.imageUrl)}
                    className="object-contain p-1"
                    fill
                    sizes="56px"
                    src={product.imageUrl}
                  />
                </span>
              ) : <ProductImagePlaceholder catalogClassification={product.catalogClassification} name={product.name} category={product.category} requiresPrescription={product.requiresPrescription} isPopularPharmacy={product.isPopularPharmacy} className="h-14 w-14 shrink-0 p-1" showLabel={false} />}
              <div className="min-w-0">
                <span className="block text-xs font-bold uppercase text-muted">
                  {product.category ?? "Produto"}
                </span>
                <strong className="block truncate text-sm text-ink">
                  {productDisplayName(product.name)}
                </strong>
              </div>
            </div>

            <div className="shrink-0"><span className="block text-xs text-muted">{cartQuantity ? `${cartQuantity} na cesta` : selectedQuantity}</span><strong className="text-xl font-bold text-brand tabular-nums sm:text-2xl">{formatCurrency((cartItem ? cartItem.unitPriceCents * cartItem.quantity : product.unitPriceCents * quantity) / 100)}</strong></div>
            {!cartItem && <div className="hidden sm:block">
              <QuantitySelector
                maxQuantity={maxQuantity}
                onChange={changeQuantity}
                quantity={quantity}
                productName={product.name}
                unitPlural={units.plural}
              />
            </div>}
            <button
              className="group inline-flex min-h-12 min-w-36 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-bold text-white transition-colors hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 sm:flex-none"
              onClick={continuePurchase}
              disabled={!hydrated}
              type="button"
            >
              <ShoppingBag className="h-5 w-5 transition-transform duration-200 group-hover:-translate-y-0.5" aria-hidden="true" />
              Comprar agora
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
            </button>
          </div>
        </aside>
      ) : null}
    </>
  );
}
