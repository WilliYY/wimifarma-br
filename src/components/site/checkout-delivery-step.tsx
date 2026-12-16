"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Check, Clock, Loader2, MapPin, RotateCw, Store } from "lucide-react";
import type { CheckoutDraft } from "@/features/orders/checkout-draft";
import { postalAddressSchema } from "@/features/orders/postal-code";
import { formatPostalCode, normalizePostalCode } from "@/features/products/product-detail";
import { CheckoutShippingOptions } from "./checkout-shipping-options";
import { LocalShippingBenefitNote } from "./shipping-benefit-note";
import { isLocalDeliveryAddress, localDeliveryCity } from "@/features/shipping/delivery-policy";
import { readPreferredPostalCode, rememberPreferredPostalCode } from "@/features/shipping/preferred-postal-code";
import type { ShippingSelection } from "@/features/shipping/schema";
import { getPickupEstimate, pickupTimeLabel, pickupWaitLabel, synchronizedPickupTime } from "@/features/orders/pickup-estimate";
import { useCart } from "./cart-provider";
import { SupplierPreparationNotice } from "./supplier-preparation-notice";

type Address = CheckoutDraft["address"];
type Props = { address: Address; initialAddress?: Pick<Address, "street" | "neighborhood">; fulfillmentMethod: CheckoutDraft["fulfillmentMethod"]; onAddress: Dispatch<SetStateAction<Address>>; onMethod: (method: CheckoutDraft["fulfillmentMethod"]) => void; shippingSelection?: ShippingSelection; onShipping: (option?: ShippingSelection) => void; compact?: boolean; discountCents?: number; carrierShippingAvailable?: boolean; pickupRequiresConfirmation?: boolean };

