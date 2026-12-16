import type { PrescriptionType } from "./purchase-policy";
import type { PublicCatalogIdentity } from "../catalog-identities/types";
import type { PublicPmcReference } from "./cmed-reference";
import { searchTopics, type SearchTopic } from "./search-topics";
import { normalizeGtin } from "./gtin";
import { verifiedMedicinePresentation } from "./medicine-presentation";
import { isMedicineProduct } from "./product-description";

export const ALENIA_INHALATION_SEARCH_NAME = "alenia 6 mcg 200 mcg 60 capsulas dura";
export const ALENIA_INHALATION_SEARCH_PRESENTATION = "6 mcg 200 mcg cap dura po inal ct fr plas opc x 60";

export type ProductSearchSource = {
  activeIngredients: string[];
  brand?: string | null;
  category?: string | null;
  description?: string | null;
  ean?: string | null;
  name: string;
  searchTerms: string[];
  sku?: string | null;
};

export type PublicProductSearchItem = {
  pickupOnly?: boolean;
  pmcReference?: PublicPmcReference | null;
  supplierDemandAllowed?: boolean;
  cashbackEnabled?: boolean;
  catalogClassification?: unknown;
  cashbackRateBps?: number;
  activeIngredients: string[];
  brand: string | null;
  category: string | null;
  id: string;
  imageUrl: string | null;
  imageUrls?: string[];
  name: string;
  price: string;
  promotionalPrice: string | null;
  requiresPrescription: boolean;
  prescriptionType?: PrescriptionType;
  searchTerms: string[];
  slug: string;
};

export type PublicCatalogSearchItem = PublicProductSearchItem | PublicCatalogIdentity;

export type SearchRankableProduct = {
  id: string;
  name: string;
  ean?: string | null;
  eanNormalized?: string | null;
  brand?: string | null;
  searchText: string;
  cmedReference?: unknown;
  activeIngredients?: string[];
  searchTerms?: string[];
  category?: string | null;
  catalogClassification?: unknown;
  sku?: string | null;
};

export type RelatedProduct = {
  catalogClassification?: unknown;
  requiresPrescription?: boolean;
  prescriptionType?: PrescriptionType;
  isPopularPharmacy?: boolean;
  activeIngredients: string[];
  brand?: string | null;
  category: string | null;
  id: string;
  name: string;
  searchTerms: string[];
};

export function normalizeProductSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const searchStrength = /(\d+(?:[.,]\d+)?)\s*(mcg|mg|ml|kg|g|ui)\b(?:\s*\/\s*(\d+(?:[.,]\d+)?)?\s*(ml|l|g)\b)?/g;
const retailOffer = /(^|[^a-z0-9]|[0-9](?:mcg|mg|ml|kg|g|ui))(?:l\s*([1-9]\d*)(?:\s*(?:unidades?|un))?\s*p\s*([1-9]\d*)|leve\s*([1-9]\d*)(?:\s*(?:unidades?|un))?\s*pague\s*([1-9]\d*))(?:\s*(?:unidades?|un))?(?=$|[^a-z0-9])/g;
const retailOfferAfterStrength = "(?:l\\s*[1-9]\\d*(?:\\s*(?:unidades?|un))?\\s*p\\s*[1-9]\\d*|leve\\s*[1-9]\\d*(?:\\s*(?:unidades?|un))?\\s*pague\\s*[1-9]\\d*)(?:\\s*(?:unidades?|un))?(?=$|[^a-z0-9])";

