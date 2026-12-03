import { catalogSections, matchesCatalogSection } from "./catalog-navigation";
import { Prisma } from "@/generated/prisma/client";
import { getPrisma } from "@/lib/prisma";
import { getPublicCatalogIdentities } from "@/features/catalog-identities/public-query";
import { consultationSearchRecord, isConsultationIdentity, paginateConsultationCatalog, searchConsultationCatalog } from "./consultation-catalog";
import { supplierOfferInclude, toSaleProduct } from "@/features/supplier-catalog/commerce";
import { catalogCandidateSelect, projectCatalogCandidate } from "./catalog-projection";
import type { PublicCatalogIdentity } from "@/features/catalog-identities/types";
import { gtinVariants, normalizeGtin } from "./gtin";
import { ALENIA_INHALATION_SEARCH_NAME, ALENIA_INHALATION_SEARCH_PRESENTATION, correctProductSearchQuery, ingredientSearchIdentities, isPrescriptionSearchProduct, normalizeProductSearch, productSearchPlan, productSizePattern, productSpellingVocabulary, rankRelatedProducts, topicNamePattern } from "./public-search";

export const SEARCH_PAGE_SIZE = 24;

let spellingCache: { expiresAt: number; words: Promise<string[]> } | undefined;
function spellingVocabulary(prisma: ReturnType<typeof getPrisma>) {
  if (!spellingCache || spellingCache.expiresAt <= Date.now()) {
    const entry = {
      expiresAt: Date.now() + 5 * 60_000,
      words: prisma.product.findMany({ where: { status: "ACTIVE" }, select: { name: true, brand: true, activeIngredients: true, searchTerms: true } }).then(productSpellingVocabulary),
    };
    spellingCache = entry;
    void entry.words.catch(() => { if (spellingCache === entry) spellingCache = undefined; });
  }
  return spellingCache.words;
}

const searchSelect = {
  ...supplierOfferInclude,
  cmedReference: true,
  id: true, name: true, slug: true, ean: true, inventorySource: true,
  brand: true, category: true, imageUrl: true, imageUrls: true, price: true, promotionalPrice: true,
  stock: true, activeIngredients: true, searchTerms: true, searchText: true,
  requiresPrescription: true, prescriptionType: true, isPopularPharmacy: true,
  cashbackEnabled: true, cashbackRateBps: true,
} satisfies Prisma.ProductSelect;

function barcodeCondition(query: string) {
  const gtin = normalizeGtin(query);
  return gtin ? Prisma.sql`(p."eanNormalized" = ${gtin} OR p."ean" IN (${Prisma.join(gtinVariants(gtin))}))` : null;
}

function queryCondition(query: string) {
  const plan = productSearchPlan(query);
  if (plan.blocked) return Prisma.sql`FALSE`;
  const clauses = [
    ...plan.patterns.map(pattern => pattern === plan.inhalationPattern
      ? Prisma.sql`(p."searchText" ~ ${pattern} OR (
        ${normalizedField(Prisma.sql`p."name"`)} = ${ALENIA_INHALATION_SEARCH_NAME}
        AND cardinality(p."activeIngredients") = 2
        AND EXISTS (SELECT 1 FROM unnest(p."activeIngredients") ingredient
          WHERE ${normalizedField(Prisma.sql`ingredient`)} = 'budesonida')
        AND EXISTS (SELECT 1 FROM unnest(p."activeIngredients") ingredient
          WHERE ${normalizedField(Prisma.sql`ingredient`)} IN ('fumarato de formoterol diidratado', 'fumarato de formoterol di hidratado'))
        AND ${normalizedField(Prisma.sql`p."cmedReference"->>'presentation'`)} = ${ALENIA_INHALATION_SEARCH_PRESENTATION}))`
      : Prisma.sql`p."searchText" ~ ${pattern}`),
    ...plan.identityPatterns.map(pattern => Prisma.sql`${normalizedField(Prisma.sql`concat_ws(' ',
      p."name", p."brand", p."category", p."sku",
      array_to_string(p."activeIngredients", ' '), array_to_string(p."searchTerms", ' '))`)} ~ ${pattern}`),
    ...plan.dosePatterns.map(pattern => Prisma.sql`p."name" ~* ${pattern}`),
    ...plan.topics.map(topic => {
      const ingredient = topic.ingredients.length ? Prisma.sql`EXISTS (
        SELECT 1 FROM unnest(p."activeIngredients") ingredient,
          regexp_split_to_table(ingredient, '\\+') component
        WHERE ${normalizedField(Prisma.sql`component`)} IN (${Prisma.join(topic.ingredients)}))` : Prisma.sql`FALSE`;
      const name = topic.namePattern ? Prisma.sql`lower(p."name") ~ ${topic.namePattern}` : Prisma.sql`FALSE`;
      return Prisma.sql`(
        EXISTS (SELECT 1 FROM unnest(p."searchTerms") term
          WHERE ${normalizedField(Prisma.sql`term`)} IN (${Prisma.join(topic.aliases)}))
        OR ${normalizedField(Prisma.sql`p."name"`)} ~ ${topicNamePattern(topic)}
        OR ((CASE WHEN p."catalogClassification" ? 'kind'
          THEN p."catalogClassification"->>'kind' = 'MEDICINE'
          ELSE ${normalizedField(Prisma.sql`p."category"`)} IN ('medicamento', 'medicamentos') END)
          AND (${ingredient} OR ${name})))`;
    }),
  ];
  const condition = clauses.length
    ? Prisma.sql`(${Prisma.join(clauses, " AND ")})`
    : Prisma.sql`FALSE`;
  const barcode = barcodeCondition(query);
  if (barcode) return Prisma.sql`(${barcode} OR ${condition})`;
  return plan.topics.length ? Prisma.sql`(${condition} OR ${normalizedField(Prisma.sql`p."sku"`)} = ${normalizeProductSearch(query)})` : condition;
}

