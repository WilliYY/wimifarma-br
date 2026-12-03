import type { Prisma } from "@/generated/prisma/client";
import { normalizeGtin, resolveSupplierOffer, type CommerceProduct } from "@/features/supplier-catalog/commerce";
import { CHEAP_ITEM_MAX_BASIS_CENTS, CHEAP_ITEM_MIN_MARKUP_CENTS, isCheapItemFloorEligibleClassification, readApprovedCheapItemFloor } from "@/features/supplier-catalog/quote-policy";
import { classificationIsConsistent, type QuickProductUpdate } from "./catalog-operations";
import { lockProductCatalog, ProductMutationError } from "./mutations";
import { validatePhotoPublication } from "./photo-publication-policy";

/** Product row is locked by caller, also serializing checkout creation. */
export async function validateSupplierMarkupChange(tx: Prisma.TransactionClient, current: CommerceProduct & { id: string }, requested?: number) {
  if (requested === undefined || requested === (current.supplierMarkupBps ?? 6000)) return;
  if (await tx.orderItem.findFirst({ where: { productId: current.id, order: { status: { notIn: ["COMPLETED", "CANCELED"] } } }, select: { id: true } })) {
    throw new ProductMutationError("Conclua ou cancele os pedidos em aberto deste produto antes de alterar o acréscimo.", 409);
  }
  if (current.inventorySource === "DISTRIBUTOR" && resolveSupplierOffer({ ...current, supplierDemandAllowed: true }) && !resolveSupplierOffer({ ...current, supplierDemandAllowed: true, supplierMarkupBps: requested })) {
    throw new ProductMutationError("Este acréscimo ultrapassa o teto de venda conferido. Reduza o percentual.");
  }
}

async function assertNoFloorOrders(tx: Prisma.TransactionClient, productId: string) {
  if (await tx.orderItem.findFirst({ where: { productId, order: { status: { notIn: ["COMPLETED", "CANCELED"] } } }, select: { id: true } })
    || await tx.supplierInventoryReservation.findFirst({ where: { status: "ACTIVE", offer: { productId } }, select: { id: true } })) {
    throw new ProductMutationError("Conclua os pedidos e reservas em aberto antes de alterar o preço.", 409);
  }
}

/** The caller holds the product lock. A change to its identity can invalidate an approved floor. */
export async function validateApprovedCheapItemFloorChange(
  tx: Prisma.TransactionClient,
  current: CommerceProduct & { id: string },
  details: Partial<Pick<CommerceProduct, "ean" | "eanNormalized" | "inventorySource" | "catalogClassification" | "requiresPrescription" | "isPopularPharmacy" | "prescriptionType">>,
) {
  const ean = normalizeGtin(current.eanNormalized ?? current.ean);
  if (current.inventorySource !== "DISTRIBUTOR" || !ean || readApprovedCheapItemFloor(current.supplierPricingBasis, ean) === null) return;
  const now = Date.now();
  const before = resolveSupplierOffer({ ...current, supplierDemandAllowed: true }, 1, now);
  if (!before?.approvedCheapItemFloorCents) return;
  const candidate = { ...current, ...details, supplierDemandAllowed: true };
  const after = candidate.inventorySource === "DISTRIBUTOR" ? resolveSupplierOffer(candidate, 1, now) : null;
  if (after?.id !== before.id || after.unitPriceCents !== before.unitPriceCents) await assertNoFloorOrders(tx, current.id);
}