export function productSearchPatterns(query: string) {
  const offerPatterns: string[] = [];
  const withoutOffers = query.toLowerCase().replace(retailOffer, (_match, separator: string, shortTake: string, shortPay: string, take: string, pay: string) => {
    const counts = [shortTake || take, shortPay || pay];
    offerPatterns.push(`(^| |[0-9](mcg|mg|ml|kg|g|ui))(l *${counts[0]}( *(un|unidade|unidades))? *p *${counts[1]}|leve *${counts[0]}( *(un|unidade|unidades))? *pague *${counts[1]})( *(un|unidade|unidades))?($| )`);
    return `${separator} `;
  });
  // Strengths are checked against the original name, not the lossy text index.
  const tokens = normalizeProductSearch(withoutOffers.replace(searchStrength, " "))
    .replace(/(\d+)\s+(mcg|mg|ml|g|kg|ui)\b/g, "$1$2")
    .split(" ")
    .filter(token => token && !["de", "da", "do", "das", "dos", "e"].includes(token));
  const patterns = [...new Set(tokens)].slice(0, 12).map(token => {
    // Explicit editorial flexions only: never stem ingredients, brands or doses.
    if (token === "haste" || token === "hastes") return "(^| )(haste|hastes)($| )";
    if (token === "flexivel" || token === "flexiveis") return "(^| )(flexivel|flexiveis)($| )";
    const dose = /^(\d+)(mcg|mg|ml|g|kg|ui)$/.exec(token);
    if (dose) return `(^| )${dose[1]} ?${dose[2]}($| )`;
    if (/^\d+$/.test(token)) return `(^| )${token}[a-z]*($| )`;
    return `(^| )${token}`;
  });
  return [...new Set([...offerPatterns, ...patterns])].slice(0, 12);
}

// Match explicit strengths against the original name: the search index replaces
// punctuation with spaces and cannot distinguish 2,5mg from a fragment of 5mg.
export function productDosePatterns(query: string) {
  const withoutOffers = query.toLowerCase().replace(retailOffer, "$1 ");
  const patterns = [...withoutOffers.matchAll(searchStrength)].map(match => {
    const units = ["g", "mg", "mcg"];
    const sourceUnit = units.indexOf(match[2]);
    const numerators = sourceUnit < 0 ? `${decimalStrengthPattern(match[1], 0)}\\s*${match[2]}`
      : `(${units.map((unit, index) => `${decimalStrengthPattern(match[1], (index - sourceUnit) * 3)}\\s*${unit}`).join("|")})`;
    // Keep the explicit denominator; never turn a tablet strength into mg/mL.
    const denominator = match[4] ? `\\s*/\\s*${match[3] ? `${decimalStrengthPattern(match[3], 0)}\\s*` : ""}${match[4]}` : "";
    return `(^\\s*|[^0-9.,/\\s]\\s*|[0-9]\\s+)${numerators}${denominator}(?!\\s*/)(?=$|[^a-z0-9]|${retailOfferAfterStrength})`;
  });
  const bareNumbers = withoutOffers.replace(searchStrength, " ").split(/\s+/)
    .map(token => token.replace(/^[([]+|[)\]]+$/g, ""))
    .filter(token => /^\d+(?:[.,]\d+)?$/.test(token) && token.replace(/[.,]/g, "").length < 8);
  return [...patterns, ...bareNumbers.map(number => `(^|[^0-9.,])${number.replace(/[.,]/g, "[.,]")}($|[^0-9.,])`)];
}

// Shift decimal digits as strings: no floating-point rounding or exponent output.
function decimalStrengthPattern(value: string, shift: number) {
  const [integer, fraction = ""] = value.replace(",", ".").split(".");
  const digits = integer + fraction;
  const point = integer.length + shift;
  const decimal = point <= 0 ? `0.${"0".repeat(-point)}${digits}`
    : point >= digits.length ? digits + "0".repeat(point - digits.length)
      : `${digits.slice(0, point)}.${digits.slice(point)}`;
  const [whole, tail = ""] = decimal.split(".");
  const normalizedWhole = whole.replace(/^0+(?=\d)/, "");
  const normalizedTail = tail.replace(/0+$/, "");
  return normalizedTail ? `${normalizedWhole}[.,]${normalizedTail}0*` : `${normalizedWhole}([.,]0+)?`;
}

