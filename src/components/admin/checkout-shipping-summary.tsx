"use client";

import { useEffect, useId, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Totals = { withOptions: number; noOptions: number; error: number };
type SummaryState = { status: "loading" | "error" } | { status: "ready"; totals: Totals };
const labels = [["withOptions", "Com opções"], ["noOptions", "Sem opções"], ["error", "Com erro"]] as const;
const countFormat = new Intl.NumberFormat("pt-BR");

export function CheckoutShippingSummary() {
  const titleId = useId();
  const [state, setState] = useState<SummaryState>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/admin/fretes/cotacoes/resumo?days=7", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Summary unavailable");
        const payload = await response.json();
        const totals = payload?.data?.totals;
        if (!totals || !labels.every(([key]) => Number.isSafeInteger(totals[key]) && totals[key] >= 0)) throw new Error("Invalid summary");
        if (!controller.signal.aborted) setState({ status: "ready", totals });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  return <section aria-labelledby={titleId}>
    <Card>
      <CardHeader>
        <CardTitle id={titleId}>Consultas medidas no checkout</CardTitle>
        <CardDescription>Últimos sete dias · horário de Brasília</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3" aria-live="polite" aria-busy={state.status === "loading"}>
        {state.status === "loading" && <p className="text-sm text-muted">Carregando consultas medidas…</p>}
        {state.status === "error" && <p className="text-sm text-muted">Resumo de consultas indisponível no momento.</p>}
        {state.status === "ready" && <>
          <dl className="grid min-w-0 gap-3 sm:grid-cols-3">
            {labels.map(([key, label]) => <div className="min-w-0 rounded-lg bg-surface-subtle p-4" key={key}>
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="mt-1 break-words text-2xl font-bold tabular-nums text-ink">{countFormat.format(state.totals[key])}</dd>
            </div>)}
          </dl>
          {labels.every(([key]) => state.totals[key] === 0) && <p className="text-sm text-muted">Nenhuma consulta medida neste período.</p>}
        </>}
        <p className="text-xs leading-5 text-muted">Contagem das consultas registradas; reconsultas contam novamente.</p>
      </CardContent>
    </Card>
  </section>;
}
