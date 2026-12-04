import { cache } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { getPrisma } from "@/lib/prisma";
import { getPublicCatalogIdentities } from "@/features/catalog-identities/public-query";
import { consultationSearchRecord, isConsultationIdentity, mergeConsultationCatalog, searchConsultationCatalog } from "./consultation-catalog";
import { categorySlug } from "@/lib/seo";
import { supplierOfferInclude, toPickupSaleProduct } from "@/features/supplier-catalog/commerce";
import { isExplicitInfantCare, type CatalogGroup } from "./home-shortcuts";
import { catalogGroupNames, catalogSections, matchesCatalogSection, sortCatalogProducts, type CatalogSort } from "./catalog-navigation";
import { buildProductSearchText, rankProductsForQuery } from "./public-search";
import { buildPublicBrands, matchingBrandNames, matchesPublicBrand, type PublicBrand } from "./brands";
import { hasCurrentOfferAvailability, selectWeeklyOffers, weeklyOfferDiscount, weeklySupplierConfidence, WEEKLY_STOCK_OBSERVATION_STATUSES, WEEKLY_SUPPLIER_STOCK_MAX_AGE, WEEKLY_SUPPLIER_STOCK_MIN } from "@/features/offers/weekly-selection";
import { catalogCandidateSelect, projectCatalogCandidate } from "./catalog-projection";
import { SHIPPING_INTEGRATION_ID } from "@/features/shipping/integration";
import { shippingSettingsSchema } from "@/features/shipping/schema";
import { getCorreiosCheckoutConfig } from "@/features/shipping/correios-checkout";
import type { PublicCatalogIdentity } from "@/features/catalog-identities/types";