export function productSearchHref(query: string, page = 1) {
  const params = new URLSearchParams({ q: query.trim().slice(0, 80) });
  if (page > 1) params.set("pagina", String(page));
  return `/busca?${params.toString()}`;
}

export function isPrescriptionSearchProduct(product: { requiresPrescription: boolean; prescriptionType?: PrescriptionType }) {
  return product.requiresPrescription || Boolean(product.prescriptionType && product.prescriptionType !== "UNREVIEWED");
}

export const pressureDeviceSearchPrefix = /^(?:medidor(?:es)?|aparelhos?)\s+de\s+pressao(?:[\s-]+arterial)?\b(?![\s-]+(?:arterial|alta|baixa)\b)/;

export function productSearchPlan(query: string) {
  let remaining = query.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  // Keep the device name literal; analyze the rest of the query for health topics.
  const deviceName = pressureDeviceSearchPrefix.exec(remaining)?.[0];
  if (deviceName) remaining = remaining.slice(deviceName.length);
  const size = productSearchSize(query);
  if (size === "xg") remaining = remaining.replace(/\bextra\s*g\b/g, "xg");
  if (size) remaining = remaining.replace(new RegExp(`(^|[^a-z0-9])(\\d+\\s*g|${size})(?=$|[^a-z0-9])`, "g"), (match, separator: string, token: string) => token === size ? `${separator} ` : match);
  const topics: SearchTopic[] = [];
  // Longest phrase wins: "pressao baixa" and "diabetes tipo 1" cannot fall
  // through to the generic topic. Preserve original punctuation for doses.
  const aliases = searchTopics.flatMap(topic => topic.aliases.map(alias => ({ topic, alias })))
    .sort((a, b) => b.alias.length - a.alias.length);
  for (const { topic, alias } of aliases) {
    const pattern = new RegExp(`(^|[^a-z0-9])${alias.replace(/ /g, "[\\s-]+")}(?=$|[^a-z0-9])`, "g");
    if (!pattern.test(remaining)) continue;
    remaining = remaining.replace(pattern, "$1 ");
    if (!topics.includes(topic)) topics.push(topic);
  }
  const normalized = normalizeProductSearch(query);
  const blocked = topics.length > 0 && (
    /\b(nao|sem|contraindic[a-z]*|alerg[a-z]*|gravida|gravidez|gestante|infantil|crianca|criancas|bebe)\b/.test(normalized) ||
    /\btipo\s*[013456789]\b/.test(normalizeProductSearch(remaining)) ||
    (topics.some(topic => topic.id === "high-pressure") && /\bbaixa\b/.test(normalized)) ||
    (topics.some(topic => topic.id === "cholesterol") && /\bbaixo\b/.test(normalized))
  );
  // Store boilerplate in descriptions/legacy indexes is not product identity.
  const identityPatterns = normalized.split(" ")
    .filter(token => token.length >= 4 && "wimifarma".startsWith(token))
    .flatMap(productSearchPatterns);
  const inhalationPattern = /\balenia\b/.test(normalized) && /\binalacao\b/.test(normalized) ? "(^| )inalacao" : null;
  const literalQuery = deviceName ? `${deviceName.replace(/^medidores\b/, "medidor").replace(/^aparelhos\b/, "aparelho")} ${remaining}` : remaining;
  return { topics, blocked, size, identityPatterns, inhalationPattern, patterns: productSearchPatterns(literalQuery), dosePatterns: productDosePatterns(remaining) };
}

function matchesVerifiedInhalationSearch(product: SearchRankableProduct) {
  const reference = product.cmedReference;
  return normalizeProductSearch(product.name) === ALENIA_INHALATION_SEARCH_NAME &&
    Boolean(verifiedMedicinePresentation(product)?.inhalation) &&
    reference !== null && typeof reference === "object" && "presentation" in reference &&
    typeof reference.presentation === "string" && normalizeProductSearch(reference.presentation) === ALENIA_INHALATION_SEARCH_PRESENTATION;
}

