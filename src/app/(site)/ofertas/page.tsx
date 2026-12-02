import { CatalogPage } from "@/components/site/catalog-page";
import { catalogPageNumber } from "@/features/products/storefront";
import { createPublicPageMetadata } from "@/lib/metadata";
import { catalogFilters, catalogFiltersPath, type CatalogParams } from "@/features/products/catalog-navigation";
export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<CatalogParams> };
const description = "Promoções reais e seleção da semana, com até 200 produtos disponíveis. A seleção muda às segundas-feiras, pelo horário de Brasília. Itens da seleção sem promoção mantêm seu preço atual, sem desconto anunciado.";
export async function generateMetadata({ searchParams }: Props) {
  const page = catalogPageNumber((await searchParams).pagina);
  return createPublicPageMetadata({ title: `Ofertas em Ivaté-PR${page > 1 ? ` - Página ${page}` : ""}`, description, path: `/ofertas${page > 1 ? `?pagina=${page}` : ""}` });
}
export default async function Page({ searchParams }: Props) {
  const filters = catalogFilters(await searchParams);
  return <CatalogPage title="Ofertas" description={description} path={catalogFiltersPath("/ofertas", filters)} {...filters} offers />;
}
