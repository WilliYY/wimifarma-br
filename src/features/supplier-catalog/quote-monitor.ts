import { createHash } from "node:crypto";
import { z } from "zod";
import type { Prisma, SupplierCode } from "@/generated/prisma/client";
import { PaymentError } from "@/features/payments/schema";
import { isPurchaseSupplier, normalizeGtin, resolveSupplierObservationOffer, resolveSupplierOffer } from "./commerce";
import { isUnusualSupplierIncrease, readApprovedCheapItemFloor, readSupplierPricingBasis } from "./quote-policy";
import { SupplierCatalogOfferSchema, type SupplierCatalogOfferInput } from "./schema";

export type SupplierQuoteInput = Omit<SupplierCatalogOfferInput, "replenishAllocation"> & { evidence?: "REGULAR" | "PROMOTION" };
type QuoteIdentity = { productId: string; supplier: SupplierCode; eanNormalized: string; observedAt: Date };
const businessDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", dateStyle: "short" });
export const SupplierIncreaseReasonSchema = z.string().regex(/^[^\p{Cc}]*$/u).trim().min(10).max(300);

async function readProduct(tx: Prisma.TransactionClient, productId: string, ean: string, lock: boolean) {
  if (lock) {
    await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${productId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "SupplierCatalogOffer" WHERE "productId" = ${productId} ORDER BY id COLLATE "C" FOR UPDATE`;
  }
  const product = await tx.product.findUnique({ where: { id: productId, deletedAt: null }, include: { supplierOffers: true } });
  if (!product || product.inventorySource !== "DISTRIBUTOR" || normalizeGtin(product.ean) !== ean || normalizeGtin(product.eanNormalized ?? product.ean) !== ean) {
    throw new PaymentError("A conferência precisa corresponder ao EAN do produto de distribuidor.", 422);
  }
  return product;
}

async function recordObservation(tx: Prisma.TransactionClient, identity: QuoteIdentity, details: {
  validUntil?: Date;
  unitCostCents: number | null;
  displayPriceCents?: number;
  stockQuantity: number | null;
  promotion: boolean;
  evidenceDigest?: string;
  status: string;
  basisBeforeCents: number | null;
  basisAfterCents: number | null;
}, increaseReason?: string) {
  const where = { productId_supplier_eanNormalized_observedAt: identity };
  const existing = await tx.supplierQuoteObservation.findUnique({ where });
  if (existing) {
    if ((existing.evidenceDigest ?? undefined) !== details.evidenceDigest || existing.unitCostCents !== details.unitCostCents || (existing.displayPriceCents ?? undefined) !== details.displayPriceCents || existing.stockQuantity !== details.stockQuantity || existing.promotion !== details.promotion || existing.validUntil?.getTime() !== details.validUntil?.getTime()) {
      throw new PaymentError("Já existe uma observação diferente nesse horário para esta apresentação.", 409);
    }
    if (existing.increaseReason != null && existing.increaseReason !== increaseReason) {
      throw new PaymentError("Já existe uma observação diferente nesse horário para esta apresentação.", 409);
    }
    return existing;
  }
  return tx.supplierQuoteObservation.create({ data: { ...identity, ...details } });
}

function newerStockObservation(tx: Prisma.TransactionClient, { observedAt, ...scope }: QuoteIdentity) {
  return tx.supplierQuoteObservation.findFirst({ where: { ...scope, observedAt: { gt: observedAt },
    stockQuantity: { not: null }, status: { in: ["DISPLAY_PRICE_ONLY", "UNAVAILABLE"] } }, select: { id: true } });
}

async function syncConfirmedStock(tx: Prisma.TransactionClient, product: Awaited<ReturnType<typeof readProduct>>, identity: QuoteIdentity, stockQuantity: number) {
  const offer = product.supplierOffers.find(row => row.supplier === identity.supplier && row.eanNormalized === identity.eanNormalized);
  if (product.status !== "ACTIVE" || !offer?.available || offer.stockQuantity === stockQuantity || identity.observedAt <= offer.observedAt ||
    await newerStockObservation(tx, identity)) return;
  await tx.supplierCatalogOffer.update({ where: { id: offer.id }, data: { stockQuantity } });
}

export async function recordAnbDisplayObservation(tx: Prisma.TransactionClient, input: {
  productId: string; eanNormalized: string; observedAt: string; displayPriceCents: number; evidenceDigest: string; stockQuantity?: number;
}, options: { apply?: boolean; syncAvailability?: boolean } = {}) {
  const ean = normalizeGtin(input.eanNormalized);
  const observedAt = new Date(input.observedAt);
  const now = new Date();
  if (!ean || !Number.isFinite(observedAt.getTime()) || observedAt > now || businessDay.format(observedAt) !== businessDay.format(now) ||
    !Number.isSafeInteger(input.displayPriceCents) || input.displayPriceCents < 1 || input.displayPriceCents > 100_000_000 || !/^[a-f0-9]{64}$/.test(input.evidenceDigest)) {
    throw new PaymentError("Confira a identidade, o horário e o preço exibido pela ANB.", 422);
  }
  const stockQuantity = options.syncAvailability ? input.stockQuantity : undefined;
  if (stockQuantity !== undefined && (!Number.isSafeInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 2_147_483_647)) {
    throw new PaymentError("Confira a quantidade de estoque observada na ANB.", 422);
  }
  if (options.apply && stockQuantity === undefined) await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${input.productId} FOR UPDATE`;
  const product = await readProduct(tx, input.productId, ean, options.apply === true && stockQuantity !== undefined);
  const identity = { productId: product.id, eanNormalized: ean, observedAt, supplier: "ANB" as const };
  const existing = await tx.supplierQuoteObservation.findUnique({ where: { productId_supplier_eanNormalized_observedAt: identity } });
  if (existing) {
    if (existing.status !== "DISPLAY_PRICE_ONLY" || existing.displayPriceCents !== input.displayPriceCents || existing.evidenceDigest !== input.evidenceDigest ||
      (existing.stockQuantity ?? undefined) !== stockQuantity) {
      throw new PaymentError("Já existe uma observação diferente nesse horário para esta apresentação.", 409);
    }
    return { status: "ALREADY_RECORDED" as const };
  }
  const status = "DISPLAY_PRICE_ONLY" as const;
  if (options.apply) {
    await tx.supplierQuoteObservation.create({ data: {
      ...identity, status, displayPriceCents: input.displayPriceCents, evidenceDigest: input.evidenceDigest, stockQuantity,
    } });
    if (stockQuantity !== undefined) await syncConfirmedStock(tx, product, identity, stockQuantity);
  }
  return { status };
}

export async function recordSupplierAbsence(tx: Prisma.TransactionClient, input: {
  productId: string; eanNormalized: string; supplier: SupplierCode; observedAt: string; reason: string;
}, options: { apply?: boolean; syncAvailability?: boolean; expectedOffer?: { id: string; revision: number } } = {}) {
  const ean = normalizeGtin(input.eanNormalized);
  const observedAt = new Date(input.observedAt);
  const age = Date.now() - observedAt.getTime();
  if (!ean || !Number.isFinite(age) || age < 0 || age >= 300_000) throw new PaymentError("Observe novamente a disponibilidade no fornecedor.", 422);
  const product = await readProduct(tx, input.productId, ean, options.apply === true);
  // Manual absence must actually pause the selected offer, never acknowledge a stale no-op.
  // Product and all its offers are already locked in the same order as quote confirmation.
  if (options.expectedOffer) {
    const lockedAge = Date.now() - observedAt.getTime();
    if (lockedAge < 0 || lockedAge >= 300_000) throw new PaymentError("Observe novamente a disponibilidade no fornecedor.", 422);
    if (!SupplierIncreaseReasonSchema.safeParse(input.reason).success) throw new PaymentError("Informe uma justificativa de 10 a 300 caracteres, sem caracteres de controle.", 422);
    const offer = product.supplierOffers.find(row => row.id === options.expectedOffer!.id && row.supplier === input.supplier && row.eanNormalized === ean);
    if (!offer || offer.revision !== options.expectedOffer.revision || product.status !== "ACTIVE" || !offer.available) {
      throw new PaymentError("A oferta ou o produto mudou. Recarregue as ofertas.", 409);
    }
    if (offer.stockQuantity === 0) throw new PaymentError("A disponibilidade desta oferta já está zerada. Recarregue as ofertas.", 409);
    const identity = { productId: product.id, supplier: input.supplier, eanNormalized: ean, observedAt };
    if (observedAt <= offer.observedAt || await newerStockObservation(tx, identity) ||
      await tx.supplierQuoteObservation.findUnique({ where: { productId_supplier_eanNormalized_observedAt: identity } })) {
      throw new PaymentError("Uma conferência igual ou mais recente já foi salva. Observe novamente e recarregue as ofertas.", 409);
    }
  }
  const basis = resolveSupplierOffer({ ...product, supplierDemandAllowed: true })?.pricingBaseCents ?? readSupplierPricingBasis(product.supplierPricingBasis, ean);
  const result = { status: "UNAVAILABLE", basisBeforeCents: basis, basisAfterCents: basis };
  if (options.apply) {
    const identity = { productId: product.id, supplier: input.supplier, eanNormalized: ean, observedAt };
    await recordObservation(tx, identity, { ...result, unitCostCents: null, stockQuantity: options.syncAvailability ? 0 : null, promotion: false });
    if (options.syncAvailability) await syncConfirmedStock(tx, product, identity, 0);
  }
  return result;
}

export async function recordSupplierQuote(tx: Prisma.TransactionClient, input: SupplierQuoteInput, options: {
  apply?: boolean; confirmIncrease?: boolean; manual?: boolean; replenishAllocation?: boolean; increaseReason?: string;
} = {}) {
  const reason = options.increaseReason === undefined ? undefined : SupplierIncreaseReasonSchema.safeParse(options.increaseReason);
  if (reason && !reason.success) throw new PaymentError("Informe uma justificativa de 10 a 300 caracteres, sem caracteres de controle.", 422);
  const increaseReason = reason?.success ? reason.data : undefined;
  const parsed = SupplierCatalogOfferSchema.safeParse(input);
  if (!parsed.success || !parsed.data.eanNormalized) throw new PaymentError("Revise EAN, custo e validade da conferência.", 422);
  const { replenishAllocation: _replenish, eanNormalized: ean, ...fields } = parsed.data;
  void _replenish;
  const product = await readProduct(tx, fields.productId, ean, options.apply === true);
  const now = Date.now();
  const observedAt = new Date(fields.observedAt);
  const validUntil = new Date(fields.validUntil);
  if (observedAt.getTime() > now || validUntil.getTime() <= now) throw new PaymentError("Informe uma conferência realizada e ainda válida.", 422);
  if (product.requiresPrescription && fields.retailCeilingCents === null) throw new PaymentError("Informe o teto CMED conferido para esta apresentação.", 422);

  const previous = product.supplierOffers.find(offer => offer.supplier === fields.supplier);
  const data = { ...fields, eanNormalized: ean, observedAt, validUntil };
  const promotion = input.evidence === "PROMOTION";
  const evidenceDigest = createHash("sha256").update(JSON.stringify([
    fields.externalCode, fields.available, fields.unitCostCents, fields.stockQuantity, fields.substitutionTaxCents,
    fields.retailCeilingCents, fields.allocationQuantity, fields.commercialCondition ?? null, fields.sourceUrl ?? null,
    validUntil.toISOString(), promotion, options.replenishAllocation === true,
  ])).digest("hex");
  const candidate = { ...data, id: previous?.id ?? "candidate", reservedQuantity: previous?.reservedQuantity ?? 0, committedQuantity: previous?.committedQuantity ?? 0 };
  // Keep the prior pricing reference while a confirmed zero pauses purchases.
  const previousPricingOffers = product.supplierOffers.map(offer => offer.stockQuantity === 0 ? { ...offer, stockQuantity: null } : offer);
  const existingTerms = resolveSupplierOffer({ ...product, supplierDemandAllowed: true, supplierOffers: previousPricingOffers }, 1, now);
  const before = existingTerms?.pricingBaseCents ?? readSupplierPricingBasis(product.supplierPricingBasis, ean);
  const comparedCost = previous?.available && previous.eanNormalized === ean ? previous.unitCostCents : before;
  const supplierOffers = [...product.supplierOffers.filter(row => row !== previous), candidate];
  const productWithCandidate = { ...product, shippingProfile: null, supplierDemandAllowed: true, supplierOffers };
  const next = resolveSupplierOffer(productWithCandidate, 1, now);
  const ownTerms = resolveSupplierObservationOffer({ ...productWithCandidate, supplierOffers: [candidate] }, 1, now);
  const after = isPurchaseSupplier(fields.supplier) && fields.available && next ? Math.max(before ?? 0, next.pricingBaseCents) : before;
  const approvedFloor = readApprovedCheapItemFloor(product.supplierPricingBasis, ean);
  const newBasis = after ? { ean, unitCostCents: after,
    ...(approvedFloor !== null ? { cheapItemFloor: { version: 1, unitPriceCents: approvedFloor } } : {}) } : null;
  const unusualIncrease = (comparedCost !== null && isUnusualSupplierIncrease(comparedCost, fields.unitCostCents)) ||
    (before !== null && after !== null && isUnusualSupplierIncrease(before, after));
  const confirmedIncrease = options.manual === true && options.confirmIncrease === true && increaseReason !== undefined;

  let status = fields.available && before !== null && fields.unitCostCents < before
    ? (fields.unitCostCents * 100 >= before * 85 ? "DROP_WITHIN_TOLERANCE" : "DROP_BASE_KEPT") : "APPLIED";
  if (previous && observedAt < previous.observedAt) status = "OLDER_OBSERVATION";
  else if ((!fields.available || fields.stockQuantity === 0) && !options.manual) status = "UNAVAILABLE";
  else if (promotion) status = "PROMOTION_RECORDED";
  else if (fields.available && !ownTerms) status = "INELIGIBLE";
  else if (fields.available && unusualIncrease && !confirmedIncrease) status = "SPIKE_REVIEW";
  else if (ownTerms && newBasis && !resolveSupplierObservationOffer({ ...productWithCandidate, supplierPricingBasis: newBasis, supplierOffers: [candidate] }, 1, now)) status = "INELIGIBLE";
  else if (previous && (previous.eanNormalized !== ean || previous.externalCode !== fields.externalCode) && await tx.orderItem.findFirst({
    where: { supplierOfferId: previous.id, order: { status: { notIn: ["COMPLETED", "CANCELED"] } } }, select: { id: true },
  })) status = "OPEN_ORDER";
  else if (await tx.supplierInventoryReservation.findFirst({ where: { status: "ACTIVE", offer: { productId: product.id } }, select: { id: true } })) status = "ACTIVE_RESERVATION";
  else if (!fields.available) status = "WITHDRAWN";

  const canPublish = ["APPLIED", "DROP_WITHIN_TOLERANCE", "DROP_BASE_KEPT", "WITHDRAWN"].includes(status);
  const result = { status, basisBeforeCents: before, basisAfterCents: canPublish ? after : before };
  if (!options.apply) return { ...result, offer: null };

  const identity = { productId: product.id, supplier: fields.supplier, eanNormalized: ean, observedAt };
  // Approval can follow a pending observation with the exact same immutable quote facts.
  // Once applied, its stored reason cannot be replaced by a retry.
  const existing = await recordObservation(tx, identity, { ...result, validUntil, stockQuantity: fields.stockQuantity, unitCostCents: fields.unitCostCents, promotion, evidenceDigest }, increaseReason);
  if (previous && previous.observedAt.getTime() === observedAt.getTime()) {
    return { status: existing.status, basisBeforeCents: existing.basisBeforeCents, basisAfterCents: existing.basisAfterCents, offer: null };
  }
  if (!canPublish) return { ...result, offer: null };

  const newerAvailability = previous?.eanNormalized === ean ? await newerStockObservation(tx, identity) : null;
  const offer = await tx.supplierCatalogOffer.upsert({
    where: { productId_supplier: { productId: product.id, supplier: fields.supplier } },
    create: data,
    update: { ...data, ...(newerAvailability ? { stockQuantity: previous?.stockQuantity } : {}),
      ...(options.replenishAllocation ? { committedQuantity: 0 } : {}), revision: { increment: 1 } },
  });
  if (isPurchaseSupplier(fields.supplier) && newBasis && readSupplierPricingBasis(product.supplierPricingBasis, ean) !== after) {
    await tx.product.update({ where: { id: product.id }, data: { supplierPricingBasis: newBasis } });
  }
  await tx.supplierQuoteObservation.update({ where: { id: existing.id }, data: { ...result,
    increaseReason: fields.available && unusualIncrease && confirmedIncrease ? increaseReason : null,
  } });
  return { ...result, offer, previousCommittedQuantity: previous?.committedQuantity ?? 0 };
}
