"use client";

import { productImageAlt } from "@/features/products/image-placeholder";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState, type SetStateAction } from "react";
import { ArrowLeft, ArrowRight, Banknote, Check, CreditCard, Loader2, LockKeyhole, PackageCheck, QrCode, ShoppingBag, Truck, UserRound } from "lucide-react";
import { useCart } from "./cart-provider";
import { ProductImagePlaceholder } from "./product-image-placeholder";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { useCheckoutSession } from "@/hooks/use-checkout-session";
import { checkoutEmailError, checkoutStepError, type CheckoutDraft } from "@/features/orders/checkout-draft";
import { shippingCustomerPrice } from "@/features/shipping/benefit-policy";
import { CheckoutDeliveryStep } from "./checkout-delivery-step";
import { CheckoutStoreCredit } from "./checkout-store-credit";
import { CheckoutCashback } from "./checkout-cashback";
import { CheckoutWimiCoins } from "./checkout-wimicoins";
import { CheckoutPrescriptionUpload, type CheckoutPrescription } from "./checkout-prescription";
import { normalizePostalCode } from "@/features/products/product-detail";
import { productDisplayName } from "@/features/products/display-name";
import { isLocalDeliveryAddress } from "@/features/shipping/delivery-policy";
import { OnlinePayment, type PaymentView } from "./online-payment";
import { requiresPharmacyShippingSupport } from "@/features/shipping/eligibility";
import { allocateOrderBenefits } from "@/features/orders/benefits";
import { cartIdentity } from "@/features/orders/cart-identity";
import { checkoutAttempt, clearSessionPointers, forgetAttempt, linkPayment, paymentLink, sessionBelongsTo, withCheckoutLock } from "./checkout-links";
import { PIX_DISCOUNT_PERCENT, pixDiscountCents } from "@/features/payments/pix-discount";

type PaymentConfig = { publicKey: string; environment: string; brands: { id: string; name: string; image: string | null }[] } | null;
type PaymentMethodChoice = "pix" | "card" | "cash" | "manual-card";
type Result = { id: string; number: string; totalCents: number; paymentMethod: string; preparationReadyAt?: string | null; pickupRequiresConfirmation?: boolean };
type Props = { initialCustomer: { name: string; phone: string; email: string; street: string; neighborhood: string }; draftOwner?: string; isCustomer?: boolean; paymentConfig?: PaymentConfig; pixUnavailable?: boolean; carrierShippingAvailable?: boolean };
const money = (cents: number) => new Intl.NumberFormat("pt-BR", { currency: "BRL", style: "currency" }).format(cents / 100);
const fieldClass = "checkout-field h-13 w-full min-w-0 rounded-xl border border-line bg-white px-4 text-base font-medium text-ink outline-none transition hover:border-ink/25 focus:border-brand focus:ring-4 focus:ring-brand/10 disabled:cursor-not-allowed";
const panelClass = "min-w-0 overflow-hidden rounded-2xl border border-line bg-white p-4 shadow-[0_8px_30px_-20px_rgba(17,24,39,0.18)] sm:p-6 2xl:p-7";