/** Size is a preference for diapers; numeric mass and medicine units stay literal. */
export function productSearchSize(query: string) {
  const normalized = normalizeProductSearch(query);
  if (!/\bfraldas?\b/.test(normalized)) return null;
  const withoutMass = normalizeProductSizeName(normalized);
  return /\b(rn|xxg|xg|gg|g|m|p)\b/.exec(withoutMass)?.[1] ?? null;
}

export function productSizePattern(size: string) {
  return `(^| )${size}($| )`;
}

export function normalizeProductSizeName(name: string) {
  return normalizeProductSearch(name).replace(/\bextra\s*g\b/g, "xg").replace(/\b\d+\s*g\b/g, " ");
}

function isMedicineSearchProduct(product: SearchRankableProduct) {
  const classification = product.catalogClassification;
  if (classification && typeof classification === "object" && "kind" in classification) {
    return classification.kind === "MEDICINE";
  }
  return /^medicamentos?$/.test(normalizeProductSearch(product.category ?? ""));
}

export function matchesSearchTopic(product: SearchRankableProduct, topic: SearchTopic) {
  const terms = (product.searchTerms ?? []).map(normalizeProductSearch);
  if (terms.some(term => topic.aliases.includes(term))) return true;
  if (new RegExp(topicNamePattern(topic)).test(normalizeProductSearch(product.name))) return true;
  if (!isMedicineSearchProduct(product)) return false;
  if (topic.namePattern && new RegExp(topic.namePattern).test(normalizeProductSearch(product.name))) return true;
  const ingredients = (product.activeIngredients ?? []).flatMap(value => value.split("+").map(normalizeProductSearch));
  return ingredients.some(ingredient => topic.ingredients.includes(ingredient));
}

export function topicNamePattern(topic: SearchTopic) {
  return `(^| )(${topic.aliases.join("|")})($| )`;
}

export function ingredientSearchIdentities(ingredients: string[]) {
  return [...new Set(ingredients.flatMap(ingredient => ingredient.split("+").map(part => {
    const normalized = normalizeProductSearch(part);
    return normalized === "losartana potassica" ? "losartana" : normalized;
  })).filter(Boolean))];
}

export function isProductAssociation(product: Pick<RelatedProduct, "activeIngredients" | "name">) {
  return ingredientSearchIdentities(product.activeIngredients).length > 1 || product.name.includes("+");
}