export function CheckoutDeliveryStep({ address, initialAddress, fulfillmentMethod: requestedMethod, onAddress, onMethod, shippingSelection, onShipping, compact = false, discountCents = 0, carrierShippingAvailable = false, pickupRequiresConfirmation = false }: Props) {
  const { items } = useCart();
  const confirmationRequired = pickupRequiresConfirmation || items.some(item => item.pickupRequiresConfirmation);
  const pickupOnly = items.some(item => item.pickupOnly);
  const fulfillmentMethod = confirmationRequired || pickupOnly ? "PICKUP" : requestedMethod;
  const supplierOrder = items.some(item => item.inventorySource === "DISTRIBUTOR");
  const [status, setStatus] = useState({ loading: false, message: "", failed: false });
  const [retry, setRetry] = useState(0);
  const code = normalizePostalCode(address.postalCode);
  const initialStreet = initialAddress?.street ?? "";
  const initialNeighborhood = initialAddress?.neighborhood ?? "";
  const numberRef = useRef<HTMLInputElement>(null);
  const postalRef = useRef<HTMLInputElement>(null);
  const addressEdited = useRef(false);
  const setterRef = useRef(onAddress);
  useEffect(() => { setterRef.current = onAddress; }, [onAddress]);
  useEffect(() => {
    if (fulfillmentMethod !== "DELIVERY" || addressEdited.current || address.postalCode.trim()) return;
    const saved = readPreferredPostalCode();
    if (saved) setterRef.current(current => {
      if ([current.postalCode, current.number, current.complement, current.city, current.state].some(value => value.trim())) return current;
      if (current.street !== initialStreet || current.neighborhood !== initialNeighborhood) return current;
      return { ...current, postalCode: formatPostalCode(saved), street: "", neighborhood: "" };
    });
  }, [address.postalCode, fulfillmentMethod, initialNeighborhood, initialStreet]);
  const [pickupNow, setPickupNow] = useState<number | null>(null);
  const [pickupClockFailed, setPickupClockFailed] = useState(false);
  const [pickupRetry, setPickupRetry] = useState(0);
  useEffect(() => {
    if (fulfillmentMethod !== "PICKUP" || confirmationRequired) return;
    let clock: { time: number; started: number } | null = null;
    let disposed = false;
    let syncing = false;
    const controller = new AbortController();
    setPickupNow(null);
    setPickupClockFailed(false);
    const update = () => {
      if (clock) setPickupNow(clock.time + performance.now() - clock.started);
    };
    const sync = async () => {
      if (syncing) return;
      syncing = true;
      const requestedAt = performance.now();
      try {
        const response = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) });
        const payload = await response.json();
        if (!response.ok || typeof payload.timestamp !== "string") throw new Error("Pickup clock unavailable");
        const receivedAt = performance.now();
        const time = synchronizedPickupTime(payload.timestamp, receivedAt - requestedAt);
        if (!disposed) { clock = { time, started: receivedAt }; setPickupClockFailed(false); }
      } catch {
        if (!disposed) { clock = null; setPickupNow(null); setPickupClockFailed(true); }
      } finally {
        syncing = false;
        if (!disposed) update();
      }
    };
    const onVisibility = () => { if (document.visibilityState === "visible") void sync(); };
    void sync();
    const timer = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { disposed = true; controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [fulfillmentMethod, pickupRetry, confirmationRequired]);
  const pickupEstimate = pickupNow === null ? null : getPickupEstimate(new Date(pickupNow));

  useEffect(() => {
    if (code.length !== 8 || fulfillmentMethod !== "DELIVERY") { setStatus({ loading: false, message: "", failed: false }); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setStatus({ loading: true, message: "Consultando CEP...", failed: false });
      try {
        const response = await fetch(`/api/cep/${code}`, { signal: controller.signal });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : "Nao foi possivel consultar. Preencha o endereco e tente novamente.");
        const parsed = postalAddressSchema.safeParse(payload?.data);
        if (!parsed.success || parsed.data.postalCode !== code) throw new Error("Resposta de CEP invalida. Preencha o endereco manualmente.");
        if (controller.signal.aborted || normalizePostalCode(postalRef.current?.value ?? "") !== code) return;
        const found = parsed.data;
        rememberPreferredPostalCode(code);
        setterRef.current((current) => normalizePostalCode(current.postalCode) !== code ? current : {
          ...current, street: current.street || found.street, neighborhood: current.neighborhood || found.neighborhood,
          city: current.city || found.city, state: current.state || found.state,
        });
        setStatus({ loading: false, failed: false, message: found.street && found.neighborhood ? "Endereco encontrado. Confira os dados e informe o numero." : "CEP encontrado. Complete a rua, o bairro e o numero." });
        if (document.activeElement === postalRef.current && found.street && found.neighborhood) numberRef.current?.focus();
      } catch (error) {
        if (!controller.signal.aborted) setStatus({ loading: false, failed: true, message: error instanceof Error ? error.message : "Consulta indisponivel. Preencha o endereco manualmente." });
      }
    }, 350);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [code, fulfillmentMethod, retry]);

  const localCity = localDeliveryCity(code);
  const outsideCoverage = code.length === 8 && !localCity;
  const fieldClass = "checkout-field h-13 w-full min-w-0 rounded-xl border border-line bg-white px-4 text-base font-medium text-ink outline-none transition hover:border-ink/25 focus:border-brand focus:ring-4 focus:ring-brand/10";
  function field(label: string, key: keyof Address, maxLength: number, autoComplete = "off", placeholder = "") {
    return <label className="grid min-w-0 gap-2 text-sm font-semibold text-ink"><span>{compact && key === "complement" ? <>Complemento<span className="sr-only"> (opcional)</span></> : label}</span><input autoComplete={autoComplete} className={fieldClass} maxLength={maxLength} name={key} onChange={(event) => { addressEdited.current = true; onAddress((current) => ({ ...current, [key]: key === "state" ? event.target.value.replace(/[^a-z]/gi, "").toUpperCase() : event.target.value })); }} placeholder={placeholder} ref={key === "number" ? numberRef : undefined} required={key !== "complement"} value={address[key]} /></label>;
  }
  return <div className={compact ? "checkout-delivery-compact" : undefined}>
    {supplierOrder && !confirmationRequired && <div className="mb-4"><SupplierPreparationNotice /></div>}
    {pickupOnly && <p className="mb-4 text-sm font-semibold text-ink" role="status">Este carrinho está disponível somente para retirada na farmácia, sem entrega local ou transportadora.</p>}
    {!compact && <><h2 className="text-lg font-black text-ink">Como deseja receber?</h2><p className="mt-2 text-sm leading-6 text-muted">{pickupOnly ? "Retire na Wimifarma após o aviso de preparo." : "Consulte a entrega pelo CEP ou retire na Wimifarma."}</p></>}
    <fieldset className={`${compact ? "mt-0" : "mt-6 sm:grid-cols-2"} grid gap-3`}><legend className="sr-only">Entrega ou retirada</legend>
      {([{ value: "DELIVERY", label: "Receber em casa", detail: "Consulte a cobertura pelo CEP", Icon: MapPin }, { value: "PICKUP", label: "Retirar na farmacia", detail: "Av. Minas Gerais, 2263", Icon: Store }] as const).filter(option => (!confirmationRequired && !pickupOnly) || option.value === "PICKUP").map(({ value, label, detail, Icon }) => <label className={`relative flex ${compact ? "min-h-20" : "min-h-24"} cursor-pointer items-center gap-3 rounded-xl border p-4 transition focus-within:ring-2 focus-within:ring-brand ${fulfillmentMethod === value ? "border-brand bg-brand-soft" : "border-line hover:border-brand/40 hover:bg-surface-subtle/50"}`} key={value}><input checked={fulfillmentMethod === value} className="sr-only" name="fulfillment" onChange={() => onMethod(value)} type="radio" value={value} /><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white"><Icon className="h-4 w-4 text-brand" /></span><span className="min-w-0"><strong className="block text-sm text-ink">{label}</strong><span className="mt-1 block text-xs leading-5 text-muted">{detail}</span></span>{fulfillmentMethod === value && <Check className="ml-auto h-4 w-4 shrink-0 text-brand" />}</label>)}
    </fieldset>
    {fulfillmentMethod === "DELIVERY" ? <>
      <div className={`delivery-address-grid mt-5 grid min-w-0 items-end gap-3 ${compact ? "grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-12"}`}>
        <label className={`grid min-w-0 gap-2 text-sm font-semibold text-ink ${compact ? "" : "lg:col-span-3"}`}><span>CEP</span><input autoComplete="postal-code" className={fieldClass} inputMode="numeric" maxLength={9} name="postalCode" onChange={(event) => { addressEdited.current = true; const postalCode = formatPostalCode(event.target.value); onAddress((current) => normalizePostalCode(current.postalCode) === normalizePostalCode(postalCode) ? { ...current, postalCode } : { ...current, postalCode, street: "", number: "", complement: "", neighborhood: "", city: "", state: "" }); }} placeholder="00000-000" ref={postalRef} required value={address.postalCode} /></label>
        <div className={compact ? "" : "lg:col-span-3"}>{field("Numero", "number", 20, "off", "Nº da casa")}</div>
        <div className={compact ? "col-span-2" : "lg:col-span-6"}>{field("Endereco", "street", 120, "address-line1", "Rua ou avenida")}</div>
        <div className={compact ? "" : "lg:col-span-4"}>{field("Bairro", "neighborhood", 80, "address-level3")}</div>
        <div className={compact ? "" : "lg:col-span-4"}>{field("Complemento (opcional)", "complement", 80, "off", "Apto, bloco, referência")}</div>
        <div className={`grid min-w-0 grid-cols-[minmax(0,1fr)_4.5rem] gap-3 ${compact ? "col-span-2" : "lg:col-span-4"}`}>{field("Cidade", "city", 80, "address-level2")}{field("UF", "state", 2, "address-level1")}</div>
      </div>
      <div aria-live="polite" className="mt-3 flex min-h-6 flex-wrap items-center gap-2 text-xs text-muted">{status.loading && <Loader2 className="h-4 w-4 animate-spin" />}<span>{status.message}</span>{status.failed && <button className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded px-2 font-bold text-brand focus-visible:ring-2 focus-visible:ring-brand" onClick={() => setRetry((value) => value + 1)} type="button"><RotateCw className="h-3 w-3" />Tentar novamente</button>}</div>
      {localCity && isLocalDeliveryAddress(address) && <div className="mt-3 rounded-lg border border-emerald-100 bg-emerald-50 p-3 text-xs leading-5 text-emerald-800"><LocalShippingBenefitNote city={localCity} /><p className="mt-1">Equipe Wimifarma. Prazo e disponibilidade confirmados no atendimento.</p></div>}
      {outsideCoverage && <CheckoutShippingOptions key={code} postalCode={code} selected={shippingSelection} onSelect={onShipping} discountCents={discountCents} available={carrierShippingAvailable} onPickup={() => onMethod("PICKUP")} />}
    </> : <div className="mt-5 rounded-xl border border-emerald-100 bg-emerald-50/60 p-4">
      <p className="font-bold text-ink">Retirada gratuita na Wimifarma</p>
      <p className="mt-1 text-sm text-muted">Av. Minas Gerais, 2263, Ivate-PR</p>
      {!supplierOrder && !confirmationRequired && <><div className="mt-4 border-t border-emerald-100 pt-4" role="status">
        <p className="flex items-start gap-2 font-bold text-pharma-green"><Clock aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />{pickupEstimate ? pickupEstimate.openNow && pickupEstimate.readyToday ? "Pronto em até 30 minutos" : `Pronto ${pickupEstimate.readyToday ? "hoje" : "amanhã"} até ${pickupTimeLabel(pickupEstimate.readyAt)}` : pickupClockFailed ? "Consulte com a equipe a previsão de retirada" : "Calculando previsão de retirada..."}</p>
        {pickupEstimate && (!pickupEstimate.openNow || !pickupEstimate.readyToday) && <p className="mt-2 text-sm font-semibold text-ink">Previsão de espera: {pickupWaitLabel(pickupEstimate.waitMinutes)}.</p>}
        {pickupClockFailed && <button className="mt-2 inline-flex min-h-9 cursor-pointer items-center gap-1 rounded px-2 text-xs font-bold text-brand focus-visible:ring-2 focus-visible:ring-brand" onClick={() => setPickupRetry(value => value + 1)} type="button"><RotateCw aria-hidden="true" className="h-3 w-3" />Recalcular previsão</button>}
      </div>
      <p className="mt-2 text-xs leading-5 text-muted">30 minutos de preparo após a confirmação do pedido, contados no horário de atendimento: todos os dias, das 7h30 às 18h30.</p></>}
      {confirmationRequired && <p className="mt-4 text-sm leading-6 text-ink" role="status">Solicitação de retirada. A farmácia confirma a disponibilidade antes de você pagar. Aguarde a confirmação antes de ir à loja.</p>}
      <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-pharma-green"><Store aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />Aguarde a equipe confirmar que o pedido está pronto.</p>
    </div>}
    {!confirmationRequired && !pickupOnly && <p className="mt-4 text-xs leading-5 text-muted">Consulte seu CEP para frete grátis. O benefício depende dos produtos, da composição do pedido e da cotação atual.</p>}
  </div>;
}
