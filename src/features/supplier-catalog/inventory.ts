import type { Prisma } from "@/generated/prisma/client";
import { PaymentError } from "@/features/payments/schema";
import { resolveReservedSupplierPaymentOffer, resolveSupplierOffer } from "./commerce";
import { requiresCurrentAnbOffer } from "@/features/products/pickup-only";

type Item = { id: string; productId: string | null; supplierOfferId?: string | null; supplierDemandAllowed?: boolean; quantity: number; unitPriceCents: number };
type PricingProduct = { shippingProfile?: unknown; ean?: string | null; eanNormalized?: string | null; requiresPrescription?: boolean; supplierMarkupBps?: number; supplierPricingBasis?: unknown; catalogClassification?: unknown };

/** Physical rows first by product, then distributor rows by offer: identical global lock order. */
export function comparePaymentInventoryItems(a: Item & { inventorySource?: string }, b: Item & { inventorySource?: string }) {
  const aExternal = a.inventorySource === "DISTRIBUTOR";
  const bExternal = b.inventorySource === "DISTRIBUTOR";
  if (aExternal !== bExternal) return aExternal ? 1 : -1;
  return (aExternal ? a.supplierOfferId ?? "" : a.productId ?? "").localeCompare(bExternal ? b.supplierOfferId ?? "" : b.productId ?? "");
}

async function lockOffer(tx: Prisma.TransactionClient, offerId: string) {
  await tx.$queryRaw`SELECT id FROM "SupplierCatalogOffer" WHERE id = ${offerId} FOR UPDATE`;
  return tx.supplierCatalogOffer.findUnique({ where: { id: offerId } });
}

/** A reservation is our order allocation, never a supplier's inventory reservation. */
export async function reserveSupplierInventory(tx: Prisma.TransactionClient, item: Item, product?: PricingProduct) {
  if (!item.supplierOfferId) throw new PaymentError("A oferta do distribuidor precisa ser conferida.", 409);
  const offer = await lockOffer(tx, item.supplierOfferId);
  const previous = await tx.supplierInventoryReservation.findUnique({ where: { orderItemId: item.id } });
  if (previous) {
    if (previous.status !== "ACTIVE" || previous.offerId !== item.supplierOfferId || previous.quantity !== item.quantity) throw new PaymentError("A reserva deste item mudou.", 409);
    return;
  }
  const selected = offer && offer.productId === item.productId ? resolveSupplierOffer({ eanNormalized: offer.eanNormalized, ...product, supplierDemandAllowed: item.supplierDemandAllowed === true, supplierOffers: [offer] }, item.quantity) : null;
  if (!selected || selected.unitPriceCents !== item.unitPriceCents) throw new PaymentError("A oferta do distribuidor mudou. Revise o carrinho.", 409);
  await tx.supplierCatalogOffer.update({ where: { id: offer!.id }, data: { reservedQuantity: { increment: item.quantity } } });
  await tx.supplierInventoryReservation.create({ data: { orderItemId: item.id, offerId: offer!.id, quantity: item.quantity, unitCostCents: offer!.unitCostCents, status: "ACTIVE" } });
}

export async function validateUnreservedPickupOffer(tx: Prisma.TransactionClient, item: Item, product: PricingProduct | undefined, allowZeroStock: boolean) {
  if (!item.supplierOfferId) throw new PaymentError("Oferta do distribuidor ausente.", 409);
  const offer = await lockOffer(tx, item.supplierOfferId);
  const selected = offer && offer.productId === item.productId ? resolveSupplierOffer({
    eanNormalized: offer.eanNormalized, ...product, supplierDemandAllowed: true, supplierOffers: [offer],
  }, item.quantity, Date.now(), { allowZeroStockForPickupConfirmation: allowZeroStock }) : null;
  if (!selected || selected.unitPriceCents !== item.unitPriceCents) throw new PaymentError("A oferta do distribuidor mudou. Revise o carrinho.", 409);
}

