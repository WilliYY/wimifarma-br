import { z } from "zod";
import { isValidGtin } from "./identity";
import { SITE_URL, STORE_ID } from "@/lib/seo";
import { localDeliveryCity } from "@/features/shipping/delivery-policy";

const META_DESCRIPTION_MAX_LENGTH = 160;

export const productReviewInputSchema = z.object({
  comment: z.string().trim().min(10).max(600),
  rating: z.coerce.number().int().min(1).max(5),
});

export type DeliveryAvailability = {
  available: boolean;
  normalizedPostalCode: string;
  title: string;
};

type ProductMetaDescriptionInput = {
  brand: string | null;
  description: string | null;
  name: string;
};

type ProductStructuredDataInput = ProductMetaDescriptionInput & {
  category?: string | null;
  ean: string | null;
  imageUrl: string | null;
  inventorySource?: "PHARMACY" | "DISTRIBUTOR";
  price: number;
  rating: {
    average: number | null;
    count: number;
  };
  sku: string | null;
  slug: string;
  stock: number;
};

function normalizeInlineText(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function finishMetaDescription(value: string) {
  const normalized = normalizeInlineText(value);
  if (normalized.length < META_DESCRIPTION_MAX_LENGTH || (normalized.length === META_DESCRIPTION_MAX_LENGTH && /[.!?]$/.test(normalized))) {
    return /[.!?]$/.test(normalized) ? normalized : `${normalized}.`;
  }

  const clipped = normalized.slice(0, META_DESCRIPTION_MAX_LENGTH - 1);
  const lastSentenceEnd = Math.max(clipped.lastIndexOf("."), clipped.lastIndexOf("!"), clipped.lastIndexOf("?"));
  if (lastSentenceEnd >= 100) return clipped.slice(0, lastSentenceEnd + 1);

  const lastSpace = clipped.lastIndexOf(" ");
  const safeCut = lastSpace >= 100 ? lastSpace : clipped.length;
  const shortened = clipped.slice(0, safeCut).replace(/[,:;\-\s]+$/g, "");
  if (clipped[lastSentenceEnd + 1] === " " && /\s(?:as?|os?|e|ou)$/.test(shortened)) {
    return clipped.slice(0, lastSentenceEnd + 1);
  }
  return `${shortened}.`;
}

export function buildProductMetaDescription({ brand, description, name }: ProductMetaDescriptionInput) {
  const productName = normalizeInlineText(name);
  const productBrand = brand ? normalizeInlineText(brand) : "";
  const productDescription = description ? normalizeInlineText(description) : "";

  if (productDescription) {
    const includesName = productDescription.toLocaleLowerCase("pt-BR").includes(productName.toLocaleLowerCase("pt-BR"));
    return finishMetaDescription(includesName ? productDescription : `${productName}. ${productDescription}`);
  }

  const brandedName = productBrand && !productName.toLocaleLowerCase("pt-BR").includes(productBrand.toLocaleLowerCase("pt-BR")) ? `${productName} da ${productBrand}` : productName;
  return finishMetaDescription(
    `${brandedName} na Wimifarma em Ivate-PR. Consulte preco, disponibilidade e opcoes de entrega ou retirada.`,
  );
}

function absoluteProductImageUrl(imageUrl: string | null) {
  if (!imageUrl) return null;

  try {
    const url = new URL(imageUrl, SITE_URL);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function buildProductStructuredData(input: ProductStructuredDataInput) {
  const productUrl = `${SITE_URL}/produto/${encodeURIComponent(input.slug)}`;
  const imageUrl = absoluteProductImageUrl(input.imageUrl);
  const normalizedEan = input.ean?.trim() ?? "";
  const validGtin = isValidGtin(normalizedEan);
  const orderableFromSupplier = input.inventorySource === "DISTRIBUTOR" && input.stock > 0;
  const availability = input.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock";

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${productUrl}#product`,
    category: input.category || undefined,
    aggregateRating:
      input.rating.average !== null && input.rating.count > 0
        ? {
            "@type": "AggregateRating",
            ratingValue: input.rating.average,
            reviewCount: input.rating.count,
          }
        : undefined,
    brand: input.brand
      ? {
          "@type": "Brand",
          name: normalizeInlineText(input.brand),
        }
      : undefined,
    description: input.description ? normalizeInlineText(input.description) : buildProductMetaDescription(input),
    gtin8: validGtin && normalizedEan.length === 8 ? normalizedEan : undefined,
    gtin12: validGtin && normalizedEan.length === 12 ? normalizedEan : undefined,
    gtin13: validGtin && normalizedEan.length === 13 ? normalizedEan : undefined,
    gtin14: validGtin && normalizedEan.length === 14 ? normalizedEan : undefined,
    image: imageUrl ? [imageUrl] : undefined,
    name: normalizeInlineText(input.name),
    offers: {
      "@type": "Offer",
      availability: orderableFromSupplier ? undefined : availability,
      itemCondition: "https://schema.org/NewCondition",
      price: input.price.toFixed(2),
      priceCurrency: "BRL",
      seller: {
        "@id": STORE_ID,
        "@type": "Pharmacy",
        name: "Wimifarma",
      },
      url: productUrl,
    },
    sku: input.sku ? normalizeInlineText(input.sku) : undefined,
    url: productUrl,
  };
}

export function serializeProductStructuredData(value: unknown) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function normalizePostalCode(value: string) {
  return value.replace(/\D/g, "").slice(0, 8);
}

export function formatPostalCode(value: string) {
  const normalized = normalizePostalCode(value);
  if (normalized.length <= 5) return normalized;
  return `${normalized.slice(0, 5)}-${normalized.slice(5)}`;
}

export function getDeliveryAvailability(value: string): DeliveryAvailability {
  const normalizedPostalCode = normalizePostalCode(value);

  if (normalizedPostalCode.length !== 8) {
    return {
      available: false,
      normalizedPostalCode,
      title: "Digite um CEP com 8 numeros",
    };
  }

  const city = localDeliveryCity(normalizedPostalCode);
  const available = Boolean(city);

  return {
    available,
    normalizedPostalCode,
    title: available
      ? `Entrega disponível em ${city}`
      : "Consulte o frete para os produtos e este CEP",
  };
}

export function publicReviewerName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Cliente Wimifarma";
  if (parts.length === 1) return parts[0].slice(0, 40);
  return `${parts[0].slice(0, 30)} ${parts.at(-1)?.charAt(0).toUpperCase()}.`;
}

export function summarizeProductReviews(ratings: number[]) {
  const distribution = [0, 0, 0, 0, 0];
  let sum = 0;

  for (const rating of ratings) {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) continue;
    distribution[rating - 1] += 1;
    sum += rating;
  }

  const count = distribution.reduce((total, current) => total + current, 0);
  return {
    average: count === 0 ? null : Math.round((sum / count) * 10) / 10,
    count,
    distribution,
  };
}
