"use client";
import { orderQuantityLimit } from "@/features/products/quantity";

import { productImageAlt } from "@/features/products/image-placeholder";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Minus, PackageOpen, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useCart } from "@/components/site/cart-provider";
import { ContinueShoppingLink } from "@/components/site/shopping-navigation";
import { ProductImagePlaceholder } from "@/components/site/product-image-placeholder";
import { SupplierPreparationNotice } from "@/components/site/supplier-preparation-notice";
import { productDisplayName } from "@/features/products/display-name";
import { requestCartReview, reviewedCartItems, type CartReviewProposal } from "@/features/products/cart-review";

const currency = new Intl.NumberFormat("pt-BR", { currency: "BRL", style: "currency" });

export function CartPage() {
  const { applyCartReview, emailReminder, hydrated, items, removeProduct, subtotalCents, updateQuantity } = useCart();
  const [reviewBusy, setReviewBusy] = useState(false);
  const [proposal, setProposal] = useState<CartReviewProposal | null>(null);
  const [reviewMessage, setReviewMessage] = useState("");
  const latestItems = useRef(items);
  const reviewRequest = useRef(0);
  const applying = useRef<CartReviewProposal | null>(null);
  useEffect(() => {
    latestItems.current = items;
    if (proposal && proposal.source !== items) {
      setProposal(null);
      setReviewMessage(applying.current === proposal && items === proposal.items ? "Atualização aplicada. Confira o novo resumo antes de continuar." : "O carrinho mudou. Consulte novamente antes de aplicar a atualização.");
      applying.current = null;
    }
  }, [items, proposal]);
  useEffect(() => () => { reviewRequest.current += 1; }, []);
  const review = async () => {
    if (reviewBusy) return;
    const requestId = ++reviewRequest.current;
    const source = items;
    setReviewBusy(true); setProposal(null); setReviewMessage("");
    try {
      const next = await requestCartReview(source);
      if (reviewRequest.current !== requestId) return;
      if (latestItems.current !== source) { setReviewMessage("O carrinho mudou durante a consulta. Consulte novamente."); return; }
      if (!next.hasChanges) { setReviewMessage("Seu carrinho já está atualizado. Preços, quantidades e disponibilidade conferidos. A consulta não reserva estoque; o checkout confere os dados novamente."); return; }
      setProposal(next);
    } catch (error) {
      if (reviewRequest.current === requestId) setReviewMessage(error instanceof Error ? error.message : "Não foi possível revisar o carrinho. Tente novamente.");
    } finally {
      if (reviewRequest.current === requestId) setReviewBusy(false);
    }
  };
  const applyReview = () => {
    if (!proposal) return;
    if (!reviewedCartItems(items, proposal)) { setProposal(null); setReviewMessage("O carrinho mudou. Consulte novamente antes de aplicar a atualização."); return; }
    applying.current = proposal;
    applyCartReview(proposal);
  };

  return (
    <section className="min-h-[70vh] bg-surface-subtle px-4 pb-20 pt-36 sm:px-6 sm:pt-40 lg:px-8 lg:pt-56">
      <div className="mx-auto max-w-7xl">
        <p className="text-xs font-black uppercase text-brand">Sua compra</p>
        <h1 className="mt-2 text-3xl font-black text-ink sm:text-4xl">Carrinho</h1>
        <Link className="mt-3 inline-flex min-h-11 items-center rounded-sm text-xs font-bold text-muted underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand" href="/privacidade#preferencias-de-cidade">Compartilhar minha cidade (opcional)</Link>
        {hydrated && items.some(item => item.inventorySource === "DISTRIBUTOR") && <div className="mt-5"><SupplierPreparationNotice /></div>}
        {reviewMessage && <p role="status" className="mt-4 rounded-lg border border-line bg-white p-4 text-sm text-ink">{reviewMessage}</p>}
        {hydrated && emailReminder && (emailReminder.enabled || (emailReminder.eligible && items.length > 0)) && (
          <div className="mt-4 rounded-lg border border-line bg-white px-4 py-3 text-sm text-ink">
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-brand" checked={emailReminder.enabled}
                disabled={emailReminder.busy} onChange={event => emailReminder.setEnabled(event.target.checked)} />
              <span>Receber um lembrete por e-mail se eu deixar este carrinho sem finalizar.</span>
            </label>
            {emailReminder.error && <p role="status" className="mt-2 text-brand">{emailReminder.error}</p>}
          </div>
        )}

        {!hydrated ? (
          <div className="mt-8 h-52 animate-pulse rounded-lg border border-line bg-white" />
        ) : items.length === 0 ? (
          <div className="mt-8 flex min-h-72 flex-col items-center justify-center rounded-lg border border-line bg-white px-5 text-center shadow-sm">
            <PackageOpen className="h-12 w-12 text-brand" />
            <h2 className="mt-4 text-xl font-black text-ink">Seu carrinho esta vazio</h2>
            <p className="mt-2 max-w-md text-sm text-muted">Escolha um produto na vitrine para iniciar o pedido.</p>
            <Link className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-md bg-brand px-5 py-3 text-sm font-black text-white" href="/">
              Ver melhores ofertas
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <div className="mt-6 grid gap-5 sm:mt-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
            <div className="grid gap-3">
              {items.map((item) => (
                <article className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 rounded-xl border border-line bg-white p-3 shadow-sm sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:p-4" key={item.id}>
                  <Link className="relative aspect-square w-full overflow-hidden rounded-lg border border-line bg-white" href={`/produto/${item.slug}`}>
                    {item.imageUrl ? <Image alt={productImageAlt(item.name, item.imageUrl)} className="object-contain p-2" fill sizes="112px" src={item.imageUrl} /> : <ProductImagePlaceholder catalogClassification={item.catalogClassification} name={item.name} category={item.category} requiresPrescription={item.requiresPrescription} isPopularPharmacy={item.isPopularPharmacy} className="h-full w-full p-2" showLabel={false} />}
                  </Link>
                  <div className="min-w-0">
                    {item.category ? <p className="text-xs font-bold uppercase text-muted">{item.category}</p> : null}
                    <Link className="mt-1 block break-words text-sm font-bold leading-5 text-ink transition hover:text-brand sm:text-base" href={`/produto/${item.slug}`}>{productDisplayName(item.name)}</Link>
                    <strong className="mt-2 block text-lg font-black text-brand sm:text-xl">{currency.format(item.unitPriceCents / 100)}</strong>
                    {item.originalPriceCents && item.originalPriceCents > item.unitPriceCents ? <span className="text-xs font-semibold text-muted line-through">{currency.format(item.originalPriceCents / 100)}</span> : null}
                  </div>
                  <div className="col-span-2 flex items-center justify-between gap-3 border-t border-line pt-3 sm:col-span-1 sm:flex-col sm:items-end sm:border-0 sm:pt-0">
                    <div className="grid h-11 grid-cols-[2.5rem_2.75rem_2.5rem] overflow-hidden rounded-md border border-line bg-white">
                      <button aria-label={`Diminuir quantidade de ${item.name}`} className="grid place-items-center text-muted transition hover:bg-surface-subtle hover:text-brand" onClick={() => updateQuantity(item.id, item.quantity - 1)} type="button"><Minus className="h-4 w-4" /></button>
                      <span aria-live="polite" className="grid place-items-center border-x border-line text-sm font-black text-ink">{item.quantity}</span>
                      <button aria-label={`Aumentar quantidade de ${item.name}`} className="grid place-items-center text-muted transition hover:bg-surface-subtle hover:text-brand disabled:opacity-35" disabled={item.quantity >= orderQuantityLimit(item)} onClick={() => updateQuantity(item.id, item.quantity + 1)} type="button"><Plus className="h-4 w-4" /></button>
                    </div>
                    <button aria-label={`Remover ${item.name}`} className="inline-flex min-h-11 items-center gap-2 px-2 text-xs font-bold text-muted transition hover:text-brand" onClick={() => removeProduct(item.id)} type="button"><Trash2 className="h-4 w-4" /> Remover</button>
                  </div>
                </article>
              ))}
            </div>

            <aside className="rounded-lg border border-line bg-white p-5 shadow-[0_18px_50px_rgba(17,24,39,0.08)] lg:sticky lg:top-[var(--site-header-offset,14rem)]">
              <h2 className="text-lg font-black text-ink">Resumo</h2>
              <div className="mt-5 flex justify-between text-sm text-muted"><span>Produtos</span><span>{currency.format(subtotalCents / 100)}</span></div>
              <div className="mt-3 flex justify-between gap-2 text-sm text-muted"><span>Retirada na farmácia</span><span className="font-bold text-pharma-green">Grátis</span></div>
              <p className="mt-2 text-xs leading-5 text-muted">Para receber em casa, consulte o frete e o prazo pelo CEP na finalização.</p>
              <div className="mt-5 flex items-end justify-between border-t border-line pt-5"><span className="font-black text-ink">Subtotal</span><strong className="text-2xl font-black text-brand">{currency.format(subtotalCents / 100)}</strong></div>
              <Link className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-black text-white shadow-[0_12px_28px_rgba(208,14,49,0.2)] transition hover:bg-brand-dark" href="/checkout">Continuar para finalizar <ArrowRight className="h-4 w-4 shrink-0" /></Link>
              <ContinueShoppingLink className="mt-2 flex min-h-11 items-center justify-center text-sm font-bold text-muted hover:text-brand">Continuar comprando</ContinueShoppingLink>
              <div className="mt-5 rounded-lg border border-line bg-surface-subtle p-4">
                <h3 className="text-sm font-black text-ink">Confira preços e disponibilidade</h3>
                <p className="mt-2 text-xs leading-5 text-muted">Seu carrinho pode conter dados de uma visita anterior. Consulte os valores atuais e revise as diferenças antes de aplicar.</p>
                <button type="button" disabled={reviewBusy} onClick={() => void review()} className="mt-3 min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm font-bold text-brand disabled:opacity-50">{reviewBusy ? "Consultando produtos..." : "Consultar dados atuais"}</button>
                {proposal && proposal.source === items && <div className="mt-4 border-t border-line pt-4">
                  <p className="text-sm font-black text-ink">Proposta de atualização</p>
                  <ul className="mt-3 grid gap-3 text-xs leading-5 text-muted">
                    {proposal.entries.filter(entry => entry.reason || entry.changes.length).map(entry => <li key={entry.before.id} className="break-words">
                      <strong className="block text-ink">{entry.before.name}</strong>
                      {entry.after ? <>
                        {entry.changes.includes("unitPriceCents") && <span className="block">Preço unitário: {currency.format(entry.before.unitPriceCents / 100)} → {currency.format(entry.after.unitPriceCents / 100)}</span>}
                        {entry.changes.includes("quantity") && <span className="block">Quantidade: {entry.before.quantity} → {entry.after.quantity}</span>}
                        {entry.changes.includes("pickupRequiresConfirmation") && <span className="block">{entry.after.pickupRequiresConfirmation ? "Retirada sujeita à confirmação da farmácia. Pagamento na loja." : "As condições de retirada foram atualizadas."}</span>}
                        {entry.changes.includes("pickupOnly") && <span className="block">{entry.after.pickupOnly ? "Disponível somente para retirada na farmácia, sem entrega ou transportadora." : "As opções de entrega foram atualizadas."}</span>}
                        {entry.changes.includes("stock") && !entry.before.pickupRequiresConfirmation && !entry.after.pickupRequiresConfirmation && <span className="block">Limite de compra: {entry.before.stock} → {entry.after.stock}</span>}
                        {entry.changes.some(field => ["requiresPrescription", "prescriptionType", "isPopularPharmacy", "catalogClassification"].includes(field)) && <span className="block">Classificação ou exigência de receita atualizada. Confira as orientações antes de finalizar.</span>}
                        {entry.changes.some(field => ["inventorySource", "supplierDemandAllowed"].includes(field)) && <span className="block">Origem do estoque ou disponibilidade por distribuidor atualizada.</span>}
                        {entry.changes.some(field => ["name", "slug", "imageUrl", "category", "originalPriceCents"].includes(field)) && <span className="block">Dados de apresentação ou preço de referência atualizados.</span>}
                        {entry.before.quantity > entry.after.quantity && <span className="block">Quantidade reduzida ao estoque disponível.</span>}
                      </> : <span className="block font-bold text-brand">Remover: {entry.reason === "ASSISTED" ? "este produto precisa de atendimento assistido." : entry.reason === "OUT_OF_STOCK" ? "produto sem estoque." : "produto indisponível."}</span>}
                    </li>)}
                  </ul>
                  <p className="mt-4 text-sm font-bold text-ink">Novo subtotal: {currency.format(proposal.items.reduce((total, item) => total + item.unitPriceCents * item.quantity, 0) / 100)}</p>
                  <p className="mt-2 text-xs leading-5 text-muted">A consulta não reserva estoque. O checkout confere os dados novamente.</p>
                  <button type="button" onClick={applyReview} className="mt-3 min-h-11 w-full rounded-md bg-brand px-3 text-sm font-black text-white">Aplicar atualização</button>
                  <button type="button" onClick={() => setProposal(null)} className="mt-2 min-h-11 w-full text-xs font-bold text-muted underline">Manter meu carrinho</button>
                </div>}
              </div>
              <p className="mt-4 flex items-start gap-2 text-xs font-semibold leading-5 text-muted"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-pharma-green" />O pedido e conferido pela farmacia antes da confirmacao.</p>
            </aside>
          </div>
        )}
      </div>
    </section>
  );
}
