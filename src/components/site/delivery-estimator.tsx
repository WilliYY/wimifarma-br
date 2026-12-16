"use client";

import Link from "next/link";
import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, Loader2, MapPin, MessageCircle, Store, Truck, XCircle } from "lucide-react";
import {
  formatPostalCode,
  getDeliveryAvailability,
} from "@/features/products/product-detail";
import { createCheckoutQuote } from "@/features/shipping/checkout-quote";
import { createPublicShippingEstimate, type PublicEstimateState } from "@/features/shipping/public-estimate-quote";
import { ShippingBenefitNote, ShippingFreeProgress } from "./shipping-benefit-note";
import { shippingOptionsForDisplay } from "./shipping-option-display";
import { localDeliveryCity } from "@/features/shipping/delivery-policy";
import { readPreferredPostalCode, rememberPreferredPostalCode } from "@/features/shipping/preferred-postal-code";
import { requiresPharmacyShippingSupport } from "@/features/shipping/eligibility";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { formatCurrency } from "@/lib/utils";
import { useCart, type CartProduct } from "./cart-provider";
import { ProductQuantityContext } from "./product-quantity";
import { RestockButton } from "./restock-button";
import { requiresPurchaseAssistance } from "@/features/products/purchase-policy";

type DeliveryEstimate = PublicEstimateState & { key: string; title: string; local: boolean; invalid: boolean };

