type LocationSummary = { total: number; cities: { city: string; state: string; count: number }[] };

export function VisitorLocationCard({ summary }: { summary: LocationSummary | null }) {
  return (
    <section aria-labelledby="visitor-location-summary-title" className="rounded-xl border border-line bg-white p-4">
      <h2 className="text-sm font-black text-ink" id="visitor-location-summary-title">Cidades dos visitantes</h2>
      <p className="mt-1 text-xs leading-5 text-muted">Últimos 30 dias · somente com autorização para contagem. Até 10 cidades.</p>
      {summary === null ? (
        <p className="mt-3 text-sm text-muted" role="status">Não foi possível consultar as cidades. Atualize a página para tentar novamente.</p>
      ) : (
        <>
          <p className="mt-3 text-sm font-bold text-ink">{summary.total.toLocaleString("pt-BR")} navegadores com cidade autorizada</p>
          {summary.cities.length === 0 ? <p className="mt-2 text-xs text-muted">Nenhuma cidade autorizada registrada neste período.</p> : (
            <ul className="mt-3 space-y-2 text-sm text-ink">
              {summary.cities.map(item => <li className="flex items-baseline justify-between gap-3" key={`${item.state}:${item.city}`}><span className="min-w-0 break-words">{item.city}/{item.state}</span><span className="shrink-0 font-bold">{item.count.toLocaleString("pt-BR")}</span></li>)}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
