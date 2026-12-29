import { ProductsCatalogPanel } from "@/components/admin/products-catalog-panel";
import { AdminShell } from "@/components/admin/admin-shell";
import { adminRoutePermissions, requireAdminPageRoute } from "@/features/auth/permissions";

import Link from "next/link";
import { InternalCatalog } from "@/components/admin/internal-catalog";
import type { InternalFilters } from "@/features/catalog-identities/internal-review";

const tabs = [["produtos", "Produtos e rascunhos"], ["internos", "Cadastros internos"], ["consultas", "Fichas de consulta"]] as const;

export default async function Page({ searchParams }: { searchParams: Promise<InternalFilters> }) {
  const { role } = await requireAdminPageRoute("/admin/catalogos");
  const params = await searchParams;
  const tab = role === "ADMIN" && (params.lista === "internos" || params.lista === "consultas") ? params.lista : "produtos";
  return (
    <AdminShell
      allowedRoles={adminRoutePermissions["/admin/catalogos"]}
      title="Produtos / Catálogo"
    >
      {role === "ADMIN" && <nav aria-label="Seções do catálogo" className="mb-5 flex flex-wrap gap-2">
        {tabs.map(([key, label]) => <Link key={key} prefetch={false}
          href={key === "produtos" ? "/admin/catalogos" : "/admin/catalogos?lista=" + key}
          aria-current={tab === key ? "page" : undefined}
          className={"rounded-lg border px-3 py-2 text-sm font-semibold " + (tab === key ? "border-red-700 bg-red-700 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-red-500")}>
          {label}
        </Link>)}
      </nav>}
      {tab === "produtos" ? <ProductsCatalogPanel canManageCashback={role === "ADMIN"} canManageShipping={role === "ADMIN"} /> :
        <InternalCatalog params={params} />}
    </AdminShell>
  );
}