function normalizedField(field: Prisma.Sql) {
  return Prisma.sql`trim(regexp_replace(translate(lower(${field}),
    'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '[^a-z0-9]+', ' ', 'g'))`;
}

function searchOrder(query: string) {
  const normalized = normalizeProductSearch(query);
  const barcode = barcodeCondition(query);
  const size = productSearchPlan(query).size;
  const sizeOrder = size ? Prisma.sql`CASE WHEN regexp_replace(regexp_replace(${normalizedField(Prisma.sql`p."name"`)}, '\\mextra[ ]*g\\M', 'xg', 'g'), '\\m[0-9]+[ ]*g\\M', ' ', 'g') ~ ${productSizePattern(size)} THEN 1 ELSE 0 END DESC, ` : Prisma.empty;
  return Prisma.sql`${sizeOrder}CASE
    ${barcode ? Prisma.sql`WHEN ${barcode} THEN 1000` : Prisma.empty}
    WHEN lower(p."name") = ${normalized} THEN 500
    WHEN p."searchText" LIKE ${`${normalized}%`} THEN 350
    WHEN lower(p."name") LIKE ${`%${normalized}%`} THEN 250
    ELSE 100 END DESC, p."name" ASC, p."id" ASC`;
}

async function getCommercialSearchCatalog(query: string, { relatedLimit = 8 } = {}) {
  const cleanQuery = query.trim();
  const plan = productSearchPlan(cleanQuery);
  if (cleanQuery.length < 2 || cleanQuery.length > 80 || plan.blocked || (!plan.patterns.length && !plan.dosePatterns.length && !plan.topics.length)) {
    return { products: [], relatedProducts: [], discoveryProducts: [], count: 0, correctedQuery: null as string | null };
  }
  const prisma = getPrisma();
  const findMatches = (value: string) => prisma.$queryRaw<{ id: string; total: number }[]>(Prisma.sql`
    SELECT p."id", (count(*) OVER())::int AS total FROM "Product" p
    WHERE p."status" = 'ACTIVE' AND ${queryCondition(value)}
    ORDER BY ${searchOrder(value)}
  `);
  const matches = await findMatches(cleanQuery);
  const condition = queryCondition(cleanQuery);
  const rows = matches.length ? await prisma.product.findMany({
    where: { status: "ACTIVE", id: { in: matches.map(row => row.id) } }, select: catalogCandidateSelect,
  }) : [];
  const positions = new Map(matches.map((row, index) => [row.id, index]));
  // Resolve the same sellable quantity as checkout before partitioning the full
  // result set. Distributor physical stock alone cannot establish availability.
  const now = Date.now();
  const rankedProducts = rows.slice().sort((a, b) => positions.get(a.id)! - positions.get(b.id)!).map(row => projectCatalogCandidate(row, now));
  const orderedProducts = [...rankedProducts].sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0));

  // The suggestion is tied to the first result, using the same conservative
  // composition, strength and formulation contract as the product detail.
  const relatedSource = orderedProducts[0];
  const identities = ingredientSearchIdentities(relatedSource?.activeIngredients ?? []);
  const aliases = identities.slice(0, 8).flatMap(identity => identity === "losartana" ? ["losartana", "losartana potassica"] : [identity]);
  const relatedIds = !plan.topics.length && aliases.length && relatedLimit > 0
    ? await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT p."id" FROM "Product" p WHERE p."status" = 'ACTIVE' AND NOT ${condition}
      AND EXISTS (SELECT 1 FROM unnest(p."activeIngredients") ingredient,
        regexp_split_to_table(ingredient, '\\+') component
        WHERE trim(regexp_replace(translate(lower(component),
          'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '[^a-z0-9]+', ' ', 'g'))
          IN (${Prisma.join(aliases)}))
      ORDER BY p."name" ASC, p."id" ASC LIMIT ${Math.min(12, relatedLimit)}
    `) : [];
  const relatedRows = relatedIds.length ? await prisma.product.findMany({
    where: { status: "ACTIVE", id: { in: relatedIds.map(row => row.id) } }, select: searchSelect, orderBy: [{ name: "asc" }, { id: "asc" }],
  }) : [];
  const related = relatedSource && relatedRows.length ? rankRelatedProducts(relatedSource, relatedRows.map(row => toSaleProduct(row, now))) : [];
  return { now, products: orderedProducts, relatedProducts: related.sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0)) };
}

export async function getSearchCatalog(query: string, { page = 1, pageSize = SEARCH_PAGE_SIZE, relatedLimit = 8, miauby = false } = {}) {
  const cleanQuery = query.trim();
  const plan = productSearchPlan(cleanQuery);
  if (cleanQuery.length < 2 || cleanQuery.length > 80 || plan.blocked || (!plan.patterns.length && !plan.dosePatterns.length && !plan.topics.length)) {
    return { products: [], relatedProducts: [], discoveryProducts: [], count: 0, correctedQuery: null as string | null,
      ...(miauby ? { hasUnquotedMatches: false } : {}) };
  }
  const [identities, initial] = await Promise.all([getPublicCatalogIdentities(), getCommercialSearchCatalog(cleanQuery, { relatedLimit })]);
  let commercial = initial;
  let consultations = searchConsultationCatalog(identities, cleanQuery);
  let correctedQuery: string | null = null;
  // One spelling decision for both sources prevents conflicting suggestions or
  // hiding exact public identities behind an independent commercial correction.
  if (!commercial.products.length && !consultations.length && /[a-z]{4}/.test(normalizeProductSearch(cleanQuery))) {
    const vocabulary = [...await spellingVocabulary(getPrisma()), ...productSpellingVocabulary(identities.map(consultationSearchRecord))];
    const suggestion = correctProductSearchQuery(cleanQuery, vocabulary);
    if (suggestion && !productSearchPlan(suggestion).blocked) {
      const suggested = await getCommercialSearchCatalog(suggestion, { relatedLimit });
      const suggestedIdentities = searchConsultationCatalog(identities, suggestion);
      if (suggested.products.length || suggestedIdentities.length) {
        commercial = suggested;
        consultations = suggestedIdentities;
        correctedQuery = suggestion;
      }
    }
  }
  // Miauby quotes only sale records. Filter the full canonical candidate set,
  // preserving public ranking, before cutting the four-card page.
  const candidates = miauby ? commercial.products.filter(product => product.inventorySource !== "DISTRIBUTOR" || product.availableForPurchase) : commercial.products;
  const result = paginateConsultationCatalog(candidates, miauby ? [] : consultations, { page, pageSize, query: correctedQuery ?? cleanQuery });
  const visibleIds = result.products.filter(item => !isConsultationIdentity(item)).map(item => item.id);
  const visibleRows = visibleIds.length ? await getPrisma().product.findMany({ where: { status: "ACTIVE", id: { in: visibleIds } }, select: searchSelect }) : [];
  const hydrated = visibleRows.map(row => toSaleProduct(row, commercial.now));
  const byId = new Map(hydrated.map(row => [row.id, row]));
  const products = result.products.flatMap<PublicCatalogIdentity | (typeof hydrated)[number]>(item => {
    if (isConsultationIdentity(item)) return [item];
    const row = byId.get(item.id); return row ? [row] : [];
  });
  // Direct matches beyond the visible page can still be useful presentations.
  // Keep the existing exact composition/strength/formulation ranking contract.
  const source = commercial.products[0];
  const visibleSet = new Set(products.map(item => item.id));
  const matchingRelated = source && page === 1 && pageSize < SEARCH_PAGE_SIZE && relatedLimit > 0 && !plan.topics.length
    ? rankRelatedProducts(source, commercial.products).filter(item => !visibleSet.has(item.id)).slice(0, relatedLimit)
    : [];
  const matchingRelatedRows = matchingRelated.length ? await getPrisma().product.findMany({
    where: { status: "ACTIVE", id: { in: matchingRelated.map(item => item.id) } }, select: searchSelect,
  }) : [];
  const matchingById = new Map(matchingRelatedRows.map(row => [row.id, toSaleProduct(row, commercial.now)]));
  const relatedById = new Map([...matchingRelated.flatMap(item => matchingById.has(item.id) ? [matchingById.get(item.id)!] : []), ...commercial.relatedProducts]
    .filter(item => !visibleSet.has(item.id)).map(item => [item.id, item]));
  const relatedProducts = [...relatedById.values()].slice(0, Math.max(0, relatedLimit));
  const vitaminSection = catalogSections.find(section => section.id === "vitamins")!;
  const single = products.length === 1 && result.count === 1 ? products[0] : null;
  const vitaminSource = single && (isConsultationIdentity(single) ? consultationSearchRecord(single) : single);
  let discoveryProducts: typeof products = [];
  if (vitaminSource && relatedLimit > 0 && matchesCatalogSection(vitaminSource, vitaminSection)) {
    const candidates = await getPrisma().product.findMany({
      where: { status: "ACTIVE", OR: ["vitam", "centrum"].map(name => ({ name: { contains: name, mode: "insensitive" as const } })) },
      select: catalogCandidateSelect,
    });
    const options = paginateConsultationCatalog(
      candidates.map(row => projectCatalogCandidate(row, commercial.now ?? Date.now())).filter(item => matchesCatalogSection(item, vitaminSection)),
      identities.filter(item => matchesCatalogSection(consultationSearchRecord(item), vitaminSection)),
      { pageSize: 24 },
    ).products.filter(item => !visibleSet.has(item.id) && !relatedById.has(item.id)).slice(0, Math.min(4, relatedLimit));
    const saleIds = options.filter(item => !isConsultationIdentity(item)).map(item => item.id);
    const saleRows = saleIds.length ? await getPrisma().product.findMany({ where: { status: "ACTIVE", id: { in: saleIds } }, select: searchSelect }) : [];
    const sales = new Map(saleRows.map(row => [row.id, toSaleProduct(row, commercial.now)]));
    discoveryProducts = options.flatMap<PublicCatalogIdentity | (typeof hydrated)[number]>(item => isConsultationIdentity(item) ? [item] : sales.has(item.id) ? [sales.get(item.id)!] : []);
  }
  return { ...result, products, relatedProducts, discoveryProducts, correctedQuery,
    ...(miauby ? { hasUnquotedMatches: commercial.products.length > candidates.length || consultations.length > 0 } : {}) };
}

export type SearchCatalogProduct = Awaited<ReturnType<typeof getSearchCatalog>>["products"][number];
export type SearchCatalogSaleProduct = Exclude<SearchCatalogProduct, PublicCatalogIdentity>;
export function isSaleSearchProduct(product: SearchCatalogProduct): product is SearchCatalogSaleProduct {
  return !isConsultationIdentity(product);
}

export async function getSearchSidebar(products: SearchCatalogProduct[], { topicSearch = false } = {}) {
  const available = products.filter(isSaleSearchProduct).filter(product => product.stock > 0 && (!topicSearch || !isPrescriptionSearchProduct(product)));
  if (!available.length) return { title: "Explore o catálogo", products: [] };
  const sales = await getPrisma().orderItem.groupBy({
    by: ["productId"],
    where: {
      productId: { in: available.map(product => product.id) },
      order: {
        status: "COMPLETED", paymentStatus: "PAID",
        OR: [{ onlinePayment: { is: null } }, { onlinePayment: { is: { environment: "production" } } }],
      },
    },
    _sum: { quantity: true },
    orderBy: [{ _sum: { quantity: "desc" } }, { productId: "asc" }],
    take: 5,
  });
  const byId = new Map(available.map(product => [product.id, product]));
  const sold = sales.flatMap(sale => sale.productId && (sale._sum.quantity ?? 0) > 0 && byId.has(sale.productId) ? [byId.get(sale.productId)!] : []);
  return sold.length
    ? { title: "Mais vendidos nesta busca", products: sold }
    : { title: "Relevantes para sua busca", products: available.slice(0, 5) };
}
