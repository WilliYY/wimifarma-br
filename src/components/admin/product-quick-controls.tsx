"use client";

import { lazy, Suspense, useEffect, useState, type FormEvent } from "react";
import { Loader2, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { catalogKindLabels, classificationLabels, emptyClassification, medicineClassLabels, readClassification, type CatalogClassification } from "@/features/products/catalog-operations";
import { decimalToMinorUnits } from "@/features/supplier-planning/form";
import { priceWithMarkup } from "@/features/supplier-planning/planning";
import { CHEAP_ITEM_MAX_BASIS_CENTS, CHEAP_ITEM_MIN_MARKUP_CENTS, isCheapItemFloorEligibleClassification } from "@/features/supplier-catalog/quote-policy";
import { productDisplayName } from "@/features/products/display-name";
import { formatCurrency } from "@/lib/utils";

export type CatalogQuickProduct = {
  id: string; name: string; updatedAt: string; inventorySource?: "PHARMACY" | "DISTRIBUTOR";
  ean?: string | null;
  catalogClassification?: unknown; supplierMarkupBps?: number; price: string; promotionalPrice: string | null;
  requiresPrescription: boolean;
  supplierPricing?: { supplier: string; unitCostCents?: number; pricingBaseCents?: number; approvedCheapItemFloorCents?: number; observedAt?: string; quantityVerified?: boolean; unitPriceCents: number; purchaseLimit: number; demandAllowed?: boolean; validUntil: string } | null;
};
const selectStyle = "h-11 min-w-0 rounded-lg border border-line bg-white px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand/30";
const SupplierProductOffers = lazy(() => import("@/components/admin/supplier-product-offers").then(module => ({ default: module.SupplierProductOffers })));

export function ProductQuickControls({ product, canEdit, onSaved }: { product: CatalogQuickProduct; canEdit: boolean; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [offersOpen, setOffersOpen] = useState(false);
  const [floorOpen, setFloorOpen] = useState(false);
  const [competitorEan, setCompetitorEan] = useState("");
  const [competitorPrice, setCompetitorPrice] = useState("");
  const [competitorUrl, setCompetitorUrl] = useState("");
  const [competitorObservedAt, setCompetitorObservedAt] = useState("");
  const [sameUnitConfirmed, setSameUnitConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [classification, setClassification] = useState(() => readClassification(product.catalogClassification));
  const [markup, setMarkup] = useState(String((product.supplierMarkupBps ?? 6000) / 100));
  const [price, setPrice] = useState(product.price);
  const [promo, setPromo] = useState(product.promotionalPrice ?? "");
  const [adjustment, setAdjustment] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  const distributor = product.inventorySource === "DISTRIBUTOR";
  const pricing = product.supplierPricing;
  const pricingStatus = pricing && Date.parse(pricing.validUntil) <= now ? "Conferência vencida · em continuidade" : "Conferência vigente";
  const currentPrice = distributor ? pricing?.unitPriceCents === undefined ? null : pricing.unitPriceCents / 100 : Number(product.promotionalPrice ?? product.price);
  const changedClassification = JSON.stringify(classification) !== JSON.stringify(readClassification(product.catalogClassification));
  const changed = changedClassification || (distributor ? markup !== String((product.supplierMarkupBps ?? 6000) / 100) : price !== product.price || promo !== (product.promotionalPrice ?? ""));
  let preview: number | null = null;
  const pricingBase = pricing?.pricingBaseCents ?? pricing?.unitCostCents;
  const preservedBase = pricingBase !== undefined && pricing?.unitCostCents !== undefined && pricingBase !== pricing.unitCostCents
    ? formatCurrency(pricingBase / 100) : null;
  try {
    const bps = decimalToMinorUnits(markup);
    if (distributor && pricingBase !== undefined && bps !== null) preview = Math.max(priceWithMarkup(pricingBase, bps),
      isCheapItemFloorEligibleClassification(classification) && !product.requiresPrescription ? pricing?.approvedCheapItemFloorCents ?? 0 : 0) / 100;
  } catch { /* Validation is explained when saving. */ }
  const floorTarget = pricingBase === undefined ? null : pricingBase + CHEAP_ITEM_MIN_MARKUP_CENTS;
  let percentPrice: number | null = null;
  try { if (pricingBase !== undefined) percentPrice = priceWithMarkup(pricingBase, product.supplierMarkupBps ?? 6000); } catch { /* No review without a valid basis. */ }
  const floorEligible = canEdit && distributor && Boolean(product.ean) && !product.requiresPrescription &&
    isCheapItemFloorEligibleClassification(product.catalogClassification) &&
    pricingBase !== undefined && Number.isSafeInteger(pricingBase) && pricingBase > 0 && pricingBase <= CHEAP_ITEM_MAX_BASIS_CENTS &&
    pricing?.unitCostCents !== undefined && Number.isSafeInteger(pricing.unitCostCents) && pricing.unitCostCents > 0 &&
    pricing.quantityVerified === true && typeof pricing.observedAt === "string" && Number.isFinite(Date.parse(pricing.observedAt)) &&
    Date.parse(pricing.observedAt) <= now && Date.parse(pricing.validUntil) > now &&
    percentPrice !== null && floorTarget !== null && percentPrice < floorTarget;

  function openFloorReview() {
    setCompetitorEan(""); setCompetitorPrice(""); setCompetitorUrl("");
    setCompetitorObservedAt(""); setSameUnitConfirmed(false); setFloorOpen(true);
  }
  async function saveFloorReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !floorEligible || !pricing?.observedAt || pricing.unitCostCents === undefined) return;
    try {
      const cents = decimalToMinorUnits(competitorPrice);
      if (!sameUnitConfirmed || !competitorObservedAt || !competitorEan.trim() || !cents) throw new Error("Confira o EAN, a unidade avulsa e o preço atual do concorrente.");
      const source = new URL(competitorUrl.trim());
      if (source.protocol !== "https:" || source.username || source.password) throw new Error("Informe uma fonte HTTPS sem credenciais na URL.");
      if (Date.parse(pricing.validUntil) <= Date.now()) throw new Error("A oferta venceu. Recarregue o catálogo antes de conferir o piso.");
      setBusy(true);
      const response = await fetch(`/api/admin/produtos/${product.id}/operacao`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedUpdatedAt: product.updatedAt, cheapItemFloorReview: {
          ean: competitorEan.trim(), supplier: pricing.supplier, supplierUnitCostCents: pricing.unitCostCents,
          supplierObservedAt: pricing.observedAt, competitorUnitPriceCents: cents,
          competitorUrl: competitorUrl.trim(), competitorObservedAt,
        } }),
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) {
        if (response.status === 409) { setFloorOpen(false); await onSaved(); }
        throw new Error(payload.error ?? "Não foi possível salvar a conferência de piso.");
      }
      setFloorOpen(false); await onSaved(); toast.success("Conferência de piso salva.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível salvar a conferência."); }
    finally { setBusy(false); }
  }

  function changeKind(kind: CatalogClassification["kind"]) {
    setClassification(item => kind === "MEDICINE" ? { ...item, kind } : { ...emptyClassification, kind });
  }
  function adjustPhysicalPrice(value: string) {
    setAdjustment(value);
    if (!/^-?\d+(?:[.,]\d{1,2})?$/.test(value)) return;
    const percent = Number(value.replace(",", "."));
    if (percent <= -100 || percent > 100) return;
    const cents = Math.round(Number(product.price) * 100);
    const bps = Math.round(percent * 100);
    setPrice((Number((BigInt(cents) * BigInt(10000 + bps) + BigInt(5000)) / BigInt(10000)) / 100).toFixed(2));
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !changed) return;
    try {
      setBusy(true);
      const body: Record<string, unknown> = { expectedUpdatedAt: product.updatedAt };
      if (changedClassification) body.catalogClassification = classification;
      if (distributor && markup !== String((product.supplierMarkupBps ?? 6000) / 100)) {
        const bps = decimalToMinorUnits(markup);
        if (bps === null || bps > 10000) throw new Error("Informe um acréscimo de 0 a 100%, com até duas casas decimais.");
        body.supplierMarkupBps = bps;
      }
      if (!distributor) {
        const cents = decimalToMinorUnits(price);
        const promoCents = promo.trim() ? decimalToMinorUnits(promo) : null;
        if (!cents || (promo.trim() && !promoCents)) throw new Error("Informe preços maiores que zero.");
        if (price !== product.price) body.price = cents / 100;
        if (promo !== (product.promotionalPrice ?? "")) body.promotionalPrice = promoCents === null ? null : promoCents / 100;
      }
      const response = await fetch(`/api/admin/produtos/${product.id}/operacao`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const payload = await response.json() as { error?: string };
      if (!response.ok) {
        if (response.status === 409) { setOpen(false); await onSaved(); }
        throw new Error(payload.error ?? "Não foi possível salvar o ajuste.");
      }
      setOpen(false);
      await onSaved();
      toast.success("Preço e classificação atualizados.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível salvar."); }
    finally { setBusy(false); }
  }
  function openEditor() {
    setClassification(readClassification(product.catalogClassification));
    setMarkup(String((product.supplierMarkupBps ?? 6000) / 100));
    setPrice(product.price); setPromo(product.promotionalPrice ?? ""); setAdjustment(""); setOpen(true);
  }
  return <>
    <div className={distributor && canEdit ? "grid w-full max-w-2xl gap-3 sm:grid-cols-2" : "w-full lg:w-64 lg:shrink-0"}>
      {distributor && canEdit && <div role="group" aria-label="Custo utilizado" className="min-w-0 rounded-xl border border-line bg-surface-subtle p-3">
        <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Custo da oferta</p>
        <p className="mt-1 text-xl font-black tabular-nums text-ink">{pricing?.unitCostCents === undefined ? "Indisponível" : formatCurrency(pricing.unitCostCents / 100)}</p>
        <p className="mt-1 text-xs leading-5 text-muted">Melhor oferta elegível para este EAN.</p>
        <p className="mt-1 text-xs font-semibold text-ink">{pricing ? `${pricing.supplier} · ${pricingStatus}` : "Sem oferta elegível para venda"}</p>
        {preservedBase && <p className="mt-1 text-xs text-muted">Base usada no preço: <strong>{preservedBase}</strong></p>}
        {pricing?.approvedCheapItemFloorCents !== undefined && <p className="mt-1 text-xs text-muted">Piso conferido: <strong>{formatCurrency(pricing.approvedCheapItemFloorCents / 100)}</strong></p>}
        {floorEligible && <Button className="mt-3 min-h-10 w-full" onClick={openFloorReview} size="sm" type="button" variant="secondary">Conferir piso de venda</Button>}
        <Button className="mt-3 min-h-10 w-full" disabled={!product.ean} onClick={() => setOffersOpen(true)} size="sm" type="button" variant="secondary">Comparar / editar custos</Button>
        {!product.ean && <p className="mt-1 text-xs leading-5 text-muted">Cadastre o EAN para comparar e editar os custos das distribuidoras.</p>}
      </div>}
      <div role="group" aria-label="Preço de venda" className="min-w-0 rounded-xl border border-line bg-surface-subtle p-3">
      <div className="flex items-start justify-between gap-3">
        <div><p className="text-[11px] font-bold uppercase tracking-wide text-muted">Preço de venda</p><p className="mt-1 text-xl font-black tabular-nums text-ink">{currentPrice === null ? "Indisponível" : formatCurrency(currentPrice)}</p></div>
        {distributor && canEdit && <span className="rounded-lg border border-brand/15 bg-white px-2 py-1 text-sm font-black tabular-nums text-brand">+{(product.supplierMarkupBps ?? 6000) / 100}%</span>}
      </div>
      {distributor && <p className="mt-1 text-xs leading-5 text-muted">{pricing ? `${pricing.supplier} · ${pricing.demandAllowed ? "quantidade a conferir com o distribuidor" : `${pricing.purchaseLimit} disponíveis`}` : "Sem oferta elegível para venda"}</p>}
      {canEdit && <Button className="mt-3 min-h-10 w-full" onClick={openEditor} size="sm" type="button" variant="secondary"><SlidersHorizontal className="h-4 w-4" />Editar venda e classificação</Button>}
      </div>
    </div>
    {canEdit && <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>Ajuste rápido</DialogTitle><DialogDescription>{productDisplayName(product.name)}</DialogDescription></DialogHeader>
        <form className="grid gap-5" onSubmit={save}>
          <fieldset className="grid gap-5" disabled={busy}>
            <div className="grid gap-3 rounded-xl border border-line bg-surface-subtle p-4">
              <p className="text-xs font-black uppercase tracking-wide text-muted">Preço</p>
              {distributor ? <>
                <div className="flex flex-wrap justify-between gap-3 text-sm"><span>Custo da oferta: <strong>{pricing?.unitCostCents !== undefined ? formatCurrency(pricing.unitCostCents / 100) : "não disponível"}</strong></span><span>Venda após ajuste: <strong>{preview === null ? "aguarda oferta" : formatCurrency(preview)}</strong></span></div>
                {preservedBase && <p className="text-xs text-muted">Base usada no preço: <strong>{preservedBase}</strong></p>}
                {pricing?.approvedCheapItemFloorCents !== undefined && <p className="text-xs text-muted">Piso conferido: <strong>{formatCurrency(pricing.approvedCheapItemFloorCents / 100)}</strong>. Aplicável enquanto a classificação permanecer elegível.</p>}
                {pricing && <p className="text-xs font-semibold text-amber-800">{pricing.supplier} · {pricingStatus}. Confira custo e disponibilidade antes de salvar.</p>}
                <label className="grid gap-2 text-sm font-bold">Acréscimo sobre o custo (%)<Input inputMode="decimal" value={markup} onChange={event => setMarkup(event.target.value)} required /></label>
                <p className="text-xs leading-5 text-muted">O preço acompanha o custo elegível do mesmo EAN, conforme a resolução comercial do servidor. Acréscimo não é margem líquida. Pedidos em aberto impedem alterar o percentual.</p>
              </> : <><div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">Preço normal (R$)<Input inputMode="decimal" value={price} onChange={event => { setPrice(event.target.value); setAdjustment(""); }} required /></label><label className="grid gap-2 text-sm font-bold">Promocional (R$)<Input inputMode="decimal" value={promo} onChange={event => setPromo(event.target.value)} placeholder="Sem promoção" /></label></div><label className="grid gap-2 text-sm font-bold">Reajuste do preço normal (%)<Input type="number" min="-99.99" max="100" step="0.01" value={adjustment} onChange={event => adjustPhysicalPrice(event.target.value)} placeholder="Ex.: 5 ou -5" /><span className="text-xs font-normal text-muted">Calculado sobre o preço normal atual. A promoção permanece separada.</span></label></>}
            </div>
            <div className="grid gap-3">
              <label className="grid gap-2 text-sm font-bold">Tipo de produto<select className={selectStyle} value={classification.kind} onChange={event => changeKind(event.target.value as CatalogClassification["kind"])}>{Object.entries(catalogKindLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
              {classification.kind === "MEDICINE" && <>
                <label className="grid gap-2 text-sm font-bold">Classificação do medicamento<select className={selectStyle} value={classification.medicineClass} onChange={event => setClassification(item => ({ ...item, medicineClass: event.target.value as CatalogClassification["medicineClass"] }))}>{Object.entries(medicineClassLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
                <label className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 text-sm"><input type="checkbox" checked={classification.ethical} onChange={event => setClassification(item => ({ ...item, ethical: event.target.checked }))} />Ético (segmentação comercial)</label>
                <label className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 text-sm"><input type="checkbox" checked={classification.otc} disabled={product.requiresPrescription} onChange={event => setClassification(item => ({ ...item, otc: event.target.checked }))} />MIP / OTC — isento de prescrição</label>
                <p className="text-xs leading-5 text-muted">Confira a apresentação na fonte oficial. “Ético” não significa automaticamente “referência”. A classificação não altera as regras de receita.</p>
              </>}
              <p className="text-xs font-semibold text-muted">{classificationLabels(classification).join(" · ")}</p>
            </div>
          </fieldset>
          <div className="flex justify-end gap-2 border-t border-line pt-4"><Button disabled={busy} onClick={() => setOpen(false)} type="button" variant="secondary">Cancelar</Button><Button disabled={busy || !changed} type="submit">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Salvar ajuste</Button></div>
        </form>
      </DialogContent>
    </Dialog>}
    {canEdit && floorOpen && <Dialog open={floorOpen} onOpenChange={value => { if (!busy) setFloorOpen(value); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>Conferir piso de venda</DialogTitle><DialogDescription>{productDisplayName(product.name)} · EAN {product.ean}</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={saveFloorReview}>
          <fieldset className="grid gap-4" disabled={busy || !floorEligible}>
            <p className="text-sm leading-6">Simulação: base {pricingBase === undefined ? "indisponível" : formatCurrency(pricingBase / 100)} + {formatCurrency(CHEAP_ITEM_MIN_MARKUP_CENTS / 100)} = {floorTarget === null ? "indisponível" : formatCurrency(floorTarget / 100)}. O servidor valida a evidência e o preço normal concorrente antes de aplicar. Estudo de margem: despesas, tributos e frete continuam separados.</p>
            <label className="grid gap-2 text-sm font-bold">EAN lido no concorrente<Input value={competitorEan} onChange={event => { setCompetitorEan(event.target.value); setCompetitorObservedAt(""); setSameUnitConfirmed(false); }} inputMode="numeric" required /></label>
            <label className="grid gap-2 text-sm font-bold">Preço unitário normal do concorrente (R$)<Input value={competitorPrice} onChange={event => { setCompetitorPrice(event.target.value); setCompetitorObservedAt(""); }} inputMode="decimal" required /></label>
            <label className="grid gap-2 text-sm font-bold">Fonte concorrente (HTTPS)<Input value={competitorUrl} onChange={event => { setCompetitorUrl(event.target.value); setCompetitorObservedAt(""); }} type="url" required /></label>
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={sameUnitConfirmed} onChange={event => { setSameUnitConfirmed(event.target.checked); setCompetitorObservedAt(""); }} />Confirmei o mesmo EAN e a unidade avulsa à venda</label>
            <p className="text-xs leading-5 text-muted">Consulte a página do concorrente agora. O botão registra o instante exato desta confirmação em ISO UTC, sem abrir ou consultar a URL automaticamente. Informe o preço normal da mesma unidade, sem cupom, assinatura ou multipack.</p>
            <Button type="button" variant="secondary" disabled={!sameUnitConfirmed || !competitorEan.trim() || !competitorPrice.trim() || !competitorUrl.trim()} onClick={() => setCompetitorObservedAt(new Date().toISOString())}>Conferi o preço agora</Button>
            {competitorObservedAt && <p className="break-all text-xs text-muted">Preço consultado em (ISO UTC): {competitorObservedAt}</p>}
          </fieldset>
          {!floorEligible && <p role="status" className="text-sm text-amber-800">A oferta não está mais apta à conferência. Recarregue o catálogo.</p>}
          <div className="flex justify-end gap-2 border-t border-line pt-4"><Button disabled={busy} onClick={() => setFloorOpen(false)} type="button" variant="secondary">Cancelar</Button><Button disabled={busy || !floorEligible || !sameUnitConfirmed || !competitorObservedAt} type="submit">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Salvar conferência de piso</Button></div>
        </form>
      </DialogContent>
    </Dialog>}
    {distributor && canEdit && offersOpen && product.ean && <Dialog open={offersOpen} onOpenChange={setOffersOpen}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Comparar / editar custos</DialogTitle><DialogDescription>{productDisplayName(product.name)} · EAN {product.ean}</DialogDescription></DialogHeader>
        <Suspense fallback={<p role="status" className="text-sm text-muted">Carregando ofertas…</p>}>
          <SupplierProductOffers productId={product.id} ean={product.ean} isMedicine={["MEDICINE", "UNCLASSIFIED"].includes(readClassification(product.catalogClassification).kind) || product.requiresPrescription} selectedSupplier={pricing?.supplier} onSaved={onSaved} />
        </Suspense>
      </DialogContent>
    </Dialog>}
  </>;
}
