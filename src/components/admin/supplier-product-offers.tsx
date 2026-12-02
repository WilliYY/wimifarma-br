"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { decimalToMinorUnits } from "@/features/supplier-planning/form";
import { normalizeGtin } from "@/features/products/gtin";
import { formatCurrency } from "@/lib/utils";
import { observationLabels, SupplierQuoteHistory, type QuoteObservation } from "./supplier-quote-history";

type Offer = { id: string; revision: number; supplier: string; externalCode: string; eanNormalized: string; unitCostCents: number; substitutionTaxCents: number | null; retailCeilingCents: number | null; stockQuantity: number | null; available: boolean; observedAt: string; validUntil: string; allocationQuantity: number; reservedQuantity: number; committedQuantity: number };
export function supplierOfferLabel(supplier: string): string {
  return supplier === "DM" ? "DM Paraná" : supplier === "GAM" ? "GAM / eGAM" : supplier;
}
export function SupplierProductOffers({ productId, ean, isMedicine, selectedSupplier, onSaved }: { productId: string; ean: string; isMedicine: boolean; selectedSupplier?: string; onSaved?: () => Promise<void> }) {
  const [offers,setOffers] = useState<Offer[]>([]);
  const [history, setHistory] = useState<QuoteObservation[]>([]);
  const [basis, setBasis] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const [loading,setLoading] = useState(true);
  const [readError,setReadError] = useState("");
  const [supplier,setSupplier] = useState("ANB");
  const [code,setCode] = useState("");
  const [cost,setCost] = useState("");
  const [substitutionTax,setSubstitutionTax] = useState("");
  const [ceiling,setCeiling] = useState("");
  const [stock,setStock] = useState("");
  const [available,setAvailable] = useState(false);
  const [replenish,setReplenish] = useState(false);
  const [confirmIncrease, setConfirmIncrease] = useState(false);
  const [increaseReason, setIncreaseReason] = useState("");
  const [promotion, setPromotion] = useState(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [unavailableReview, setUnavailableReview] = useState<{ productId: string; offer: Offer; observedAt: string; reason: string; confirmed: boolean } | null>(null);
  const [unavailableMessage, setUnavailableMessage] = useState("");
  const [unavailableBusy, setUnavailableBusy] = useState(false);
  const operation = useRef(false);
  const currentProduct = useRef(productId);
  currentProduct.current = productId;
  useEffect(() => {
    setUnavailableReview(null);
    setUnavailableMessage("");
  }, [productId]);
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true); setReadError("");
    void fetch(`/api/admin/fornecedores/ofertas?productId=${encodeURIComponent(productId)}`, { cache: "no-store", signal: abort.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const payload = await response.json();
        if (!Array.isArray(payload.data)) throw new Error();
        if (abort.signal.aborted) return;
        setOffers(payload.data); setHistory(Array.isArray(payload.history) ? payload.history : []); setBasis(payload.basis ?? null);
      })
      .catch(() => { if (!abort.signal.aborted) setReadError("Não foi possível consultar as ofertas."); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [productId, reload]);
  function matchesProduct(offer: Offer) {
    const productGtin = normalizeGtin(ean);
    return productGtin !== null && normalizeGtin(offer.eanNormalized) === productGtin;
  }
  function changeSupplier(value: string) {
    if (operation.current || value === supplier) return;
    setSupplier(value);setCode("");setCost("");setSubstitutionTax("");setCeiling("");setStock("");setAvailable(false);setReplenish(false);
    setConfirmIncrease(false); setIncreaseReason(""); setPromotion(false);
    setMessage("Distribuidor alterado. Os dados da proposta anterior foram limpos. Informe e confira código, custo, ST, teto, saldo e disponibilidade desta distribuidora antes de salvar.");
  }
  function reviewOffer(offer: Offer) {
    if (operation.current) return;
    if (!matchesProduct(offer)) {
      setMessage("Apresentação incompatível: o EAN da oferta é inválido ou diferente do produto. Os dados não foram carregados para revisão.");
      return;
    }
    setSupplier(offer.supplier);setCode(offer.externalCode);setCost((offer.unitCostCents/100).toFixed(2));
    setCeiling(offer.retailCeilingCents == null ? "" : (offer.retailCeilingCents/100).toFixed(2));
    setStock(offer.stockQuantity == null ? "" : String(offer.stockQuantity));
    setSubstitutionTax("");setAvailable(false);setReplenish(false);
    setConfirmIncrease(false); setIncreaseReason(""); setPromotion(false);
    setMessage(`Oferta ${supplierOfferLabel(offer.supplier)} carregada para revisão. Confira código, custo, teto e saldo antes de salvar. Confira novamente a ST e a disponibilidade; salvar sem marcar disponibilidade registra a oferta como indisponível.`);
  }
  const sortedOffers = [...offers].sort((a,b)=>Number(b.supplier===selectedSupplier)-Number(a.supplier===selectedSupplier)||a.unitCostCents-b.unitCostCents||a.supplier.localeCompare(b.supplier));
  function openUnavailableReview(offer: Offer) {
    if (operation.current || loading || readError || !matchesProduct(offer) || !offer.available || offer.stockQuantity === 0) return;
    setUnavailableMessage("");
    setUnavailableReview({ productId, offer, observedAt: new Date().toISOString(), reason: "", confirmed: false });
  }
  async function confirmUnavailable() {
    if (operation.current || !unavailableReview || unavailableReview.productId !== productId) return;
    const review = unavailableReview;
    const reason = review.reason.trim();
    if (!review.confirmed || reason.length < 10 || reason.length > 300 || /\p{Cc}/u.test(reason)) {
      setUnavailableMessage("Confirme fornecedor e EAN e informe um motivo de 10 a 300 caracteres, sem caracteres de controle.");
      return;
    }
    operation.current = true;
    setUnavailableBusy(true); setUnavailableMessage("");
    try {
      const response = await fetch("/api/admin/fornecedores/ofertas", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: review.productId, offerId: review.offer.id, supplier: review.offer.supplier, eanNormalized: review.offer.eanNormalized, revision: review.offer.revision, observedAt: review.observedAt, reason }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Não foi possível registrar a indisponibilidade.");
      if (payload.status !== "UNAVAILABLE") throw new Error("Resposta inesperada ao registrar a indisponibilidade.");
      if (currentProduct.current !== review.productId) return;
      setUnavailableReview(null);
      setReload(current => current + 1);
      const savedMessage = `Indisponibilidade registrada somente na oferta ${supplierOfferLabel(review.offer.supplier)}. Outras fontes de compra continuam sendo avaliadas.`;
      setUnavailableMessage(savedMessage);
      if (onSaved) {
        try { await onSaved(); } catch { if (currentProduct.current === review.productId) setUnavailableMessage(`${savedMessage} Não foi possível atualizar o catálogo. Recarregue a página para conferir.`); }
      }
    } catch (error) {
      if (currentProduct.current !== review.productId) return;
      setUnavailableReview(null);
      setReload(current => current + 1);
      setUnavailableMessage(`${error instanceof Error ? error.message : "Falha ao registrar a indisponibilidade."} Confira novamente o portal e reabra a confirmação após a atualização das ofertas.`);
    } finally { operation.current = false; setUnavailableBusy(false); }
  }
  async function save() {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);setMessage("");
    try {
      const unitCostCents=decimalToMinorUnits(cost);
      const substitutionTaxCents=supplier==="PROFARMA"?decimalToMinorUnits(substitutionTax):null;
      const retailCeilingCents=ceiling.trim()?decimalToMinorUnits(ceiling):null;
      if(unitCostCents===null || unitCostCents<1 || (ceiling.trim()&&(retailCeilingCents===null||retailCeilingCents<1)) || !code.trim() || (stock.trim() && !/^\d+$/.test(stock.trim()))) throw new Error("Confira custo, teto de venda, código e saldo inteiro (ou deixe o saldo desconhecido).");
      if (confirmIncrease && !promotion && (increaseReason.trim().length < 10 || increaseReason.trim().length > 300 || /\p{Cc}/u.test(increaseReason))) throw new Error("Informe uma justificativa de 10 a 300 caracteres, sem caracteres de controle.");
      const now=new Date();
      const response=await fetch("/api/admin/fornecedores/ofertas",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({productId,supplier,externalCode:code,eanNormalized:ean,unitCostCents,substitutionTaxCents,retailCeilingCents,available,stockQuantity:stock.trim()?Number(stock):null,allocationQuantity:5,replenishAllocation:replenish,promotion,confirmIncrease:confirmIncrease&&!promotion,...(confirmIncrease&&!promotion?{increaseReason:increaseReason.trim()}:{}),observedAt:new Date(now.getTime()-1000).toISOString(),validUntil:new Date(now.getTime()+24*60*60_000-1000).toISOString()})});
      const payload=await response.json();if(!response.ok)throw new Error(typeof payload.error==="string"?payload.error:"Não foi possível salvar a oferta.");
      setReload(current => current + 1);
      setConfirmIncrease(false); setIncreaseReason(""); setPromotion(false);
      if (!payload.data) { setMessage(observationLabels[payload.status] ?? "Conferência registrada no histórico."); return; }
      setSubstitutionTax("");setAvailable(false);setReplenish(false);
      const savedMessage = isMedicine&&supplier==="PROFARMA"&&substitutionTaxCents===null?"Conferência salva. A oferta fica pendente até a conferência da ST.":!available?"Conferência salva como indisponível.":observationLabels[payload.status] ? `Conferência salva. ${observationLabels[payload.status]}.` : "Conferência salva.";
      setMessage(savedMessage);
      if(onSaved) {
        try { await onSaved(); } catch { setMessage(`${savedMessage} A oferta foi salva, mas não foi possível atualizar o catálogo. Recarregue a página para conferir o custo e a venda atuais.`); }
      }
    } catch(error){setMessage(error instanceof Error?error.message:"Falha ao salvar a oferta.");}finally{operation.current=false;setBusy(false);}
  }
  return <div className="min-w-0 space-y-4 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
    <div><h3 className="font-bold text-ink">Ofertas das distribuidoras</h3><p className="mt-1 text-xs font-normal leading-5 text-muted">Compare os cadastros por fornecedor e custo. Confira a oferta marcada como Usada na venda. Custos menores podem estar indisponíveis ou com conferência pendente. Conferência manual de até 24 horas; a continuidade pode usar conferência vencida elegível, sem renovar suas datas. A cota histórica de cinco unidades não representa saldo real e não é reposta automaticamente.</p></div>
    <div className="space-y-2">
      {loading && <p role={message ? undefined : "status"} className="text-sm text-muted">Consultando ofertas…</p>}
      {readError && <p role="alert" className="text-sm text-red-700">{readError}</p>}
      {!loading && !readError && offers.length===0 && <p className="text-sm text-muted">Nenhuma oferta cadastrada para este produto. Preencha os dados conferidos abaixo.</p>}
      {!loading && !readError && sortedOffers.map(offer=><div key={offer.id} className="rounded-lg border border-line bg-white p-3 text-xs font-normal leading-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong>{supplierOfferLabel(offer.supplier)} · custo final {formatCurrency(offer.unitCostCents/100)}</strong>{offer.supplier===selectedSupplier && <span className="rounded-md bg-brand/10 px-2 py-1 font-bold text-brand">Usada na venda</span>}</div>
        <p>{offer.available?"Disponibilidade informada":"Indisponível"} · {Date.parse(offer.validUntil)>Date.now()?"Conferência vigente":"Conferência vencida"}{offer.stockQuantity===0?" · saldo zero":null}</p>
        <p>EAN da oferta: {offer.eanNormalized || "não informado"}</p>
        {!matchesProduct(offer) && <p className="font-semibold text-red-700">Apresentação incompatível: EAN inválido ou diferente do produto. Revisão desta oferta bloqueada.</p>}
        {isMedicine&&offer.supplier==="PROFARMA"&&offer.substitutionTaxCents==null&&<p className="font-semibold text-amber-800">Sem cálculo de ST · fora da comparação de ofertas.</p>}
        <p>Código: {offer.externalCode} · saldo real: {offer.stockQuantity == null ? "desconhecido" : offer.stockQuantity} · teto de venda: {offer.retailCeilingCents == null ? "não informado" : formatCurrency(offer.retailCeilingCents/100)}</p>
        <p>Cota histórica: {offer.allocationQuantity} · reservado: {offer.reservedQuantity} · vendido: {offer.committedQuantity} · validade: {new Date(offer.validUntil).toLocaleString("pt-BR")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="secondary" disabled={busy || unavailableBusy || !matchesProduct(offer)} aria-label={`Revisar oferta ${supplierOfferLabel(offer.supplier)}`} onClick={()=>reviewOffer(offer)}>Revisar oferta</Button>
          <Button type="button" size="sm" variant="secondary" disabled={busy || unavailableBusy || !matchesProduct(offer) || !offer.available || offer.stockQuantity === 0} aria-label={`Registrar indisponibilidade ${supplierOfferLabel(offer.supplier)} EAN ${offer.eanNormalized}`} onClick={()=>openUnavailableReview(offer)}>Registrar indisponibilidade</Button>
        </div>
      </div>)}
    </div>
    {!loading && !readError && <SupplierQuoteHistory key={productId} history={history} ean={normalizeGtin(ean) ?? ean} basis={basis} />}
    {unavailableReview?.productId === productId && <fieldset className="space-y-3 rounded-lg border border-amber-300 bg-white p-3" disabled={busy || unavailableBusy}>
      <legend className="px-1 text-sm font-bold">Confirmar indisponibilidade no fornecedor</legend>
      <p className="text-sm">Fornecedor: <strong>{supplierOfferLabel(unavailableReview.offer.supplier)}</strong> · EAN: <strong>{unavailableReview.offer.eanNormalized}</strong> · código: {unavailableReview.offer.externalCode}</p>
      <p className="text-xs font-normal leading-5 text-muted">Use somente após confirmar no portal que esta apresentação está indisponível. Falha de consulta ou ausência de resposta não confirma ruptura. Esta ação não revisa o custo; outras fontes podem manter a compra disponível.</p>
      <label className="flex gap-2 text-sm font-normal"><input type="checkbox" checked={unavailableReview.confirmed} onChange={event=>setUnavailableReview({ ...unavailableReview, confirmed: event.target.checked })} />Conferi agora este fornecedor e EAN no portal e confirmei a indisponibilidade.</label>
      <label className="grid gap-1 text-xs">Motivo da indisponibilidade confirmada<Textarea value={unavailableReview.reason} minLength={10} maxLength={300} required onChange={event=>setUnavailableReview({ ...unavailableReview, reason: event.target.value })} /><span className="font-normal text-muted">De 10 a 300 caracteres. O motivo fica registrado na auditoria.</span></label>
      <div className="flex flex-wrap gap-2"><Button type="button" disabled={!unavailableReview.confirmed || unavailableReview.reason.trim().length < 10 || unavailableReview.reason.trim().length > 300 || busy || unavailableBusy} onClick={()=>void confirmUnavailable()}>{unavailableBusy ? "Registrando…" : "Confirmar indisponibilidade desta oferta"}</Button><Button type="button" variant="secondary" disabled={busy || unavailableBusy} onClick={()=>setUnavailableReview(null)}>Cancelar indisponibilidade</Button></div>
    </fieldset>}
    {unavailableMessage && <p role="status" className="text-xs font-normal leading-5 text-ink">{unavailableMessage}</p>}
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-xs">Distribuidor<select className="h-11 rounded-md border border-line bg-white px-3" value={supplier} disabled={busy || unavailableBusy} onChange={e=>changeSupplier(e.target.value)}><option value="ANB">ANB</option><option value="PROFARMA">Profarma</option><option value="DM">DM Paraná</option><option value="GAM">GAM / eGAM</option></select></label>
      <label className="grid gap-1 text-xs">Código no fornecedor<Input value={code} onChange={e=>setCode(e.target.value)} /></label>
      <label className="grid gap-1 text-xs">Custo final por unidade (R$)<Input inputMode="decimal" value={cost} onChange={e=>setCost(e.target.value)} /><span className="font-normal text-muted">Informe o custo final já incluindo ST. O valor de ST não será somado novamente.</span></label>
      {supplier==="PROFARMA"&&<label className="grid gap-1 text-xs">ST por unidade conferida na Profarma (R$)<Input inputMode="decimal" placeholder="Sem cálculo de ST" value={substitutionTax} onChange={e=>setSubstitutionTax(e.target.value)} /><span className="font-normal text-muted">Opcional para salvar a pendência. Informe 0 somente se o portal mostrar zero explícito; traço ou campo ausente ficam em branco.{isMedicine?" Medicamento sem cálculo de ST fica fora da comparação de ofertas.":" A ausência de ST não impede a comparação deste produto."} Confira novamente a ST a cada conferência.</span></label>}
      <label className="grid gap-1 text-xs">Teto de venda conferido na CMED (R$)<Input inputMode="decimal" value={ceiling} onChange={e=>setCeiling(e.target.value)} /><span className="font-normal text-muted">Obrigatório para receita. Confira apresentação e UF/ICMS; considere todos os destinos atendidos.</span></label>
      <label className="grid gap-1 text-xs">Saldo real, se informado<Input inputMode="numeric" placeholder="Desconhecido" value={stock} onChange={e=>setStock(e.target.value)} /></label>
    </div>
    <label className="flex gap-2 text-sm font-normal"><input type="checkbox" checked={available} onChange={e=>setAvailable(e.target.checked)} />Conferi agora: o fornecedor permite comprar esta apresentação.</label>
    <p className="text-xs font-normal leading-5 text-muted">Revise os dados antes de salvar. Salvar sem marcar a disponibilidade registra a oferta como indisponível. A ST exige nova conferência.</p>
    <label className="flex gap-2 text-sm font-normal"><input type="checkbox" checked={replenish} onChange={e=>setReplenish(e.target.checked)} />Renovar a cota histórica de cinco unidades após esta conferência. Reservas pendentes continuam descontadas.</label>
    <label className="flex gap-2 text-sm font-normal"><input type="checkbox" checked={promotion} onChange={e=>{setPromotion(e.target.checked);setConfirmIncrease(false);setIncreaseReason("");}} />Registrar como promoção temporária do fornecedor.</label>
    <label className="flex gap-2 text-sm font-normal"><input type="checkbox" checked={confirmIncrease && !promotion} disabled={promotion} onChange={e=>setConfirmIncrease(e.target.checked)} />Conferi o EAN e a unidade no fornecedor. Confirmo um possível aumento fora do padrão.</label>
    {confirmIncrease && <label className="grid gap-1 text-xs">Justificativa do aumento fora do padrão<Input value={increaseReason} disabled={promotion} minLength={10} maxLength={300} required={!promotion} onChange={e=>setIncreaseReason(e.target.value)} /><span className="font-normal text-muted">Descreva o motivo conferido, de 10 a 300 caracteres. A justificativa fica no histórico somente quando a alta é aplicada.</span></label>}
    <Button type="button" onClick={()=>void save()} disabled={busy || unavailableBusy}>{busy?"Salvando…":"Salvar conferência da oferta"}</Button>
    {message && <p role="status" className="text-xs font-normal leading-5 text-ink">{message}</p>}
  </div>;
}