export function parseProductTerms(value: string) {
  const seen = new Set<string>();

  return value
    .split(/[,;\n]/)
    .map((term) => term.trim().replace(/\s+/g, " "))
    .filter((term) => {
      const normalized = normalizeProductSearch(term);
      if (!normalized || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
}

export function buildProductSearchText(product: ProductSearchSource) {
  return [
    product.name,
    product.brand,
    product.category,
    product.description,
    product.ean,
    product.sku,
    ...product.activeIngredients,
    ...product.searchTerms,
  ]
    .filter((value): value is string => Boolean(value))
    .map(normalizeProductSearch)
    .filter(Boolean)
    .join(" ");
}

export function productSpellingVocabulary(products: { name: string; brand?: string | null; activeIngredients?: string[]; searchTerms?: string[] }[]) {
  return [...new Set(products.flatMap(product => normalizeProductSearch([
    product.name, product.brand, ...(product.activeIngredients ?? []), ...(product.searchTerms ?? []),
  ].filter(Boolean).join(" ")).split(" ").filter(word => /^[a-z]{4,32}$/.test(word))))].sort();
}

function spellingDistance(left: string, right: string, limit: number) {
  if (Math.abs(left.length - right.length) > limit) return limit + 1;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  let beforePrevious: number[] | undefined;
  for (let i = 1; i <= left.length; i++) {
    const current = Array<number>(right.length + 1).fill(limit + 1);
    current[0] = i;
    let minimum = i;
    for (let j = Math.max(1, i - limit); j <= Math.min(right.length, i + limit); j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + Number(left[i - 1] !== right[j - 1]));
      if (beforePrevious && i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        current[j] = Math.min(current[j], beforePrevious[j - 2] + 1);
      }
      minimum = Math.min(minimum, current[j]);
    }
    if (minimum > limit) return limit + 1;
    beforePrevious = previous;
    previous = current;
  }
  return previous[right.length];
}

export function correctProductSearchQuery(query: string, vocabulary: string[]) {
  if (query.length > 80) return null;
  const known = new Set(vocabulary);
  let changed = false;
  const corrected = query.replace(/[\p{L}\p{N}]+(?:[-/_][\p{L}\p{N}]+)*/gu, token => {
    const word = normalizeProductSearch(token);
    if (!/^[a-z]{4,32}$/.test(word) || /[\d/-]/.test(token) || known.has(word) || vocabulary.some(candidate => candidate.startsWith(word))) return token;
    const limit = word.length >= 8 ? 2 : 1;
    let best = limit + 1;
    let replacement: string | null = null;
    let ambiguous = false;
    for (const candidate of vocabulary) {
      if (Math.abs(candidate.length - word.length) > limit) continue;
      const distance = spellingDistance(word, candidate, limit);
      if (distance < best) {
        best = distance;
        replacement = candidate;
        ambiguous = false;
      } else if (distance === best && candidate !== replacement) ambiguous = true;
    }
    if (!replacement || ambiguous || best > limit) return token;
    changed = true;
    return replacement;
  });
  return changed ? corrected : null;
}

export function rankProductsForQuery<T extends SearchRankableProduct>(products: T[], query: string): T[] {
  const exact = rankExactProductsForQuery(products, query);
  if (exact.length || productSearchPlan(query).blocked) return exact;
  const corrected = correctProductSearchQuery(query, productSpellingVocabulary(products));
  return corrected ? rankExactProductsForQuery(products, corrected) : exact;
}

export function rankExactProductsForQuery<T extends SearchRankableProduct>(
  products: T[],
  query: string,
) {
  const normalizedQuery = normalizeProductSearch(query);
  const gtin = normalizeGtin(query);
  const matchesGtin = (product: T) => gtin !== null &&
    (product.eanNormalized === gtin || normalizeGtin(product.ean) === gtin);
  const plan = productSearchPlan(query);
  const patterns = plan.patterns.map(pattern => new RegExp(pattern));
  const identities = plan.identityPatterns.map(pattern => new RegExp(pattern));
  const doses = plan.dosePatterns.map(pattern => new RegExp(pattern, "i"));
  if (plan.blocked || (!patterns.length && !doses.length && !plan.topics.length)) return [];

  return products
    .filter((product) => matchesGtin(product) || (product.sku && normalizeProductSearch(product.sku) === normalizedQuery) ||
      (plan.topics.every(topic => matchesSearchTopic(product, topic)) && patterns.every(pattern => pattern.test(product.searchText) ||
        (pattern.source === plan.inhalationPattern && matchesVerifiedInhalationSearch(product))) &&
        identities.every(pattern => pattern.test(buildProductSearchText({
          name: product.name, brand: product.brand, category: product.category, sku: product.sku,
          activeIngredients: product.activeIngredients ?? [], searchTerms: product.searchTerms ?? [],
        }))) &&
        doses.every(dose => dose.test(product.name))))
    .map((product) => {
      const normalizedName = normalizeProductSearch(product.name);
      let score = 0;

      if (matchesGtin(product)) score = 1000;
      else if (normalizedName === normalizedQuery) score = 500;
      else if (normalizedName.startsWith(normalizedQuery)) score = 350;
      else if (` ${normalizedName}`.includes(` ${normalizedQuery}`)) score = 250;
      else if (normalizedName.includes(normalizedQuery)) score = 180;
      else if (product.searchText.startsWith(normalizedQuery)) score = 100;

      if (plan.size && new RegExp(productSizePattern(plan.size)).test(normalizeProductSizeName(product.name))) score += 600;

      return { product, score };
    })
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.product.name.localeCompare(right.product.name, "pt-BR"),
    )
    .map(({ product }) => product);
}

function normalizedSet(values: string[]) {
  return new Set(values.map(normalizeProductSearch).filter(Boolean));
}

const relatedFamilies: Array<{ pattern: RegExp; searchTerms: string[] }> = [
  // Product lines remain separate: shared flavor/category is not equivalence.
  ...["pediasure", "ensure", "glucerna", "nutren"].map(line => ({ pattern: new RegExp(`\\b${line}\\b`), searchTerms: [line] })),
  { pattern: /\bsabonetes?\b/, searchTerms: ["sabonete"] },
  { pattern: /\b(desodorante|antitranspirante)\b/, searchTerms: ["desodorante", "antitranspirante"] },
  { pattern: /\b(shampoo|xampu)\b/, searchTerms: ["shampoo", "xampu"] },
  { pattern: /\bcondicionador\b/, searchTerms: ["condicionador"] },
  { pattern: /\bcreme dental\b/, searchTerms: ["creme dental"] },
  { pattern: /\bprotetor solar\b/, searchTerms: ["protetor solar"] },
  { pattern: /\bfraldas?\b/, searchTerms: ["fralda"] },
  { pattern: /\blencos? umedecidos?\b/, searchTerms: ["lenço umedecido", "lenços umedecidos"] },
  { pattern: /\b(hastes? flexiveis?|cotonetes?)\b/, searchTerms: ["haste flexível", "hastes flexíveis", "cotonete"] },
  { pattern: /\b(escovas? dentais?|escovas? de dentes?)\b/, searchTerms: ["escova dental", "escova de dentes"] },
  { pattern: /\bfios? denta(?:l|is)\b/, searchTerms: ["fio dental"] },
  { pattern: /\babsorventes?\b/, searchTerms: ["absorvente"] },
  { pattern: /\b(enxaguantes?|antissepticos?) buca(?:l|is)\b/, searchTerms: ["enxaguante bucal", "antisséptico bucal"] },
];

function relatedMedicineIdentity(product: RelatedProduct) {
  const name = product.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const presentation = verifiedMedicinePresentation(product);
  const ingredients = normalizedSet(product.activeIngredients);
  if (!ingredients.size || ingredients.size !== product.activeIngredients.length) return null;
  // A list of doses must never be zipped to a separate ingredient array.
  // Unknown combinations remain absent until an explicit presentation is verified.
  const doses = [...name.matchAll(/\b\d+(?:[.,]\d+)?\s*(?:mcg|mg|g)\b(?:\s*\/\s*(?:\d+(?:[.,]\d+)?\s*)?(?:ml|l|g)\b)?/g)];
  if (!presentation && (ingredients.size !== 1 || doses.length !== 1 || /\d\s*[+/]\s*\d/.test(name))) return null;
  const forms = name.match(/\b(?:comprimidos?|capsulas?|solucao|suspensao|xarope|gotas|creme|pomada|gel)\b/g);
  if (!forms?.length) return null;
  // Preserve every explicit qualifier, including future/unknown formulations and
  // routes. A whitelist silently equates unlisted qualifiers with plain tablets.
  let formulation = name;
  for (const dose of doses) formulation = formulation.replace(dose[0], " ");
  formulation = formulation.replace(/\b\d+\s*(?=comprimidos?\b|capsulas?\b)/g, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:ml|l)\b/g, " ");
  // Only remove complete registered identity labels, never unknown title words.
  for (const identity of [...ingredients, normalizeProductSearch(product.brand ?? "")].filter(Boolean)) {
    const escaped = identity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    formulation = formulation.replace(new RegExp(`\\b${escaped}\\b`, "g"), " ");
  }
  formulation = normalizeProductSearch(formulation).replace(/\b(comprimido|capsula)s\b/g, "$1");
  const composition = presentation ? presentation.components.map(component => `${normalizeProductSearch(component.ingredient)}:${component.dose.replace(/\s/g, "")}`).sort().join("+")
    : `${[...ingredients][0]}:${doses[0][0].replace(/\s/g, "").replace(/,/g, ".")}`;
  return `${composition}|${formulation}|${presentation?.inhalation ? "inhalation" : ""}`;
}

