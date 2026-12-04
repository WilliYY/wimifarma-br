"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MessageCircle, Minus, Plus, ShoppingBag, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { useCart, type CartProduct } from "@/components/site/cart-provider";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { requiresPurchaseAssistance } from "@/features/products/purchase-policy";
import { orderQuantityLimit } from "@/features/products/quantity";
import { RestockButton } from "@/components/site/restock-button";
import { productQuantityUnits } from "./product-quantity";

export function ProductCardActions({ product, compact = false, saleUnitLabel }: { product: CartProduct; compact?: boolean; saleUnitLabel: string | null }) {
  const { addProduct, hydrated, items, updateQuantity } = useCart();
  const router = useRouter();
  const [quantityEmpty, setQuantityEmpty] = useState(false);
  const quantity = items.find((item) => item.id === product.id)?.quantity ?? 0;
  const limit = orderQuantityLimit(product);
  const units = productQuantityUnits(saleUnitLabel);
  const restricted = requiresPurchaseAssistance(product);
  const button = "inline-flex h-11 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-default disabled:opacity-50";

  function add(source?: HTMLButtonElement) {
    if (!hydrated || restricted || limit < 1) return;
    if (!source) {
      if (addProduct(product, 1, { onlyIfMissing: true })) router.push("/checkout");
      else toast.error("Seu carrinho ja tem 30 produtos diferentes.");
      return;
    }
    if (!quantity && items.length >= 30) { toast.error("Seu carrinho ja tem 30 produtos diferentes."); return; }
    addProduct(product, 1, { source });
  }

  return <div className={`relative z-20 mt-2 grid gap-2 ${compact ? "min-h-11 grid-cols-2" : "-mx-1 min-h-24 sm:mx-0"}`} data-product-controls>
    {restricted ? <a className={`${button} h-auto min-h-24 border border-pharma-green/30 text-pharma-green hover:bg-emerald-50`} href={buildWhatsAppUrl(`Ola, gostaria de consultar ${product.name}.`)} rel="noreferrer" target="_blank"><MessageCircle className="h-4 w-4 shrink-0" />Consultar no WhatsApp</a> : product.pickupRequiresConfirmation ? <>
      <span className="flex items-center justify-center text-center text-xs font-semibold text-muted">Disponibilidade a confirmar</span>
      <Link className={`${button} border border-brand text-brand hover:bg-brand-soft`} href={`/produto/${encodeURIComponent(product.slug)}`}>Solicitar retirada</Link>
    </> : product.stock < 1 ? <><span className="flex items-center justify-center text-xs font-semibold text-muted">Indisponível no momento</span><RestockButton compact product={product} /></> : <>
      {quantity > 0 ? <div aria-label={`Quantidade de ${product.name}`} className="grid h-11 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center rounded-md border border-line bg-white" role="group">
        <button aria-label={`Diminuir ${product.name}`} className={`${button} px-0 text-brand hover:bg-brand-soft`} onClick={() => updateQuantity(product.id, quantity - 1)} type="button"><Minus className="h-4 w-4" /></button>
        <input
          aria-label={`Quantidade de ${units.plural} de ${product.name}`}
          autoComplete="off"
          className="h-full min-w-0 rounded-sm bg-transparent px-0 text-center text-xs font-black text-ink outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
          inputMode="numeric"
          onBlur={() => setQuantityEmpty(false)}
          onChange={event => {
            const value = event.target.value;
            if (!/^[0-9]*$/.test(value)) return;
            setQuantityEmpty(value === "");
            if (value !== "") updateQuantity(product.id, Math.min(limit, Math.max(1, Number(value))));
          }}
          pattern="[0-9]*"
          title={`Digite a quantidade de ${units.plural} (de 1 a ${limit})`}
          type="text"
          value={quantityEmpty ? "" : quantity}
        />
        <button aria-label={`Aumentar ${product.name}`} className={`${button} px-0 text-brand hover:bg-brand-soft`} disabled={quantity >= limit} onClick={event => add(event.currentTarget)} title={quantity >= limit ? "Quantidade disponível neste momento" : `Adicionar 1 ${units.singular}`} type="button"><Plus className="h-4 w-4" /></button>
      </div> : <button className={`${button} border border-brand text-brand hover:bg-brand-soft`} disabled={!hydrated} onClick={event => add(event.currentTarget)} type="button"><ShoppingCart className="h-4 w-4" />Adicionar</button>}
      <button className={`${button} bg-brand text-white hover:bg-brand-dark active:scale-[0.98] motion-reduce:transform-none`} disabled={!hydrated} onClick={() => add()} type="button"><ShoppingBag className="h-4 w-4" />Comprar</button>
    </>}
  </div>;
}