export async function validateSupplierPayment(tx: Prisma.TransactionClient, item: Item, product?: PricingProduct) {
  if (!item.supplierOfferId) throw new PaymentError("Oferta do distribuidor ausente.", 409);
  const offer = await lockOffer(tx, item.supplierOfferId);
  const reservation = await tx.supplierInventoryReservation.findUnique({ where: { orderItemId: item.id } });
  if (!offer || offer.productId !== item.productId || !reservation || reservation.status !== "ACTIVE" || reservation.offerId !== offer.id || reservation.quantity !== item.quantity) throw new PaymentError("Reserva do distribuidor indisponível. Revise o pedido.", 409);
  if (requiresCurrentAnbOffer(product?.shippingProfile) && (item.supplierDemandAllowed === true ||
    !Number.isSafeInteger(offer.reservedQuantity) || offer.reservedQuantity < reservation.quantity ||
    (reservation.releasedQuantity ?? 0) !== 0)) {
    throw new PaymentError("Reserva de retirada exclusiva alterada. Refaça o checkout.", 409);
  }
  // Add only this order's allocation back for validation; other orders remain counted.
  const selected = resolveReservedSupplierPaymentOffer({ eanNormalized: offer.eanNormalized, ...product, supplierDemandAllowed: item.supplierDemandAllowed === true, supplierOffers: [{ ...offer, reservedQuantity: offer.reservedQuantity - reservation.quantity }] }, offer.id, item.quantity);
  if (!selected || selected.unitPriceCents !== item.unitPriceCents || reservation.unitCostCents !== offer.unitCostCents) throw new PaymentError("Preço ou disponibilidade do distribuidor mudou. Revise o pedido antes de pagar.", 409);
  const offers = await tx.supplierCatalogOffer.findMany({ where: { productId: item.productId! } });
  const best = resolveReservedSupplierPaymentOffer({ ...(product ?? { eanNormalized: offer.eanNormalized }), supplierDemandAllowed: item.supplierDemandAllowed === true, supplierOffers: offers.map(row => row.id === offer.id ? { ...row, reservedQuantity: row.reservedQuantity - reservation.quantity } : row) }, offer.id, item.quantity);
  if (!best || best.unitPriceCents !== item.unitPriceCents) throw new PaymentError("Há uma nova condição para este produto. Cancele o pedido e atualize o carrinho antes de pagar.", 409);
}

export async function settleSupplierOrder(tx: Prisma.TransactionClient, orderId: string, status: string, paymentStatus: string) {
  const canceled = status === "CANCELED" || ["CANCELED", "REFUNDED"].includes(paymentStatus);
  if (!canceled && paymentStatus !== "PAID") return;
  const rows = await tx.supplierInventoryReservation.findMany({ where: { orderItem: { orderId } }, orderBy: [{ offerId: "asc" }, { orderItemId: "asc" }] });
  for (const row of rows) {
    const offer = await lockOffer(tx, row.offerId);
    const current = await tx.supplierInventoryReservation.findUnique({ where: { orderItemId: row.orderItemId } });
    if (!offer || current?.status !== "ACTIVE") continue;
    const remaining = current.quantity - (current.releasedQuantity ?? 0);
    if (remaining < 0 || offer.reservedQuantity < remaining) throw new PaymentError("A reserva do distribuidor precisa de revisão.", 409);
    await tx.supplierCatalogOffer.update({ where: { id: row.offerId }, data: { reservedQuantity: { decrement: remaining }, ...(!canceled ? { committedQuantity: { increment: remaining } } : {}) } });
    await tx.supplierInventoryReservation.update({ where: { orderItemId: row.orderItemId }, data: { status: canceled ? "RELEASED" : "CONSUMED" } });
  }
}

/** Caller holds the order lock and makes each shortage acceptance idempotent. */
export async function releaseSupplierShortage(tx: Prisma.TransactionClient, orderItemId: string, quantity: number) {
  const row = await tx.supplierInventoryReservation.findUnique({ where: { orderItemId } });
  if (!row) throw new PaymentError("Reserva do distribuidor ausente.", 409);
  const offer = await lockOffer(tx, row.offerId);
  const current = await tx.supplierInventoryReservation.findUnique({ where: { orderItemId } });
  if (!offer || !current || !["ACTIVE", "CONSUMED"].includes(current.status) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > current.quantity - (current.releasedQuantity ?? 0)) throw new PaymentError("A reserva do distribuidor precisa de revisão.", 409);
  const field = current.status === "ACTIVE" ? "reservedQuantity" : "committedQuantity";
  if (offer[field] < quantity) throw new PaymentError("A reserva do distribuidor precisa de revisão.", 409);
  await tx.supplierCatalogOffer.update({ where: { id: offer.id }, data: { [field]: { decrement: quantity } } });
  await tx.supplierInventoryReservation.update({ where: { orderItemId }, data: { releasedQuantity: { increment: quantity } } });
}
