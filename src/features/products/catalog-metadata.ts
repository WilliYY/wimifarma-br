import { createPublicPageMetadata } from "@/lib/metadata";
import { catalogFilters, type CatalogParams } from "./catalog-navigation";

/** Both medicine entry points consolidate refinements while keeping distinct page canonicals. */
export function medicineCatalogMetadata(params: CatalogParams) {
  const filters = catalogFilters({ ...params, grupo: "medicines" });
  const path = `/categorias/medicamentos${filters.page > 1 ? `?pagina=${filters.page}` : ""}` as const;
  return createPublicPageMetadata({
    title: `Medicamentos em Ivaté-PR${filters.page > 1 ? ` - Página ${filters.page}` : ""}`,
    description: "Explore medicamentos na Wimifarma. Confira marcas, apresentações, preços e disponibilidade para entrega local ou retirada em Ivaté-PR.",
    path,
  });
}