export function CheckoutPage({ initialCustomer, draftOwner = "guest", isCustomer = false, paymentConfig = null, pixUnavailable = false, carrierShippingAvailable = false }: Props) {
  const { checkoutRevision, settleCheckout, paymentOwner, pendingPayment, hydrated, items, itemCount, subtotalCents } = useCart();
  const needsPrescription = items.some(item => item.prescriptionType === "ANTIMICROBIAL");
  const { draft, setDraft, ready, clearDraft } = useCheckoutSession({
    customer: { name: initialCustomer.name, phone: initialCustomer.phone, email: initialCustomer.email },
    address: { postalCode: "", street: initialCustomer.street, number: "", complement: "", neighborhood: initialCustomer.neighborhood, city: "", state: "" },
    fulfillmentMethod: "DELIVERY", paymentMethod: paymentConfig ? "ONLINE" : "PIX", onlineMethod: "pix", notes: "",
  }, draftOwner, true, !needsPrescription);
  const { customer, address, notes, shippingSelection: storedShippingSelection } = draft;
  const pickupRequiresConfirmation = items.some(item => item.pickupRequiresConfirmation);
  const pickupOnly = items.some(item => item.pickupOnly);
  const fulfillmentMethod = pickupRequiresConfirmation || pickupOnly ? "PICKUP" : draft.fulfillmentMethod;
  const effectiveDraft = { ...draft, fulfillmentMethod };
  const requiresShippingSupport = items.some(requiresPharmacyShippingSupport);
  const shippingSelection = !pickupOnly && !pickupRequiresConfirmation && carrierShippingAvailable && !requiresShippingSupport ? storedShippingSelection : undefined;
  const [shippingQuoteRevision, setShippingQuoteRevision] = useState(0);
  const [privacyConsent, setPrivacyConsent] = useState(true);
  const [error, setError] = useState("");
  const [rejectedEmail, setRejectedEmail] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [prescription, setPrescription] = useState<CheckoutPrescription | null>(null);
  const [order, setOrder] = useState<Result | null>(null);
  const [onlineOrder, setOnlineOrder] = useState<string | null>(null);
  const [initialPayment, setInitialPayment] = useState<PaymentView | null>(null);
  const [paymentSelection, setPaymentSelection] = useState<{ owner: string; method: PaymentMethodChoice } | null>(null);
  const [storeCreditRedeemCents, setStoreCreditRedeemCents] = useState(0);
  const [cashbackRedeemCents, setCashbackRedeemCents] = useState(0);
  const [wimicoinsRedeemPoints, setWimicoinsRedeemPoints] = useState(0);
  const sending = useRef(false);
  const requestAttempt = useRef<{ signature: string; id: string; revision: string } | null>(null);
  const cartKey = cartIdentity(items);
  const prescriptionScope = `${draftOwner}:${cartKey}`;
  const prescriptionAttachment = needsPrescription && prescription?.scope === prescriptionScope ? prescription : null;
  const discountScope = `${draftOwner}:${cartKey}`;
  const [cashbackOwner, setCashbackOwner] = useState(draftOwner);
  const [selectedScope, setSelectedScope] = useState(discountScope);
  const cashbackDiscountCents = !pickupRequiresConfirmation && isCustomer && cashbackOwner === draftOwner ? Math.max(0, Math.min(cashbackRedeemCents, subtotalCents)) : 0;
  const benefitItems = items.map(item => ({ totalCents: item.unitPriceCents * item.quantity, wimicoinsEligible: !item.requiresPrescription && !item.isPopularPharmacy }));
  const allocation = allocateOrderBenefits(benefitItems, cashbackDiscountCents, 0);
  const wimicoinsCapPoints = allocation.reduce((sum, item, index) => sum + (benefitItems[index].wimicoinsEligible ? item.paidCents : 0), 0);
  const wimicoinsDiscountCents = !pickupRequiresConfirmation && isCustomer && selectedScope === discountScope ? Math.max(0, Math.min(wimicoinsRedeemPoints, wimicoinsCapPoints)) : 0;
  const storeCreditCapCents = Math.max(0, subtotalCents - cashbackDiscountCents - wimicoinsDiscountCents);
  const storeCreditDiscountCents = !pickupRequiresConfirmation && isCustomer && selectedScope === discountScope ? Math.min(storeCreditRedeemCents, storeCreditCapCents) : 0;
  const discountCents = cashbackDiscountCents + wimicoinsDiscountCents + storeCreditDiscountCents;
  useEffect(() => { setStoreCreditRedeemCents(0); }, [storeCreditCapCents]);
  const previousCart = useRef(cartKey);
  const resumeKey = `wimifarma-active-payment:${draftOwner}`;
  useEffect(() => {
    setCashbackRedeemCents(0); setCashbackOwner(draftOwner);
  }, [draftOwner]);
  useEffect(() => {
    setStoreCreditRedeemCents(0); setWimicoinsRedeemPoints(0); setSelectedScope(discountScope);
  }, [discountScope]);
  useEffect(() => {
    if (!hydrated || submitting || onlineOrder) return;
    try {
      const value = sessionStorage.getItem(resumeKey);
      if (!value || !/^[a-zA-Z0-9_-]{1,80}$/.test(value)) return;
      const expected = sessionStorage.getItem(`wimifarma-payment-revision:${value}`);
      const ownerKey = `wimifarma-payment-owner:${value}`;
      if (!expected && !sessionStorage.getItem(ownerKey) &&
          sessionStorage.getItem(`wimifarma-payment-attempt:${value}`) === `wimifarma-checkout-attempt:${draftOwner}`) {
        sessionStorage.setItem(ownerKey, paymentOwner);
      }
      if (!sessionBelongsTo(value, paymentOwner)) return;
      const current = paymentLink(paymentOwner);
      if (expected && (expected !== checkoutRevision(items) || (current && current.orderId !== value))) {
        clearSessionPointers(value);
        return;
      }
      setOnlineOrder(value);
    } catch { /* Cookie authorization still permits the payment URL. */ }
  }, [resumeKey, draftOwner, paymentOwner, items, checkoutRevision, hydrated, submitting, onlineOrder]);
  useEffect(() => {
    if (pendingPayment && !submitting && !onlineOrder) setOnlineOrder(pendingPayment);
  }, [pendingPayment, submitting, onlineOrder]);
  useEffect(() => {
    if (previousCart.current !== cartKey) { previousCart.current = cartKey; setDraft(current => ({ ...current, shippingSelection: undefined })); }
  }, [cartKey, setDraft]);
  useEffect(() => {
    if (ready && hydrated && storedShippingSelection && (!carrierShippingAvailable || requiresShippingSupport)) setDraft(current => ({ ...current, shippingSelection: undefined }));
  }, [ready, hydrated, storedShippingSelection, carrierShippingAvailable, requiresShippingSupport, setDraft]);
  const local = fulfillmentMethod === "PICKUP" || (!shippingSelection && isLocalDeliveryAddress(address));
  const selectedMethod = paymentSelection?.owner === draftOwner ? paymentSelection.method : null;
  const method = pickupRequiresConfirmation ? selectedMethod === "manual-card" ? "manual-card" : "cash" : (selectedMethod === "cash" && !local)
    || (selectedMethod === "manual-card" && (!local || paymentConfig))
    || (selectedMethod === "pix" && pixUnavailable) || (selectedMethod === "card" && !paymentConfig) ? null : selectedMethod;
  const online = Boolean(!pickupRequiresConfirmation && paymentConfig && method && method !== "cash");
  const activeOnlineOrder = pickupRequiresConfirmation ? null : onlineOrder;
  const paymentMethod = online ? "ONLINE" : method === "cash" ? "CASH" : method === "manual-card" ? "CARD_ON_DELIVERY" : "PIX";
  const pixDiscount = method === "pix" ? pixDiscountCents(subtotalCents - discountCents) : 0;
  const deliveryKnown = fulfillmentMethod === "PICKUP" || Boolean(shippingSelection) || isLocalDeliveryAddress(address);
  const fee = fulfillmentMethod === "PICKUP" ? 0 : shippingCustomerPrice(shippingSelection);
  const total = subtotalCents - discountCents - pixDiscount + fee;
  const emailRejected = online && Boolean(rejectedEmail) && rejectedEmail === customer.email.trim().toLowerCase();
  const emailError = emailRejected ? "O pagamento foi recusado com este e-mail. Corrija o endereço ou informe outro."
    : checkoutEmailError(customer.email, online);
  const showEmailError = Boolean(emailError && (emailTouched || emailRejected));
  const contactReady = !checkoutStepError(0, effectiveDraft) && !emailError;
  const deliveryReady = !checkoutStepError(1, { ...effectiveDraft, shippingSelection });
  const carrierDestination = normalizePostalCode(address.postalCode).length === 8 && !isLocalDeliveryAddress(address);
  const shippingStatus = !carrierDestination ? "Informe o CEP" : requiresShippingSupport ? "Atendimento" : !carrierShippingAvailable ? "Indisponível" : "Selecione o frete";
  function setAddress(value: SetStateAction<CheckoutDraft["address"]>) {
    setDraft(current => { const next = typeof value === "function" ? value(current.address) : value; return { ...current, address: next, shippingSelection: normalizePostalCode(next.postalCode) === normalizePostalCode(current.address.postalCode) ? current.shippingSelection : undefined }; });
  }
  function selectPayment(value: PaymentMethodChoice) {
    setPaymentSelection({ owner: draftOwner, method: value });
    setError(""); setDraft(current => ({ ...current, onlineMethod: value === "card" ? "card" : "pix", paymentMethod: value === "cash" ? "CASH" : value === "manual-card" ? "CARD_ON_DELIVERY" : paymentConfig ? "ONLINE" : "PIX" }));
  }
  function forgetActivePayment() {
    try {
      if (sessionStorage.getItem(resumeKey) === onlineOrder) sessionStorage.removeItem(resumeKey);
    } catch { /* Optional persistence. */ }
  }
  function finishPayment() {
    setError("");
    clearDraft();
  }
  function focusEmail() {
    setEmailTouched(true);
    requestAnimationFrame(() => document.getElementById("checkout-email")?.focus());
  }
  function resetPayment(invalidEmail?: string) {
    // The previous attachment and its submission key belong to the closed order.
    setPrescription(null);
    setError(needsPrescription ? "Para uma nova tentativa, anexe a receita novamente. O envio anterior pertence ao pedido encerrado." : "");
    if (invalidEmail !== undefined) {
      setRejectedEmail(invalidEmail.trim().toLowerCase());
      focusEmail();
    }
    setOnlineOrder(null); setInitialPayment(null); requestAttempt.current = null;
    try { sessionStorage.removeItem(resumeKey); sessionStorage.removeItem(`wimifarma-checkout-attempt:${draftOwner}`); } catch { /* Optional persistence. */ }
  }
  async function submitOrder() {
    if (sending.current) throw new Error("Já estamos enviando este pedido.");
    if (!method) {
      const message = "Escolha uma forma de pagamento para continuar.";
      setError(message); throw new Error(message);
    }
    if (emailError) {
      focusEmail();
      setError(emailError);
      throw new Error(emailError);
    }
    if (needsPrescription && (!isCustomer || !prescriptionAttachment)) {
      const message = "Entre na sua conta e envie a receita do antimicrobiano antes de concluir.";
      setError(message); throw new Error(message);
    }
    const carrierBlocked = fulfillmentMethod === "DELIVERY" && carrierDestination && !shippingSelection && (!carrierShippingAvailable || requiresShippingSupport);
    const invalid = checkoutStepError(0, effectiveDraft) || (carrierBlocked ? requiresShippingSupport ? "Este carrinho precisa de atendimento farmacêutico. Escolha retirada ou fale com a equipe." : "A entrega por transportadora está indisponível. Escolha retirada ou fale com a equipe." : checkoutStepError(1, { ...effectiveDraft, shippingSelection }));
    if (invalid || !privacyConsent) {
      const message = invalid || "Revise os dados e confirme a política de privacidade.";
      setError(message); throw new Error(message);
    }
    sending.current = true; setSubmitting(true); setError("");
    try {
      const body = { address: fulfillmentMethod === "DELIVERY" ? address : undefined, customer: { ...customer, email: customer.email.trim() }, fulfillmentMethod,
        ...(prescriptionAttachment ? { prescriptionUploadId: prescriptionAttachment.id } : {}),
        items: items.map(item => ({ productId: item.id, quantity: item.quantity, expectedUnitPriceCents: item.unitPriceCents })), notes, paymentMethod, privacyConsent,
        storeCreditRedeemCents: storeCreditDiscountCents, cashbackRedeemCents: cashbackDiscountCents, wimicoinsRedeemPoints: wimicoinsDiscountCents, shippingToken: fulfillmentMethod === "DELIVERY" ? shippingSelection?.token : undefined,
        ...(online ? { onlineMethod: method === "card" ? "card" : "pix", onlineInstallments: method === "card" ? draft.onlineInstallments ?? 1 : 1 } : {}) };
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(body)));
      const signature = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, "0")).join("");
      const storageKey = `wimifarma-checkout-attempt:${draftOwner}`;
      const result = await withCheckoutLock(paymentOwner, async () => {
        const revision = checkoutRevision(items);
        if (!revision) throw new Error("A cesta mudou em outra aba. Confira os itens antes de continuar.");
        const pending = paymentLink(paymentOwner);
        if (pending?.revision === revision) {
          setOnlineOrder(pending.orderId);
          return null;
        }
        const last = requestAttempt.current;
        const retryId = last?.signature === signature && last.revision === revision ? last.id : undefined;
        const attempt = checkoutAttempt(paymentOwner, revision, signature, storageKey, prescriptionAttachment?.submissionId ?? retryId);
        requestAttempt.current = attempt;
        try { sessionStorage.setItem(storageKey, JSON.stringify(attempt)); } catch { /* In-memory fallback. */ }
        const response = await fetch("/api/pedidos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, checkoutRequestId: attempt.id }) });
        const payload = await response.json().catch(() => null);
        if (response.status === 409 && body.shippingToken) { setDraft(current => ({ ...current, shippingSelection: undefined })); setShippingQuoteRevision(current => current + 1); }
        if (!response.ok || typeof payload?.data?.id !== "string" || typeof payload.data.number !== "string" || !Number.isSafeInteger(payload.data.totalCents)) throw new Error(payload?.error || "Não foi possível confirmar o envio. Consulte a equipe antes de repetir.");
        const created = payload.data as Result;
        if (created.paymentMethod === "ONLINE") {
          linkPayment(paymentOwner, revision, created.id);
          try {
            sessionStorage.setItem(resumeKey, created.id);
            sessionStorage.setItem(`wimifarma-payment-owner:${created.id}`, paymentOwner);
            sessionStorage.setItem(`wimifarma-payment-cart:${created.id}`, cartKey);
            sessionStorage.setItem(`wimifarma-payment-revision:${created.id}`, revision);
            sessionStorage.setItem(`wimifarma-payment-attempt:${created.id}`, storageKey);
          } catch { /* The secure cookie still authorizes the payment URL. */ }
        } else settleCheckout(revision);
        forgetAttempt(paymentOwner, attempt.id);
        return created;
      });
      if (!result) return;
      if (result.paymentMethod === "ONLINE") {
        try {
          if (method === "card") return;
          const payment = await fetch(`/api/pagamentos/${result.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ method: "pix", email: customer.email.trim() }) });
          const paymentPayload = await payment.json().catch(() => null);
          if (!payment.ok) throw new Error(paymentPayload?.error || "Consulte a situação do pagamento antes de tentar novamente.");
          if (paymentPayload?.data?.orderId === result.id) setInitialPayment(paymentPayload.data);
        } finally { setOnlineOrder(result.id); }
        return;
      }
      setOrder(result); requestAttempt.current = null;
      try { sessionStorage.removeItem(storageKey); } catch { /* Optional persistence. */ }
      window.dispatchEvent(new Event("wimifarma:cashback-updated")); window.dispatchEvent(new Event("wimifarma:club-updated")); clearDraft();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível enviar o pedido."); throw caught; }
    finally { sending.current = false; setSubmitting(false); }
  }
  if (!hydrated || !ready) return <CheckoutShell><div className="h-96 animate-pulse rounded-2xl border border-line bg-white" /></CheckoutShell>;
  if (order) return <CheckoutSuccess order={order} />;
  if (!items.length && !activeOnlineOrder) return <CheckoutShell><div className="rounded-2xl border border-line bg-white px-5 py-12 text-center"><PackageCheck className="mx-auto h-12 w-12 text-brand" /><h1 className="mt-4 text-2xl font-black">Seu carrinho está vazio</h1><Link className="mt-5 inline-block font-bold text-brand" href="/catalogo">Encontrar produtos →</Link></div></CheckoutShell>;
  return <CheckoutShell>
    <Link href="/carrinho" className="mb-5 inline-flex min-h-8 items-center gap-2 rounded-md text-sm font-semibold text-muted transition hover:text-brand focus-visible:outline-2 focus-visible:outline-brand"><ArrowLeft className="h-4 w-4" />Voltar ao carrinho</Link>
    <header className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-white px-4 py-5 sm:mb-6 sm:px-7 sm:py-6">
      <div className="min-w-0">
        <p className="mb-2 text-[11px] font-black uppercase tracking-[0.18em] text-brand">Sua compra na Wimifarma</p>
        <h1 className="text-2xl font-black tracking-tight text-ink sm:text-4xl">Finalize sua compra</h1>
        <p className="mt-2 text-sm leading-6 text-muted">Tudo em uma página. Confira seus dados e escolha como receber.</p>
      </div>
      <div className="flex items-center gap-2 rounded-xl bg-surface-subtle px-3 py-2 sm:gap-3 sm:px-4 sm:py-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-pharma-green sm:h-10 sm:w-10"><LockKeyhole className="h-4 w-4 sm:h-5 sm:w-5" /></span>
        <div><strong className="block text-xs font-bold text-ink sm:text-sm">Conexão protegida</strong><span className="mt-1 hidden text-xs text-muted sm:block">Checkout Wimifarma</span></div>
      </div>
    </header>
    <div className="grid items-start gap-4 sm:gap-6 md:grid-cols-2 min-[86.25rem]:grid-cols-3 min-[86.25rem]:items-stretch">
      <section className={panelClass} data-checkout-panel="customer">
        <PanelTitle number="1" Icon={UserRound} title="Seus dados" description="Para acompanhar e receber seu pedido." complete={contactReady} />
        <fieldset disabled={Boolean(activeOnlineOrder) || submitting} className="mt-5 grid min-w-0 gap-4 disabled:opacity-70">
          <Field label="Nome completo" autoComplete="name" maxLength={120} required value={customer.name} onChange={event => setDraft(current => ({ ...current, customer: { ...current.customer, name: event.target.value } }))} />
          <Field label="WhatsApp / telefone" autoComplete="tel" inputMode="tel" maxLength={20} required placeholder="+55 (44) 99999-9999" value={customer.phone} onChange={event => setDraft(current => ({ ...current, customer: { ...current.customer, phone: event.target.value } }))} />
          <div className="grid gap-1.5">
            <Field id="checkout-email" label={online ? "E-mail" : "E-mail (opcional)"} autoComplete="email" type="email"
              maxLength={160} required={online} value={customer.email} autoCapitalize="none" spellCheck={false}
              aria-invalid={showEmailError} aria-describedby={showEmailError ? "checkout-email-error" : undefined}
              onBlur={() => setEmailTouched(true)} onChange={event => {
                const email = event.target.value;
                if (error === emailError) setError("");
                setDraft(current => ({ ...current, customer: { ...current.customer, email } }));
              }} />
            {showEmailError && <p id="checkout-email-error" role="alert" className="text-sm font-semibold text-brand">{emailError}</p>}
          </div>
          <label className="grid gap-2 text-sm font-semibold text-ink">Observação (opcional)<textarea className={`${fieldClass} h-20 resize-y py-3`} maxLength={500} value={notes} placeholder="Referência para entrega ou troco" onChange={event => setDraft(current => ({ ...current, notes: event.target.value }))} /></label>
        </fieldset>
        {!activeOnlineOrder && <details className="mt-6 rounded-xl border border-line bg-surface-subtle/60 p-4">
          <summary className="cursor-pointer text-sm font-bold text-ink focus-visible:outline-2 focus-visible:outline-brand">Sua cesta · {itemCount} {itemCount === 1 ? "item" : "itens"}</summary>
          <div className="mt-4 grid gap-4">{items.map(item => <div className="flex min-w-0 items-center gap-3" key={item.id}>
            <div className="relative grid h-14 w-14 shrink-0 place-items-center rounded-xl border border-line bg-white p-1.5">
              {item.imageUrl ? <Image src={item.imageUrl} alt={productImageAlt(item.name, item.imageUrl)} width={56} height={56} sizes="56px" className="h-full w-full object-contain" /> : <ProductImagePlaceholder catalogClassification={item.catalogClassification} name={item.name} category={item.category} requiresPrescription={item.requiresPrescription} isPopularPharmacy={item.isPopularPharmacy} className="h-full w-full" showLabel={false} />}
              <span className="absolute -right-1.5 -top-1.5 grid min-h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[10px] font-bold text-white" aria-label={`${item.quantity} unidades`}>{item.quantity}</span>
            </div>
            <div className="min-w-0 flex-1"><p className="text-xs font-medium leading-5 text-ink">{productDisplayName(item.name)}</p><strong className="mt-1 block text-sm font-black text-ink">{money(item.unitPriceCents * item.quantity)}</strong></div>
          </div>)}</div>
          <Link href="/carrinho" className="mt-4 inline-flex min-h-8 items-center gap-1 text-xs font-bold text-brand hover:underline">Editar minha cesta<ArrowRight className="h-3 w-3" /></Link>
        </details>}
      </section>
      <section className={panelClass} data-checkout-panel="delivery"><PanelTitle number="2" Icon={Truck} title="Entrega ou retirada" description="Escolha a opção mais conveniente." complete={deliveryReady} /><fieldset disabled={Boolean(activeOnlineOrder) || submitting} className="mt-5 min-w-0 disabled:opacity-70"><legend className="sr-only">Dados da entrega</legend><CheckoutDeliveryStep key={shippingQuoteRevision} compact pickupRequiresConfirmation={pickupRequiresConfirmation} carrierShippingAvailable={carrierShippingAvailable} address={address} initialAddress={{ street: initialCustomer.street, neighborhood: initialCustomer.neighborhood }} fulfillmentMethod={fulfillmentMethod} onAddress={setAddress} discountCents={discountCents} shippingSelection={shippingSelection} onMethod={value => setDraft(current => ({ ...current, fulfillmentMethod: value, shippingSelection: undefined }))} onShipping={value => setDraft(current => ({ ...current, shippingSelection: value }))} /></fieldset></section>
      <section className={`${panelClass} relative md:col-span-2 min-[86.25rem]:col-span-1`} data-checkout-panel="payment">
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-brand" />
        <PanelTitle number="3" Icon={CreditCard} title="Pagamento" description="Confira o total e finalize com segurança." />
        {needsPrescription && !activeOnlineOrder && <div className="mt-4"><CheckoutPrescriptionUpload key={prescriptionScope} customer={isCustomer} scope={prescriptionScope} items={items.map(item => ({ productId: item.id, quantity: item.quantity }))} attachment={prescriptionAttachment} disabled={submitting} onUpload={setPrescription} /></div>}
        {activeOnlineOrder ? <><OnlinePayment embedded orderId={activeOnlineOrder} initialData={initialPayment} initialMethod={draft.onlineMethod ?? "pix"} onPaid={finishPayment} onTerminal={forgetActivePayment} onReview={resetPayment} />{error && <p className="mt-4 rounded-lg bg-brand-soft p-3 text-sm text-brand" role="alert">{error}</p>}</> : <>
          {pixUnavailable && !pickupRequiresConfirmation && <p role="alert" className="mt-4 text-sm font-semibold text-brand">
            Pix temporariamente indisponível. <button type="button" className="underline" onClick={() => window.location.reload()}>Atualizar e tentar novamente</button>
          </p>}
          <fieldset className="mt-5 grid grid-cols-2 gap-2" disabled={submitting}><legend className="sr-only">Forma de pagamento</legend>{!pickupRequiresConfirmation && !pixUnavailable && <PaymentChoice selected={method === "pix"} onSelect={() => selectPayment("pix")} label="Pix" detail={`${PIX_DISCOUNT_PERCENT}% de desconto`} Icon={QrCode} />}<PaymentChoice selected={method === "card" || method === "manual-card"} onSelect={() => selectPayment(!pickupRequiresConfirmation && paymentConfig ? "card" : "manual-card")} label={pickupRequiresConfirmation ? "Maquininha na retirada" : "Cartão"} detail={!pickupRequiresConfirmation && paymentConfig ? "Até 3x sem juros" : "Na maquininha"} Icon={CreditCard} disabled={!paymentConfig && !local} />{local && <div className="col-span-2"><PaymentChoice selected={method === "cash"} onSelect={() => selectPayment("cash")} label={fulfillmentMethod === "PICKUP" ? "Dinheiro na retirada" : "Dinheiro na entrega local"} detail="Pague ao receber" Icon={Banknote} /></div>}</fieldset>
          <p className="mt-3 text-xs leading-5 text-muted">{pickupRequiresConfirmation ? "Solicitação de retirada. A farmácia confirma a disponibilidade antes de você pagar. Aguarde a confirmação antes de ir à loja." : !method ? pixUnavailable ? "Escolha outra forma de pagamento ou tente novamente." : "Escolha como deseja pagar. No Pix, você recebe 3% de desconto nos produtos." : method === "cash" ? "Apenas retirada ou entrega local em Ivaté e Douradina. Informe o troco nas observações." : method === "manual-card" ? "Pague na maquininha ao receber ou retirar." : !paymentConfig ? "A farmácia enviará os dados do Pix após confirmar o pedido." : method === "pix" ? "QR Code e copia e cola aqui na tela. Você terá 2 horas para pagar." : "Até 3x sem juros. Acima de 3x, juros e total calculados pelo Mercado Pago."}</p>
          {pixDiscount > 0 && <p className="mt-3 rounded-xl bg-emerald-50 px-3.5 py-3 text-xs leading-5 text-emerald-900"><strong>Você economiza {money(pixDiscount)} no Pix.</strong> Os {PIX_DISCOUNT_PERCENT}% são calculados nos produtos após cashback, WimiCoins e crédito de compra. Frete sem desconto.</p>}
          {method === "card" && paymentConfig?.brands.length ? <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Bandeiras disponíveis no Mercado Pago">{paymentConfig.brands.map(brand => <span key={brand.id} className="grid h-7 min-w-10 place-items-center rounded border border-line px-1.5">{brand.image ? <Image unoptimized src={brand.image} alt={brand.name} width={36} height={20} className="h-5 w-auto max-w-12 object-contain" /> : <span className="text-[10px] font-semibold">{brand.name}</span>}</span>)}</div> : null}
          {isCustomer && !pickupRequiresConfirmation && <fieldset disabled={submitting} key={draftOwner}><CheckoutWimiCoins capPoints={wimicoinsCapPoints} selectedPoints={wimicoinsRedeemPoints} onSelect={setWimicoinsRedeemPoints} /><CheckoutCashback subtotalCents={subtotalCents} selectedCents={cashbackDiscountCents} onSelect={setCashbackRedeemCents} /><CheckoutStoreCredit capCents={storeCreditCapCents} selectedCents={storeCreditDiscountCents} onSelect={setStoreCreditRedeemCents} /></fieldset>}
          <section className="mt-5 overflow-hidden rounded-2xl border border-line bg-surface-subtle/50" aria-label="Resumo da compra">
            <div className="flex items-center gap-2.5 border-b border-line px-4 py-3.5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-brand"><ShoppingBag className="h-4 w-4" /></span><h3 className="flex-1 text-sm font-black text-ink">Resumo da compra</h3><span className="text-xs text-muted">{itemCount} {itemCount === 1 ? "item" : "itens"}</span></div>
            <dl className="grid gap-3 px-4 py-4 text-sm"><SummaryLine label="Produtos" value={money(subtotalCents)} /><SummaryLine label={fulfillmentMethod === "PICKUP" ? "Retirada" : shippingSelection ? `${shippingSelection.carrier} · ${shippingSelection.service}` : deliveryKnown ? "Entrega local" : "Frete"} value={!deliveryKnown ? shippingStatus : fee === 0 ? "Grátis" : money(fee)} />{wimicoinsDiscountCents > 0 && <SummaryLine label="WimiCoins" value={`− ${money(wimicoinsDiscountCents)}`} />}{cashbackDiscountCents > 0 && <SummaryLine label="Cashback" value={`− ${money(cashbackDiscountCents)}`} />}{storeCreditDiscountCents > 0 && <SummaryLine label="Crédito de compra" value={`− ${money(storeCreditDiscountCents)}`} />}{pixDiscount > 0 && <SummaryLine label={`Desconto no Pix (${PIX_DISCOUNT_PERCENT}%)`} value={`− ${money(pixDiscount)}`} />}</dl>
            <div className="border-t border-line bg-white px-4 py-4"><div className="flex flex-wrap items-end justify-between gap-2"><span className="text-sm font-bold text-ink">{deliveryKnown ? "Total do pedido" : "Subtotal"}</span><strong className="text-3xl font-black tracking-tight text-brand">{money(total)}</strong></div>{!deliveryKnown && <p className="mt-2 text-xs leading-5 text-muted">O total será atualizado ao escolher uma entrega disponível.</p>}</div>
          </section>
          <label className="mt-5 flex items-start gap-3 text-sm leading-6 text-muted"><input checked={privacyConsent} className="mt-1 h-5 w-5 shrink-0 accent-brand" onChange={event => setPrivacyConsent(event.target.checked)} type="checkbox" /><span>Finalizar com os dados informados, conforme a <Link className="font-bold text-brand underline" href="/privacidade" target="_blank">Política de Privacidade</Link>.</span></label>
          {error && <p className="mt-4 rounded-lg bg-brand-soft p-3 text-sm text-brand" role="alert">{error}</p>}
          {method === "card" && paymentConfig && <label className="mt-5 grid gap-2 text-sm font-semibold">Como pagar no cartão<select className={fieldClass} value={draft.onlineInstallments ?? 1} onChange={event => setDraft(current => ({ ...current, onlineInstallments: Number(event.target.value) }))}><option value={1}>À vista · uma parcela</option><option value={12}>Parcelar · escolher parcelas no formulário</option></select><span className="text-xs leading-5 text-muted">Você confere os campos seguros, as parcelas e o total antes de pagar.</span></label>}
          <button type="button" disabled={submitting || !method} onClick={() => void submitOrder().catch(() => undefined)} className="mt-5 flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-brand px-3 py-3 text-center text-sm font-black leading-5 text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60">{submitting ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <ArrowRight className="h-4 w-4 shrink-0" />}{submitting ? "Confirmando..." : !method ? "Escolha a forma de pagamento" : online ? method === "card" ? "Continuar para pagar com cartão" : "Gerar Pix e finalizar" : pickupRequiresConfirmation ? "Solicitar retirada" : "Confirmar pedido"}</button>
          <p className="mt-4 flex items-center justify-center gap-2 text-center text-xs leading-5 text-muted"><LockKeyhole className="h-3.5 w-3.5 shrink-0" />{online ? "Pagamento protegido · Checkout Wimifarma" : "Preparação confirmada pela farmácia"}</p>
        </>}
      </section>
    </div>
  </CheckoutShell>;
}

function CheckoutShell({ children }: { children: React.ReactNode }) { return <section className="min-h-[75vh] bg-[#f5f6f8] px-4 pb-20 pt-40 sm:px-6 sm:pt-40 lg:px-8 lg:pt-52"><div className="mx-auto max-w-[1600px]">{children}</div></section>; }
function PanelTitle({ number, Icon, title, description, complete = false }: { number: string; Icon: typeof UserRound; title: string; description: string; complete?: boolean }) {
  return <div className="border-b border-line pb-5">
    <div className="flex items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-sm font-black text-brand">{number}</span><h2 className="min-w-0 flex-1 text-lg font-black leading-6 text-ink">{title}</h2>{complete ? <Check className="h-4 w-4 shrink-0 text-pharma-green" aria-label="Dados preenchidos" /> : <Icon className="h-4 w-4 shrink-0 text-muted" />}</div>
    <p className="mt-3 text-xs leading-5 text-muted">{description}</p>
  </div>;
}
function Field({ label, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) { return <label className="grid min-w-0 gap-2 text-sm font-semibold text-ink"><span>{label}</span><input {...props} className={fieldClass} /></label>; }
function PaymentChoice({ selected, onSelect, label, detail, Icon, disabled = false }: { selected: boolean; onSelect: () => void; label: string; detail: string; Icon: typeof QrCode; disabled?: boolean }) {
  return <label className={`relative flex min-h-24 min-w-0 cursor-pointer flex-col items-start gap-2 rounded-xl border p-3 transition focus-within:ring-2 focus-within:ring-brand ${disabled ? "cursor-not-allowed opacity-40" : selected ? "border-brand bg-brand-soft text-brand shadow-[0_2px_8px_-5px_rgba(214,8,45,0.4)]" : "border-line text-ink hover:border-brand/40 hover:bg-surface-subtle/50"}`}>
    <input aria-label={label} type="radio" name="paymentMethod" className="sr-only" checked={selected} disabled={disabled} onChange={onSelect} />
    <Icon className="h-5 w-5 shrink-0" /><span className="min-w-0"><strong className="block text-sm font-bold leading-5">{label}</strong><span className="mt-0.5 block text-[11px] leading-4 text-muted">{detail}</span></span>
    {selected && <span className="absolute right-3 top-3 grid h-4 w-4 place-items-center rounded-full bg-brand text-white"><Check className="h-2.5 w-2.5" /></span>}
  </label>;
}
function SummaryLine({ label, value }: { label: string; value: string }) { return <div className="flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-1"><dt className="min-w-0 break-words text-muted">{label}</dt><dd className="ml-auto max-w-full break-words text-right font-semibold text-ink">{value}</dd></div>; }
function CheckoutSuccess({ order }: { order: Result }) { return <CheckoutShell><div className="mx-auto max-w-2xl rounded-2xl border border-line bg-white p-8 text-center"><Check className="mx-auto h-12 w-12 text-pharma-green" /><h1 className="mt-5 text-3xl font-black">{order.pickupRequiresConfirmation ? "Solicitação recebida" : "Pedido recebido"}</h1><p className="mt-3 text-sm text-muted">{order.pickupRequiresConfirmation ? "A farmácia confirma a disponibilidade antes de você pagar. Aguarde a confirmação antes de ir à loja." : "A farmácia confirmará a preparação e os detalhes da entrega ou retirada."}</p>{!order.pickupRequiresConfirmation && order.preparationReadyAt && <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-ink"><strong>Preparação prevista até {new Date(order.preparationReadyAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}.</strong><br />Pedidos sem pagamento ou confirmação da loja podem expirar após 24 horas.</p>}<p className="mt-5 break-all font-bold text-brand">{order.number}</p><strong className="mt-2 block text-2xl">{money(order.totalCents)}</strong><div className="mt-6 flex flex-wrap justify-center gap-4"><Link href="/minha-conta" className="font-bold text-brand">Ver meus pedidos</Link><a href={buildWhatsAppUrl(`Olá, enviei o pedido ${order.number} pelo site.`)} target="_blank" rel="noreferrer" className="font-bold text-pharma-green">Falar com a farmácia</a></div></div></CheckoutShell>; }