export function DeliveryEstimator({ product, quantity, initialPostalCode, onPostalCodeChange, compact = false }: {
  product?: CartProduct;
  quantity?: number;
  initialPostalCode?: string;
  onPostalCodeChange?: (value: string) => void;
  compact?: boolean;
}) {
  const { items: cartItems } = useCart();
  const sharedQuantity = useContext(ProductQuantityContext);
  const selectedQuantity = quantity ?? sharedQuantity?.quantity ?? 1;
  const items = useMemo(() => product ? [{ ...product, quantity: selectedQuantity }] : cartItems, [cartItems, product, selectedQuantity]);
  const [postalCode, setPostalCode] = useState(() => formatPostalCode(initialPostalCode ?? ""));
  const postalCodeEdited = useRef(false);
  const instanceId = useId();
  const titleId = `${instanceId}-delivery-title`;
  const postalCodeId = `${instanceId}-postal-code`;
  const resultId = `${instanceId}-delivery-result`;
  const [quoteRunner] = useState(createCheckoutQuote);
  const [estimateRunner] = useState(createPublicShippingEstimate);
  const [estimate, setEstimate] = useState<DeliveryEstimate | null>(null);
  const normalizedPostalCode = postalCode.replace(/\D/g, "");
  const request = { postalCode: normalizedPostalCode, items: items.map(item => ({ productId: item.id, quantity: item.quantity, expectedUnitPriceCents: item.unitPriceCents })) };
  const estimateRequest = product ? { productId: product.id, quantity: selectedQuantity, postalCode: normalizedPostalCode } : null;
  const requestKey = JSON.stringify(product ? { ...estimateRequest, stock: product.stock } : request);
  const result = estimate?.key === requestKey ? estimate : null;
  const displayed = shippingOptionsForDisplay(result?.options ?? []);
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const localCity = result?.local ? localDeliveryCity(normalizedPostalCode) : null;

  useEffect(() => {
    if (initialPostalCode !== undefined || postalCodeEdited.current) return;
    const saved = readPreferredPostalCode();
    if (saved) setPostalCode(current => current || formatPostalCode(saved));
  }, [initialPostalCode]);

  useLayoutEffect(() => {
    setEstimate(null);
    return () => { quoteRunner.cancel(); estimateRunner.cancel(); };
  }, [quoteRunner, estimateRunner, requestKey]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    quoteRunner.cancel();
    estimateRunner.cancel();
    const availability = getDeliveryAvailability(postalCode);
    const showMessage = (title: string, message: string, local = false, invalid = false) => {
      setEstimate({ key: requestKey, title, message, local, invalid, busy: false, options: [] });
    };
    if (normalizedPostalCode.length !== 8) {
      showMessage(availability.title, "Informe um CEP com 8 números.", false, true);
      return;
    }
    if (items.some(requiresPharmacyShippingSupport)) {
      showMessage("Entrega com atendimento da farmácia", "Um dos itens precisa de atendimento da farmácia para confirmar o envio. Consulte a equipe ou escolha retirada.");
    } else if (availability.available && !product) {
      rememberPreferredPostalCode(normalizedPostalCode);
      showMessage(availability.title, "Entrega local grátis. Informe o endereço completo no checkout; a equipe confirma o atendimento.", true);
    } else if (!items.length) {
      showMessage("Escolha os produtos para calcular o frete", "Adicione os produtos ao carrinho e consulte novamente. O valor depende dos itens, da quantidade e do CEP.");
    } else {
      const onState = (next: PublicEstimateState) => {
        if (next.mode === "local" || next.options.length > 0) rememberPreferredPostalCode(normalizedPostalCode);
        setEstimate({
          ...next, key: requestKey, local: next.mode === "local", invalid: false,
          ...(next.mode === "local" ? { message: "Entrega local grátis. Informe o endereço completo no checkout; a equipe confirma o atendimento." } : {}),
          title: next.mode === "local" ? availability.title : next.busy ? "Consultando o frete" : next.options.length ? next.mode === "estimate" ? "Estimativa de frete" : "Opções de entrega" : "Confira as condições de entrega",
        });
      };
      if (estimateRequest) estimateRunner.schedule(estimateRequest, onState, 0);
      else quoteRunner.schedule(request, onState, 0);
    }
  }

  if (items.some(item => item.pickupOnly)) return (
    <section aria-labelledby={titleId} className={compact ? "min-w-0" : "rounded-2xl border border-line bg-white p-4 sm:rounded-3xl sm:p-6"}>
      <h2 className="flex items-center gap-2 text-sm font-bold text-ink" id={titleId}><Store aria-hidden="true" className="h-4 w-4 text-brand" />Somente retirada na farmácia</h2>
      <p className="mt-2 text-sm leading-6 text-muted">Este carrinho contém produto sem entrega local ou envio por transportadora. Aguarde a confirmação de preparo antes de retirar.</p>
    </section>
  );

  if (items.some(item => item.pickupRequiresConfirmation)) return (
    <section aria-labelledby={titleId} className={compact ? "min-w-0" : "rounded-2xl border border-line bg-white p-4 sm:rounded-3xl sm:p-6"}>
      <h2 className="flex items-center gap-2 text-sm font-bold text-ink" id={titleId}><Store aria-hidden="true" className="h-4 w-4 text-brand" />Retirada grátis na farmácia</h2>
      <p className="mt-2 text-sm leading-6 text-muted">A equipe confirma a disponibilidade antes da retirada.</p>
    </section>
  );

  if (product && (product.stock < selectedQuantity || result?.unavailable)) return (
    <section aria-labelledby={titleId} className={compact ? "min-w-0" : "rounded-2xl border border-line bg-white p-4 sm:rounded-3xl sm:p-6"}>
      <h2 className="text-sm font-bold text-ink" id={titleId}>Indisponível no momento</h2>
      <p className="mt-2 text-sm leading-6 text-muted" role="status">{result?.message || "Este produto está sem disponibilidade para entrega ou retirada."}</p>
      <div className="mt-3">{result?.notFound || requiresPurchaseAssistance(product) ? <a className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-brand underline" href={buildWhatsAppUrl(`Ola, gostaria de consultar ${product.name}.`)} rel="noreferrer" target="_blank"><MessageCircle aria-hidden="true" className="h-4 w-4" />Consultar no WhatsApp</a> : <RestockButton product={product} compact={compact} />}</div>
    </section>
  );

  return (
    <section aria-labelledby={titleId} className={compact ? "min-w-0" : "rounded-2xl border border-line bg-white p-4 sm:rounded-3xl sm:p-6"}>
      {compact ? <h2 className="sr-only" id={titleId}>Consultar entrega deste produto</h2> : <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand sm:h-11 sm:w-11">
          <Truck className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-ink" id={titleId}>Como você quer receber?</h2>
          <p className="mt-1 text-sm leading-6 text-muted">Consulte o frete e o prazo ou retire na farmácia.</p>
          {items.length > 0 && <p className="mt-1 text-xs text-muted">Simulação para {itemCount} {itemCount === 1 ? "unidade" : "unidades"}{product ? " deste produto" : " do carrinho"}.</p>}
        </div>
      </div>}

      <form className={`grid grid-cols-[minmax(0,1fr)_auto] gap-2 ${compact ? "" : "mt-4 sm:mt-5"}`} onSubmit={handleSubmit}>
        <label className="sr-only" htmlFor={postalCodeId}>CEP</label>
        <div className="relative min-w-0 flex-1">
          <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            autoComplete="postal-code"
            className="h-12 w-full rounded-xl border border-line bg-surface-subtle pl-10 pr-3 text-base font-semibold text-ink outline-none transition placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/15"
            id={postalCodeId}
            inputMode="numeric"
            aria-describedby={result ? resultId : undefined}
            aria-invalid={result?.invalid || undefined}
            maxLength={9}
            onChange={(event) => {
              postalCodeEdited.current = true;
              const nextPostalCode = formatPostalCode(event.target.value);
              setPostalCode(nextPostalCode);
              onPostalCodeChange?.(nextPostalCode);
              quoteRunner.cancel();
              estimateRunner.cancel();
              setEstimate(null);
            }}
            placeholder="00000-000"
            value={postalCode}
          />
        </div>
        <button aria-label={result?.busy ? "Consultando..." : undefined} className="relative inline-flex h-12 shrink-0 items-center justify-center rounded-xl bg-ink px-3 text-sm font-bold text-white transition hover:bg-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:opacity-60 sm:px-4" disabled={result?.busy} type="submit">
          <span className={result?.busy ? "invisible" : undefined}>Consultar</span>
          {result?.busy && <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /></span>}
        </button>
      </form>

      {result ? (
        <div role="status" aria-live="polite" aria-busy={result.busy} id={resultId} className={`mt-4 rounded-xl border ${compact ? "p-3" : "flex items-start gap-3 p-4"} ${result.local || (result.options.length && result.mode !== "estimate") ? "border-emerald-200 bg-emerald-50" : "border-line bg-surface-subtle"}`}>
          {!compact && (result.mode === "estimate" ? <Truck className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden="true" /> : result.local || result.options.length ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-pharma-green" aria-hidden="true" />
          ) : (
            <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          ))}
          <div className="min-w-0 flex-1">
            {!result.busy && (result.local || result.options.length > 0) && <ShippingFreeProgress options={displayed.map(item => item.option)} postalCode={normalizedPostalCode} localCity={localCity} />}
            <strong className="block text-sm font-black text-ink">{result.title}</strong>
            <p className="mt-1 text-xs font-semibold leading-5 text-muted">
              {result.mode === "estimate" && result.options.length ? "Envio sob consulta para este CEP." : result.message}
            </p>
            {result.local && !localCity && <strong className="mt-2 block text-sm text-pharma-green">Grátis</strong>}
            {result.options.length > 0 && <>
              <ul className="mt-2 grid gap-1.5">
                {displayed.map(({ option, fee, key, integrator }, index) => {
                  return <li className="rounded-lg border border-emerald-100 bg-white px-2.5 py-2 text-sm sm:px-3" key={key}>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2">
                      <div className="min-w-0">
                        <strong className="block break-words leading-5">{option.carrier} · {option.service}</strong>
                        <span className="block text-xs leading-4 text-muted">{integrator && <>{integrator} · </>}Até {option.deliveryDays} dias úteis</span>
                        {result.mode !== "estimate" && displayed.length > 1 && index === 0 && <span className="mt-0.5 block text-xs font-bold text-pharma-green">MAIS ECONÔMICO</span>}
                      </div>
                      <strong className="whitespace-nowrap tabular-nums text-pharma-green">{fee === 0 ? "Grátis" : formatCurrency(fee / 100)}</strong>
                    </div>
                    <ShippingBenefitNote benefit={option.benefit} showProgress={false} />
                  </li>;
                })}
              </ul>
              <p className="mt-2 text-xs leading-4 text-muted">{result.mode === "estimate" ? "Valores e prazos estimados, incluindo preparação. A equipe confirma o envio." : "Prazos estimados incluem preparação. O checkout confirma o frete."}</p>
            </>}
            {!result.busy && !result.local && !result.invalid && (!result.options.length || result.mode === "estimate") ? (
              <a className="mt-2 inline-flex items-center gap-2 text-xs font-black text-brand underline" href={buildWhatsAppUrl(result.mode === "estimate" && product ? `Ola, gostaria de consultar o envio de ${selectedQuantity} ${selectedQuantity === 1 ? "unidade" : "unidades"} de ${product.name} para o CEP ${formatPostalCode(normalizedPostalCode)}.` : "Ola, gostaria de consultar entrega para o meu CEP.")} rel="noreferrer" target="_blank">
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                {result.mode === "estimate" ? "Consultar envio no WhatsApp" : "Consultar no WhatsApp"}
              </a>
            ) : null}
            {!items.length && !result.invalid && !result.local && <Link className="mt-2 block text-xs font-bold text-brand underline" href="/catalogo">Escolher produtos</Link>}
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex items-start gap-3 border-t border-line pt-4">
        <Store className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
        <div>
          <strong className="block text-sm font-bold text-ink">Retirada na loja <span className="ml-1 rounded-full bg-emerald-50 px-2 py-1 text-xs text-emerald-800">Grátis</span></strong>
          <p className="mt-2 text-xs leading-5 text-muted">Av. Minas Gerais, 2263. Aguarde a confirmação antes de ir buscar.</p>
        </div>
      </div>
    </section>
  );
}