export const PAGE_SIZE = 24;
const getPublicBrandRecords = cache(async () => getPrisma().product.findMany({ where: { status: "ACTIVE", brand: { not: null } }, select: { brand: true, name: true, category: true, requiresPrescription: true, isPopularPharmacy: true, catalogClassification: true }, orderBy: { brand: "asc" } }));
export const getPublicBrands = cache(async (): Promise<PublicBrand[]> => buildPublicBrands(await getPublicBrandRecords()));
const storefrontSelect = { ...supplierOfferInclude, cmedReference: true, sku: true, searchText: true, ean: true, inventorySource: true, id: true, name: true, slug: true, brand: true, category: true, imageUrl: true, imageUrls: true, price: true, promotionalPrice: true, stock: true, activeIngredients: true, searchTerms: true, requiresPrescription: true, prescriptionType: true, isPopularPharmacy: true, cashbackEnabled: true, cashbackRateBps: true } satisfies Prisma.ProductSelect;
function availableCatalogSections(rows: Parameters<typeof matchesCatalogSection>[0][], categories: readonly { name: string; names?: string[] }[]) {
  return catalogSections.filter(section => {
    const names = catalogGroupNames(categories, section.group);
    return rows.some(row => (names.includes(row.category ?? "") || (section.group === "medicines" && (row.catalogClassification as { kind?: string } | null)?.kind === "MEDICINE")
      || (section.group === "baby" && isExplicitInfantCare(row))) && matchesCatalogSection(row, section));
  }).map(section => section.id);
}
export const getPublicCatalogSections = cache(async () => {
  const rows = await getPrisma().product.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true, brand: true, category: true, activeIngredients: true, searchTerms: true, catalogClassification: true, requiresPrescription: true, prescriptionType: true, isPopularPharmacy: true } });
  return availableCatalogSections([...rows, ...(await getPublicCatalogIdentities()).map(consultationSearchRecord)], await getPublicCategories());
});
function productCategories(products: readonly { category: string | null }[]) {
  const categories = new Map<string, { name: string; slug: string; names: string[] }>();
  for (const item of products) {
    const name = item.category?.trim(); if (!name) continue;
    const slug = categorySlug(name); if (!slug) continue;
    const existing = categories.get(slug);
    if (existing) { if (!existing.names.includes(item.category!)) existing.names.push(item.category!); }
    else categories.set(slug, { name: slug === "medicamentos" ? "Medicamentos" : name, slug, names: [item.category!] });
  }
  return [...categories.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
export const getPublicCategories = cache(async () => {
  const products = await getPrisma().product.findMany({ where: { status: "ACTIVE", category: { not: null } }, distinct: ["category"], select: { category: true }, orderBy: { category: "asc" } });
  return productCategories([...products, ...(await getPublicCatalogIdentities()).map(item => ({ category: item.categoryName }))]);
});
export function catalogPageNumber(value: string | string[] | undefined) {
  const numeric = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : 1;
  return Number.isInteger(numeric) && numeric >= 1 && numeric <= 10000 ? numeric : 1;
}
export function catalogPageHref(path: string, page: number) {
  const url = new URL(path, "https://catalog.invalid");
  if (page > 1) url.searchParams.set("pagina", String(page)); else url.searchParams.delete("pagina");
  return `${url.pathname}${url.search}`;
}

export type StorefrontOptions = { page?: number; categories?: string[]; offers?: boolean; group?: CatalogGroup; sort?: CatalogSort; brand?: string; section?: string; query?: string };
type StorefrontReader = Pick<Prisma.TransactionClient, "product" | "shippingIntegration">;

async function storefrontLookups({ group, brand }: StorefrontOptions) {
  const groupedNames = group ? catalogGroupNames(await getPublicCategories(), group) : undefined;
  const brandNames = brand !== undefined ? matchingBrandNames(await getPublicBrandRecords(), brand) : undefined;
  return { groupedNames, brandNames };
}

type StorefrontSnapshot = Awaited<ReturnType<typeof storefrontLookups>> & { reader: StorefrontReader };

async function getCommercialStorefrontProducts(options: StorefrontOptions, snapshot?: StorefrontSnapshot) {
  const { categories, offers = false, group, sort, brand, section, query } = options;
  const prisma = snapshot?.reader ?? getPrisma();
  const { groupedNames, brandNames } = snapshot ?? await storefrontLookups(options);
  const infantCandidates: Prisma.ProductWhereInput[] = group === "baby" ? ["baby", "bebe", "bebê", "infantil", "infantis"].flatMap(term => [
    { name: { contains: term, mode: "insensitive" as const } }, { brand: { contains: term, mode: "insensitive" as const } },
  ]) : [];
  const where: Prisma.ProductWhereInput = { status: "ACTIVE", ...(categories ? { category: { in: categories } } : {}), ...(brandNames ? { brand: { in: brandNames } } : {}), ...(group ? { OR: [{ category: { in: groupedNames } }, ...(group === "medicines" ? [{ catalogClassification: { path: ["kind"], equals: "MEDICINE" } }] : []), ...infantCandidates] } : {}) };
  const now = Date.now();
  const stockEvidenceWindow = new Date(now - WEEKLY_SUPPLIER_STOCK_MAX_AGE);
  const stockEvidence = {
    stockQuantity: { not: null }, status: { in: [...WEEKLY_STOCK_OBSERVATION_STATUSES] },
    observedAt: { gte: new Date(now - 7 * 86_400_000), lte: new Date(now) }, evidenceDigest: { not: null },
  } satisfies Prisma.SupplierQuoteObservationWhereInput;
  // Only candidates with a current offer or recent literal stock need projection.
  const weeklyCandidates: Prisma.ProductWhereInput = {
    status: "ACTIVE", deletedAt: null,
    OR: [
      { inventorySource: "PHARMACY", stock: { gt: 0 } },
      { inventorySource: "DISTRIBUTOR", supplierOffers: { some: { available: true, stockQuantity: { gte: WEEKLY_SUPPLIER_STOCK_MIN } } }, OR: [
        { supplierOffers: { some: { available: true, stockQuantity: { gte: WEEKLY_SUPPLIER_STOCK_MIN }, validUntil: { gt: new Date(now) } } } },
        { supplierQuoteObservations: { some: { ...stockEvidence, observedAt: { gte: stockEvidenceWindow, lte: new Date(now) },
          stockQuantity: { gte: WEEKLY_SUPPLIER_STOCK_MIN } } } },
      ] },
    ],
  };
  const rows = await prisma.product.findMany({ where: offers ? weeklyCandidates : where, select: {
    ...catalogCandidateSelect, searchText: Boolean(query), cmedReference: offers, imageUrl: offers,
    supplierQuoteObservations: offers ? { where: stockEvidence, select: { eanNormalized: true, supplier: true, observedAt: true,
      stockQuantity: true, evidenceDigest: true, displayPriceCents: true, unitCostCents: true, status: true } } : false,
  } });
  const shipping = offers ? await prisma.shippingIntegration.findUnique({ where: { id: SHIPPING_INTEGRATION_ID }, select: { settings: true } }) : null;
  const settings = shippingSettingsSchema.safeParse(shipping?.settings);
  const correiosEnabled = offers && Boolean(getCorreiosCheckoutConfig());
  const brandRows = brand !== undefined ? rows.filter(item => matchesPublicBrand(item, brand)) : rows;
  const groupRows = offers && group ? brandRows.filter(item => groupedNames?.includes(item.category ?? "")
    || (group === "medicines" && (item.catalogClassification as { kind?: string } | null)?.kind === "MEDICINE")
    || (group === "baby" && isExplicitInfantCare(item))) : brandRows;
  const groupedRows = group === "beauty" ? groupRows.filter(item => (item.catalogClassification as { kind?: string } | null)?.kind !== "MEDICINE"
    && !item.requiresPrescription && !item.isPopularPharmacy && (!item.prescriptionType || item.prescriptionType === "UNREVIEWED"))
    : group === "baby" ? groupRows.filter(item => groupedNames?.includes(item.category ?? "") || isExplicitInfantCare(item)) : groupRows;
  const saleRows = (offers ? rows : groupedRows).flatMap(item => {
    const supplierConfidence = offers && item.inventorySource === "DISTRIBUTOR" ? weeklySupplierConfidence(item, now, settings.data ?? null, correiosEnabled) : 0;
    if (offers && (item.inventorySource === "DISTRIBUTOR" ? supplierConfidence === 0 : !hasCurrentOfferAvailability(item, now))) return [];
    const { supplierQuoteObservations: _stockHistory, ...candidate } = item;
    void _stockHistory;
    return [{ ...projectCatalogCandidate(candidate, now), supplierConfidence }];
  });
  const saleById = new Map(saleRows.map(item => [item.id, item]));
  const offerRows = offers ? selectWeeklyOffers(saleRows, new Date(now)) : [];
  const offerIds = new Set(offerRows.map(item => item.id));
  const offerPositions = new Map(offerRows.map((item, position) => [item.id, position]));
  const scopeRows = offers ? groupedRows.filter(item => offerIds.has(item.id) && (!categories || categories.includes(item.category ?? ""))) : groupedRows;
  const subsection = catalogSections.find(item => item.id === section);
  const filtered = subsection ? scopeRows.filter(row => matchesCatalogSection(row, subsection)) : scopeRows;
  const matches = query ? rankProductsForQuery(filtered.map(row => ({ ...row, searchText: row.searchText || buildProductSearchText(row) })), query) : filtered;
  const resolved = matches.map(item => saleById.get(item.id)!);
  const products = offers && !query && (!sort || sort === "relevantes")
    ? resolved.sort((a, b) => offerPositions.get(a.id)! - offerPositions.get(b.id)!)
    : query && (!sort || sort === "relevantes")
    ? resolved.sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0))
    : sortCatalogProducts(resolved, sort ?? (categories || group || brand !== undefined ? "preco-asc" : "relevantes"));
  const offerCategories = productCategories(offerRows);
  const careCategories = offers ? productCategories(saleRows.filter(item => item.stock > 0 && Number(item.promotionalPrice ?? item.price) > 0
    && !item.requiresPrescription && !item.isPopularPharmacy && (!item.prescriptionType || item.prescriptionType === "UNREVIEWED")
    && (item.catalogClassification as { kind?: string } | null)?.kind !== "MEDICINE" && !/^medicamentos?$/i.test(item.category ?? ""))) : [];
  const browseLinks = ([{ group: "beauty", label: "Higiene e beleza" }, { group: "baby", label: "Infantil" }, { group: "dermo", label: "Dermo" }] as const)
    .filter(item => catalogGroupNames(careCategories, item.group).length > 0)
    .map(item => ({ label: item.label as string, href: `/catalogo?grupo=${item.group}` }));
  const adultDiapers = careCategories.find(item => /^fraldas? adultas?$/i.test(item.name));
  if (adultDiapers) browseLinks.push({ label: adultDiapers.name, href: `/categorias/${adultDiapers.slug}` });
  return { now, count: products.length, products,
    offerNavigation: offers ? { categories: offerCategories, sections: availableCatalogSections(scopeRows, offerCategories), browseLinks } : undefined,
    // These are the full category/brand rows, before subsection and pagination, never just the visible page.
    categorySections: categories ? availableCatalogSections(scopeRows, categories.map(name => ({ name }))) : undefined };
}

