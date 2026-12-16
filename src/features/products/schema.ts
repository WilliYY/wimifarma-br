import { z } from "zod";
import { cashbackRateSchema, manualCashbackRateSchema } from "@/features/cashback/rules";
import { shippingDraftSchema } from "@/features/shipping/product-draft";
import { prescriptionClassificationIsConsistent, prescriptionTypes } from "./purchase-policy";
import { catalogClassificationSchema, supplierMarkupSchema } from "./catalog-operations";

const productFieldsSchema = z.object({
  catalogClassification: catalogClassificationSchema.optional(),
  supplierMarkupBps: supplierMarkupSchema.optional(),
  inventorySource: z.enum(["PHARMACY", "DISTRIBUTOR"]).optional(),
  shippingProfile: shippingDraftSchema.refine(profile => !Object.hasOwn(profile, "pickupOnly"), "Use a opção explícita de publicação para retirada.").optional(),
  featured: z.boolean().optional(),
  cashbackEnabled: z.boolean().optional(),
  cashbackRateBps: manualCashbackRateSchema.optional(),
  wimicoinsEnabled: z.boolean().optional(),
  wimicoinsRateBps: cashbackRateSchema.optional(),
  activeIngredients: z.array(z.string().trim().min(2).max(120)).max(20).default([]),
  brand: z.string().max(120).optional(),
  category: z.string().max(120).optional(),
  description: z.string().max(800).optional(),
  ean: z.string().max(32).optional(),
  imageUrl: z.string().max(300).optional(),
  imageUrls: z.array(z.string().trim().min(1).max(300)).max(6).optional(),
  imageAssetId: z.string().max(40).optional(),
  isPopularPharmacy: z.boolean().default(false),
  name: z.string().min(3).max(160),
  price: z.coerce.number().positive(),
  promotionalPrice: z.coerce.number().positive().optional(),
  requiresPrescription: z.boolean().default(false),
  prescriptionType: z.enum(prescriptionTypes).optional(),
  searchTerms: z.array(z.string().trim().min(2).max(80)).max(20).default([]),
  sku: z.string().max(80).optional(),
  slug: z.string().min(3).max(120).optional(),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]),
  stock: z.coerce.number().int().min(0).default(0),
});

const validPromotionalPrice = (product: { price: number; promotionalPrice?: number | null }) =>
  !product.promotionalPrice || product.promotionalPrice <= product.price;

const promotionalPriceError = {
  message: "O preco promocional nao pode ser maior que o preco normal.",
  path: ["promotionalPrice"],
};
const prescriptionClassificationError = { message: "Marque 'Exige receita' para classificar receita comum ou controle especial.", path: ["prescriptionType"] };

export const productCreateSchema = productFieldsSchema.extend({ status: productFieldsSchema.shape.status.default("DRAFT") }).refine(
  validPromotionalPrice,
  promotionalPriceError,
).refine(prescriptionClassificationIsConsistent, prescriptionClassificationError);

export const productUpdateSchema = productFieldsSchema
  .omit({ slug: true })
  .extend({
    status: productFieldsSchema.shape.status.optional(),
    brand: z.string().max(120).nullable().optional(),
    category: z.string().max(120).nullable().optional(),
    description: z.string().max(800).nullable().optional(),
    ean: z.string().max(32).nullable().optional(),
    expectedUpdatedAt: z.iso.datetime(),
    photoReviewConfirmed: z.boolean().optional(),
    publishPickupOnly: z.literal(true).optional(),
    imageAssetId: z.string().max(40).nullable().optional(),
    imageUrl: z.string().max(300).nullable().optional(),
    promotionalPrice: z.coerce.number().positive().nullable().optional(),
    sku: z.string().max(80).nullable().optional(),
  })
  .refine(
  (product) =>
    validPromotionalPrice(product),
    promotionalPriceError,
  ).refine(prescriptionClassificationIsConsistent, prescriptionClassificationError);