async function approveCheapItemFloor(
  tx: Prisma.TransactionClient,
  product: CommerceProduct & { id: string; status: string; updatedAt: Date },
  review: NonNullable<QuickProductUpdate["cheapItemFloorReview"]>,
  actorId: string,
) {
  if (product.status !== "ACTIVE" || product.inventorySource !== "DISTRIBUTOR" || product.requiresPrescription
    || product.isPopularPharmacy || (product.prescriptionType && product.prescriptionType !== "UNREVIEWED")
    || !isCheapItemFloorEligibleClassification(product.catalogClassification)) {
    throw new ProductMutationError("O piso é restrito a produtos ativos de distribuidora com classificação não medicamentosa conferida.");
  }
  const ean = normalizeGtin(product.eanNormalized ?? product.ean);
  if (!ean || normalizeGtin(review.ean) !== ean) {
    throw new ProductMutationError("O EAN do concorrente precisa ser o mesmo da apresentação vendida.");
  }
  const now = Date.now();
  const comparedAt = Date.parse(review.competitorObservedAt);
  if (comparedAt < now - 86_400_000 || comparedAt > now + 60_000) {
    throw new ProductMutationError("Confira o preço unitário do concorrente nas últimas 24 horas.");
  }

  const current = resolveSupplierOffer({ ...product, supplierDemandAllowed: true }, 1, now);
  const confirmed = current && current.stockQuantity !== null && current.stockQuantity > 0
    ? resolveSupplierOffer({ ...product, supplierDemandAllowed: false, supplierOffers: [current] }, 1, now) : null;
  if (!confirmed || confirmed.supplier !== review.supplier || confirmed.unitCostCents !== review.supplierUnitCostCents
    || new Date(confirmed.observedAt).getTime() !== Date.parse(review.supplierObservedAt)) {
    throw new ProductMutationError("Confirme a oferta vigente da distribuidora, o custo unitário e o saldo antes de aplicar o piso.", 409);
  }
  if (confirmed.pricingBaseCents > CHEAP_ITEM_MAX_BASIS_CENTS) {
    throw new ProductMutationError("A base de custo deste produto ultrapassa R$ 5,00.");
  }
  const floorPriceCents = confirmed.pricingBaseCents + CHEAP_ITEM_MIN_MARKUP_CENTS;
  if (confirmed.unitPriceCents >= floorPriceCents) {
    return { id: product.id, updatedAt: product.updatedAt.toISOString() };
  }
  if (floorPriceCents > review.competitorUnitPriceCents) {
    throw new ProductMutationError("O piso calculado supera o preço unitário conferido na concorrência. Revise o custo deste item.");
  }
  if (confirmed.retailCeilingCents != null && floorPriceCents > confirmed.retailCeilingCents) {
    throw new ProductMutationError("O piso calculado supera o teto de venda cadastrado.");
  }
  await assertNoFloorOrders(tx, product.id);

  const pricingBasis = { ean, unitCostCents: confirmed.pricingBaseCents, cheapItemFloor: { version: 1, unitPriceCents: floorPriceCents } };
  const saved = await tx.product.update({ where: { id: product.id }, data: { supplierPricingBasis: pricingBasis } });
  await tx.auditLog.create({ data: { action: "CHEAP_ITEM_FLOOR_APPROVED", entity: "Product", entityId: product.id, userId: actorId, metadata: {
    ean, supplier: confirmed.supplier, supplierOfferId: confirmed.id, supplierCostCents: confirmed.unitCostCents,
    supplierObservedAt: new Date(confirmed.observedAt).toISOString(), supplierValidUntil: new Date(confirmed.validUntil).toISOString(),
    competitorUrl: review.competitorUrl, competitorUnitPriceCents: review.competitorUnitPriceCents,
    competitorObservedAt: new Date(comparedAt).toISOString(), pricingBaseCents: confirmed.pricingBaseCents,
    previousFloorCents: readApprovedCheapItemFloor(product.supplierPricingBasis, ean), previousPriceCents: confirmed.unitPriceCents,
    floorPriceCents,
  } } });
  return { id: saved.id, updatedAt: saved.updatedAt.toISOString() };
}

export async function updateCatalogOperations(tx: Prisma.TransactionClient, id: string, input: QuickProductUpdate, actorId: string) {
  await lockProductCatalog(tx);
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actorId} FOR SHARE`;
  const actor = await tx.user.findFirst({ where: { id: actorId, role: "ADMIN", isActive: true }, select: { id: true } });
  if (!actor) throw new ProductMutationError("Acesso administrativo alterado.", 403);
  await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${id} FOR UPDATE`;
  const current = await tx.product.findUnique({ where: { id, deletedAt: null }, include: { supplierOffers: true } });
  if (!current) throw new ProductMutationError("Produto não encontrado.", 404);
  if (current.updatedAt.toISOString() !== input.expectedUpdatedAt) throw new ProductMutationError("O produto mudou. Atualize a lista e revise o ajuste.", 409);
  if (input.cheapItemFloorReview) return approveCheapItemFloor(tx, current, input.cheapItemFloorReview, actorId);
  if (input.catalogClassification && !classificationIsConsistent(input.catalogClassification, current)) {
    throw new ProductMutationError("Classificação incompatível com o cadastro de receita. MIP/OTC não pode remover uma exigência de receita.");
  }
  const distributor = current.inventorySource === "DISTRIBUTOR";
  if (distributor && (input.price !== undefined || input.promotionalPrice !== undefined)) throw new ProductMutationError("No distribuidor, ajuste o acréscimo sobre o custo; o preço é calculado automaticamente.");
  if (!distributor && input.supplierMarkupBps !== undefined) throw new ProductMutationError("O acréscimo de distribuidor não altera preços do estoque da farmácia.");
  const price = input.price ?? Number(current.price);
  const promo = input.promotionalPrice === undefined ? current.promotionalPrice === null ? null : Number(current.promotionalPrice) : input.promotionalPrice;
  if (promo !== null && promo > price) throw new ProductMutationError("O preço promocional não pode superar o preço normal.");
  await validateSupplierMarkupChange(tx, current, input.supplierMarkupBps);
  if (input.catalogClassification) await validateApprovedCheapItemFloorChange(tx, current, { catalogClassification: input.catalogClassification });
  await validatePhotoPublication(tx, current, { ...current, catalogClassification: input.catalogClassification ?? current.catalogClassification });
  const saved = await tx.product.update({ where: { id }, data: {
    catalogClassification: input.catalogClassification,
    supplierMarkupBps: input.supplierMarkupBps,
    price: input.price?.toFixed(2),
    promotionalPrice: input.promotionalPrice === undefined ? undefined : input.promotionalPrice?.toFixed(2) ?? null,
  } });
  await tx.auditLog.create({ data: { action: "PRODUCT_OPERATIONS_UPDATED", entity: "Product", entityId: id, userId: actor.id, metadata: {
    before: { classification: current.catalogClassification, supplierMarkupBps: current.supplierMarkupBps, price: current.price.toString(), promotionalPrice: current.promotionalPrice?.toString() ?? null },
    after: { classification: saved.catalogClassification, supplierMarkupBps: saved.supplierMarkupBps, price: saved.price.toString(), promotionalPrice: saved.promotionalPrice?.toString() ?? null },
  } } });
  return { id: saved.id, updatedAt: saved.updatedAt.toISOString() };
}