/** Uses the same global selection as /ofertas, with no card or media hydration. */
export async function getWeeklyOfferDiscount() {
  const { products } = await getCommercialStorefrontProducts({ offers: true });
  return weeklyOfferDiscount(products);
}

/** Existing commerce callers (home, offers, brands) retain their Product contract. */
export async function getStorefrontProducts(options: StorefrontOptions = {}) {
  if (!options.offers) return readStorefrontPage(options);

  // Resolve shared category and brand queries before taking the transaction's connection.
  const lookups = await storefrontLookups(options);
  return getPrisma().$transaction(reader => readStorefrontPage(options, { ...lookups, reader }), { isolationLevel: "RepeatableRead" });
}

async function readStorefrontPage(options: StorefrontOptions, snapshot?: StorefrontSnapshot) {
  const { now, ...result } = await getCommercialStorefrontProducts(options, snapshot);
  const page = catalogPageNumber(String(options.page ?? 1));
  const visible = result.products.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return { ...result, products: await hydrateStorefrontPage(visible, now, snapshot?.reader) };
}

async function hydrateStorefrontPage(products: { id: string }[], now: number, reader?: StorefrontReader) {
  if (!products.length) return [];
  const rows = await (reader ?? getPrisma()).product.findMany({ where: { status: "ACTIVE", id: { in: products.map(item => item.id) } }, select: storefrontSelect });
  const byId = new Map(rows.map(row => {
    const product = toPickupSaleProduct(row, now);
    return [row.id, product.pickupRequiresConfirmation ? { ...product, stock: 0, purchaseLimit: 0 } : product] as const;
  }));
  return products.flatMap(item => { const row = byId.get(item.id); return row ? [row] : []; });
}

