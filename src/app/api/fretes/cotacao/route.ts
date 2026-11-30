import { after, NextResponse } from "next/server";
import { acceptsCheckoutQuoteMetrics, checkoutQuoteMetricDay, recordCheckoutQuoteMetric, type CheckoutQuoteResult } from "@/features/analytics/checkout-shipping-metrics";
import { quoteCart } from "@/features/shipping/service";
import { quoteRequestSchema, ShippingError } from "@/features/shipping/schema";
import { limitShippingRequest, noStore, shippingBody, shippingFailure } from "@/features/shipping/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
let metricWritePending = false;

export async function POST(request: Request) {
  let metricDay: Date | undefined;
  let metricResult: CheckoutQuoteResult = "ERROR";
  try {
    limitShippingRequest(request);
    const parsed = quoteRequestSchema.safeParse(await shippingBody(request));
    if (!parsed.success) throw new ShippingError("Confira o CEP e os itens do carrinho.");
    if (request.headers.get("X-Wimifarma-Shipping-Benefit") !== "1") throw new ShippingError("As condições de frete mudaram. Atualize a página para consultar novamente.", 409);
    if (acceptsCheckoutQuoteMetrics(request.headers)) metricDay = checkoutQuoteMetricDay();
    const options = await quoteCart(parsed.data.postalCode, parsed.data.items, parsed.data.discountCents ?? 0);
    const response = NextResponse.json({ data: options }, { headers: noStore });
    metricResult = options.length ? "WITH_OPTIONS" : "NO_OPTIONS";
    return response;
  } catch (error) { return shippingFailure(error); }
  finally {
    if (metricDay && !metricWritePending) {
      const day = metricDay, result = metricResult;
      metricWritePending = true;
      try {
        after(async () => {
          try {
            const { getPrisma } = await import("@/lib/prisma");
            await recordCheckoutQuoteMetric(getPrisma(), day, result);
          }
          catch { console.warn("[analytics] Checkout quote metric unavailable"); }
          finally { metricWritePending = false; }
        });
      } catch {
        metricWritePending = false;
        console.warn("[analytics] Checkout quote metric scheduling unavailable");
      }
    }
  }
}
