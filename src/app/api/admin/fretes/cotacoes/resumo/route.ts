import { NextResponse } from "next/server";
import { getCheckoutQuoteSummary, parseCheckoutQuoteSummaryDays } from "@/features/analytics/checkout-shipping-metrics";
import { adminRoutePermissions, requireApiRole } from "@/features/auth/permissions";
import { getPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const guard = await requireApiRole(adminRoutePermissions["/admin/fretes"]);
  if (guard.response) {
    guard.response.headers.set("Cache-Control", headers["Cache-Control"]);
    return guard.response;
  }
  let days: number;
  try { days = parseCheckoutQuoteSummaryDays(new URL(request.url).searchParams); }
  catch { return NextResponse.json({ error: "Informe um período de 1 a 31 dias." }, { status: 422, headers }); }
  try {
    return NextResponse.json({ data: await getCheckoutQuoteSummary(getPrisma(), days) }, { headers });
  } catch {
    return NextResponse.json({ error: "Resumo de cotações indisponível." }, { status: 503, headers });
  }
}
