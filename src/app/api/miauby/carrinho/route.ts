import { NextRequest, NextResponse } from "next/server";
import { LOCATION_COOKIE, readCartLocationGrant, readLocationId } from "@/features/analytics/visitor-location";
import { classificationIsConsistent, readClassification } from "@/features/products/catalog-operations";
import { supplierOfferInclude, toSaleProduct } from "@/features/supplier-catalog/commerce";
import { limitPaymentRequest, paymentJson, paymentHeaders, paymentFailure } from "@/features/payments/http";
import { PaymentError } from "@/features/payments/schema";
import { CART_ALERT_WINDOW_MS, cartClearedBeforeSend, cartEventKey, cartRequestSchema, commerceMoney, createCartIdentity, formatCommerceItems, readCartIdentity, unattemptedClearedCart } from "@/features/miauby/commerce-rules";
import { moneyToCents } from "@/features/orders/checkout";
import { getPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const miaubyCartCookie = "wimi-miauby-cart";
export async function POST(request: NextRequest) {
  try {
    const parsed = cartRequestSchema.safeParse(await paymentJson(request));
    if (!parsed.success) throw new PaymentError("Carrinho inválido.", 422);
    // Clearing a cart must not compete with creation limits and leave a stale alert queued.
    limitPaymentRequest(request, parsed.data.items.length ? "miauby-cart" : "miauby-cart-clear", parsed.data.items.length ? 6 : 20);
    const db = getPrisma();
    const config = await db.miaubyConfig.findUnique({ where: { id: "commerce" } });
    const response = NextResponse.json({ ok: true }, { headers: paymentHeaders });
    if (!config?.enabled || !config.cartAlerts || !process.env.AUTH_SECRET) return response;
    let token = request.cookies.get(miaubyCartCookie)?.value;
    let sessionId = readCartIdentity(token, process.env.AUTH_SECRET);
    if (!parsed.data.items.length) {
      if (sessionId) await db.miaubyEvent.updateMany({ where: { type: "cart", sessionId, status: "PENDING" }, data: { status: "FAILED", locationAlertGrant: null, lastError: cartClearedBeforeSend } });
      return response;
    }
    if (!sessionId) { token = createCartIdentity(process.env.AUTH_SECRET); sessionId = readCartIdentity(token, process.env.AUTH_SECRET)!; }
    const rows = await db.product.findMany({ where: { id: { in: parsed.data.items.map(item => item.productId) }, status: "ACTIVE", prescriptionType: { not: "CONTROLLED" }, OR: [{ requiresPrescription: false }, { prescriptionType: "ORDINARY" }], isPopularPharmacy: false }, select: { ...supplierOfferInclude, ean: true, brand: true, activeIngredients: true, inventorySource: true, id: true, name: true, price: true, promotionalPrice: true, stock: true, requiresPrescription: true, prescriptionType: true, isPopularPharmacy: true, cmedReference: true } });
    const products = rows.map(p => toSaleProduct(p));
    const items = parsed.data.items.map(item => ({ ...item, product: products.find(product => product.id === item.productId) }));
    if (items.some(item => !item.product || item.quantity > item.product.stock)) throw new PaymentError("Carrinho indisponível.", 409);
    const total = items.reduce((sum, item) => sum + moneyToCents((item.product!.promotionalPrice ?? item.product!.price).toString()) * item.quantity, 0);
    const locationId = readLocationId(request.cookies.get(LOCATION_COOKIE)?.value, process.env.AUTH_SECRET);
    const canAddLocation = locationId && rows.length > 0 && rows.every(product => {
      const classification = readClassification(product.catalogClassification);
      return (classification.kind === "HYGIENE" || classification.kind === "PERFUMERY") &&
        classificationIsConsistent(classification, product) && !product.activeIngredients.length && !product.cmedReference;
    });
    const locationAlertGrant = locationId && canAddLocation
      ? await readCartLocationGrant(db, locationId).catch(() => {
        console.warn("MIAUBY_CART_LOCATION_LOOKUP_FAILED");
        return null;
      }) : null;
    const text = `Miauby · Wimifarma\nCarrinho com produtos — ainda não é pedido ou compra.\nVisitante sem identificação neste aviso.\nSubtotal: ${commerceMoney(total)}\n${formatCommerceItems(items.map(item => ({ name: item.product!.name, quantity: item.quantity })))}`;
    const now = Date.now();
    const key = cartEventKey(sessionId, now);
    const previousKey = cartEventKey(sessionId, now - CART_ALERT_WINDOW_MS);
    const availableAt = new Date(now + 15_000);
    await db.$transaction(async tx => {
      await tx.miaubyEvent.upsert({ where: { key }, create: { key, type: "cart", sessionId, availableAt, text, locationAlertGrant }, update: {} });
      // A fresh snapshot can cross a window boundary while its predecessor is still waiting.
      await tx.miaubyEvent.updateMany({
        where: { key: previousKey, type: "cart", sessionId, status: "PENDING", attempts: 0, leaseExpiresAt: null, sentAt: null, messageId: null },
        data: { status: "FAILED", locationAlertGrant: null, lastError: "Aviso substituído pela atualização do carrinho." },
      });
      // Reuse the same window only before the first attempt. A checkout cancellation stays final.
      await tx.miaubyEvent.updateMany({
        where: {
          key, type: "cart", sessionId, attempts: 0, leaseExpiresAt: null, sentAt: null, messageId: null,
          OR: [{ status: "PENDING" }, unattemptedClearedCart],
        },
        data: { status: "PENDING", lastError: null, text, availableAt, locationAlertGrant },
      });
    });
    response.cookies.set(miaubyCartCookie, token!, { httpOnly: true, secure: new URL(process.env.AUTH_URL || request.url).protocol === "https:", sameSite: "lax", path: "/", maxAge: 86_400 });
    return response;
  } catch (error) { return paymentFailure(error); }
}