/** Public browse pages count and paginate both sources, without synthetic prices. */
export async function getPublicStorefrontProducts(options: StorefrontOptions = {}) {
  if (options.offers) return getStorefrontProducts(options);

  const { now, ...result } = await getCommercialStorefrontProducts(options);
  const { categories, group, brand, section, query, sort } = options;
  const identities = brand !== undefined || group === "medicines" ? [] : await getPublicCatalogIdentities();
  const groupNames = group ? catalogGroupNames(await getPublicCategories(), group) : [];
  const subsection = catalogSections.find(item => item.id === section);
  const scoped = identities.filter(item => {
    const record = consultationSearchRecord(item);
    return (!categories || categories.includes(item.categoryName ?? "")) &&
      (!group || groupNames.includes(item.categoryName ?? "") || (group === "baby" && isExplicitInfantCare(record)));
  });
  const filtered = subsection ? scoped.filter(item => matchesCatalogSection(consultationSearchRecord(item), subsection)) : scoped;
  const matches = query ? searchConsultationCatalog(filtered, query) : filtered;
  const products = mergeConsultationCatalog(result.products, matches, { query });
  if (sort === "nome-asc" || sort === "nome-desc") {
    products.sort((a, b) => {
      const available = Number(!isConsultationIdentity(b) && b.stock > 0) - Number(!isConsultationIdentity(a) && a.stock > 0);
      const name = a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
      return available || (sort === "nome-desc" ? -name : name) || a.id.localeCompare(b.id);
    });
  }
  const page = catalogPageNumber(String(options.page ?? 1));
  const visible = products.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const hydrated = await hydrateStorefrontPage(visible.filter(item => !isConsultationIdentity(item)), now);
  const byId = new Map(hydrated.map(item => [item.id, item]));
  return { ...result, count: products.length, products: visible.flatMap<PublicCatalogIdentity | (typeof hydrated)[number]>(item => {
    if (isConsultationIdentity(item)) return [item];
    const row = byId.get(item.id); return row ? [row] : [];
  }),
    categorySections: categories ? [...new Set([...(result.categorySections ?? []),
      ...availableCatalogSections(scoped.map(consultationSearchRecord), categories.map(name => ({ name })))])] : result.categorySections };
}
