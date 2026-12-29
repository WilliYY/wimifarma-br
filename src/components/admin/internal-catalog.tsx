import Link from "next/link";
import { internalList } from "@/features/catalog-identities/internal-list";
import { origins, pageSize, type InternalFilters } from "@/features/catalog-identities/internal-review";

export async function InternalCatalog({ params }: { params: InternalFilters }) {
  const { state, term, origin, page, total, items } = await internalList(params);
  const review = state === "PRIVATE";
  const lista = review ? "internos" : "consultas";
  const url = (pagina: number) => "/admin/catalogos?" + new URLSearchParams({ lista, q: term, origem: origin, pagina: String(pagina) });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
  return (
    <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">{review ? "Cadastros internos" : "Fichas de consulta"}</h2>
        <p className="mt-1 text-sm text-slate-600">{review ? "Fichas privadas que ainda precisam de cadastro comercial." : "Fichas para consulta, sem venda pelo carrinho."} A origem indica a fonte do cadastro. Confirme custo e estoque antes de vender.</p>
      </div>
      <form key={url(page)} method="get" action="/admin/catalogos" className="grid items-end gap-3 sm:grid-cols-[1fr_10rem_auto]">
        <input type="hidden" name="lista" value={lista} />
        <label className="space-y-1 text-sm font-medium">Nome ou EAN<input name="q" defaultValue={term} maxLength={90} className={field} type="search" /></label>
        <label className="space-y-1 text-sm font-medium">Origem<select name="origem" defaultValue={origin} className={field}>
          <option value="">Todas</option>{origins.map(label => <option key={label}>{label}</option>)}
        </select></label>
        <button className="rounded-lg bg-red-700 px-5 py-2 text-sm font-semibold text-white hover:bg-red-800">Pesquisar</button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{total.toLocaleString("pt-BR")} {total === 1 ? "ficha" : "fichas"}</strong>
        {(term || origin) && <Link prefetch={false} href={"/admin/catalogos?lista=" + lista} className="text-sm text-red-700 underline">Limpar filtros</Link>}
      </div>
      <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Peso e dimensões são estimativas de um pacote protegido. Confira a embalagem e o serviço de transporte antes de habilitar frete.</p>
      {!items.length && <p>Nenhuma ficha encontrada com estes filtros.</p>}
      <ul className="divide-y divide-slate-200">
        {items.map(item => <li key={item.ean} className="grid gap-2 py-4 md:grid-cols-[1fr_13rem] md:gap-5">
          <div className="min-w-0">
            <p className="break-words font-semibold text-slate-900">{item.name}</p>
            <p className="mt-1 text-sm text-slate-600">EAN {item.ean} · {item.origin}{item.category && " · " + item.category}</p>
          </div>
          <div className="text-sm text-slate-700">
            {item.estimate ? <><p className="font-medium">{item.estimate.grams} g · {item.estimate.dimensions} cm</p>
              <p className="text-xs">{item.estimate.source}</p></> : <span>Embalagem a conferir</span>}
          </div>
        </li>)}
      </ul>
      {pages > 1 && <nav aria-label="Páginas do catálogo" className="flex flex-wrap items-center justify-between gap-2 text-sm">
        {page > 1 && <Link prefetch={false} href={url(page - 1)} className="rounded-lg border p-3 font-medium">Anterior</Link>}
        <span>Página {page} de {pages}</span>
        {page < pages && <Link prefetch={false} href={url(page + 1)} className="rounded-lg border p-3 font-medium">Próxima</Link>}
      </nav>}
    </section>
  );
}