function medicineRelation(product: RelatedProduct) {
  return isMedicineProduct(product) || product.activeIngredients.length > 0;
}

/** Candidate retrieval and ranking share the same editorial family; no therapeutic equivalence. */
export function relatedProductFamilySearchTerms(product: RelatedProduct) {
  if (isMedicineProduct(product)) return [];
  return relatedFamilies.find(family => family.pattern.test(normalizeProductSearch(product.name)))?.searchTerms ?? [];
}

export function rankRelatedProducts<T extends RelatedProduct>(
  source: RelatedProduct,
  candidates: T[],
) {
  const sourceIngredients = normalizedSet(source.activeIngredients);
  const sourceTerms = normalizedSet(source.searchTerms);
  const sourceCategory = normalizeProductSearch(source.category ?? "");
  const sourceFamily = relatedProductFamilySearchTerms(source)[0];
  const sourceBrand = normalizeProductSearch(source.brand ?? "");
  const medicine = medicineRelation(source);
  const medicineIdentity = medicine ? relatedMedicineIdentity(source) : null;
  if ((medicine && !medicineIdentity) || (!medicine && !sourceFamily)) return [];
  const sourceWords = normalizedSet(normalizeProductSearch(source.name).split(" ").filter(word => word.length > 2 && !/\d/.test(word) && !["kit", "com", "para", "unidades", "sabonete", "sabonetes"].includes(word)));

  return candidates
    .filter((candidate) => candidate.id !== source.id && (medicine
      ? medicineRelation(candidate) && relatedMedicineIdentity(candidate) === medicineIdentity
      : !medicineRelation(candidate) && relatedProductFamilySearchTerms(candidate)[0] === sourceFamily))
    .map((candidate) => {
      const ingredientMatches = candidate.activeIngredients.filter((ingredient) =>
        sourceIngredients.has(normalizeProductSearch(ingredient)),
      ).length;
      const termMatches = candidate.searchTerms.filter((term) =>
        sourceTerms.has(normalizeProductSearch(term)),
      ).length;
      const categoryMatches =
        Boolean(sourceCategory) &&
        normalizeProductSearch(candidate.category ?? "") === sourceCategory;
      const familyMatches = Boolean(sourceFamily) && relatedProductFamilySearchTerms(candidate)[0] === sourceFamily;
      const brandMatches = Boolean(sourceBrand) && (normalizeProductSearch(candidate.brand ?? "") === sourceBrand || ` ${normalizeProductSearch(candidate.name)} `.includes(` ${sourceBrand} `));
      const lineMatches = familyMatches ? [...normalizedSet(normalizeProductSearch(candidate.name).split(" "))].filter(word => sourceWords.has(word) && word !== sourceBrand).length : 0;
      const normalizedName = normalizeProductSearch(candidate.name);
      const kitCount = /\bkit\b/.test(normalizedName) ? normalizedName.match(/\b(\d+)\s*(?:x(?=\s*\d)|un(?:id(?:ades?)?)?\b|sabonetes?\b)/) : null;
      const sameLineKit = familyMatches && brandMatches && lineMatches > 0 && kitCount && Number(kitCount[1]) > 1;
      const score = ingredientMatches * 100 + termMatches * 20 + (categoryMatches ? 5 : 0) +
        (familyMatches ? 300 + (brandMatches ? 300 : 0) + lineMatches * 15 + (sameLineKit ? 10 : 0) : 0);

      return { product: candidate, score };
    })
    .filter(({ product, score }) => score > 0 && (!sourceFamily || relatedProductFamilySearchTerms(product)[0] === sourceFamily))
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.product.name.localeCompare(right.product.name, "pt-BR"),
    )
    .map(({ product }) => product);
}
