import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { cleanVisitorLocation, LOCATION_COOKIE, LOCATION_MAX_AGE, readLocationId, signLocationId } from "@/features/analytics/visitor-location";
import { lookupPostalCode, PostalCodeError } from "@/features/orders/postal-code";
import { limitPaymentRequest } from "@/features/payments/http";
import { PaymentError } from "@/features/payments/schema";
import { readLimitedBody, RequestBodyError } from "@/lib/api";
import { getPrisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const permissionSchema = z.object({
  postalCode: z.string().trim().regex(/^\d{5}-?\d{3}$/).optional(),
  analytics: z.boolean(),
  cartAlert: z.boolean(),
}).strict().refine((p) => p.analytics || p.cartAlert);

function fail(error: unknown) {
  const status = error instanceof RequestBodyError || error instanceof PaymentError ? error.status
    : error instanceof PostalCodeError ? error.status : 503;
  const messages: Record<number, string> = {
    400: "Envie as suas escolhas e um CEP válido.",
    403: "Origem inválida.",
    404: "CEP não localizado.",
    409: "A preferência mudou em outra aba. Abra as preferências novamente para conferir.",
    413: "Solicitação muito grande.",
    415: "Envie a solicitação em JSON.",
    422: "Confira o CEP e selecione pelo menos uma opção.",
    429: "Aguarde um minuto antes de tentar novamente.",
  };
  return NextResponse.json({ error: messages[status] ?? "Não foi possível salvar a preferência agora." }, { status, headers });
}

function writeOptions(request: NextRequest) {
  const origin = new URL(process.env.AUTH_URL || request.url);
  if (request.headers.get("origin") !== origin.origin) throw new RequestBodyError("Origem inválida.", 403);
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("Segredo indisponível");
  return { secret, cookie: { httpOnly: true, secure: origin.protocol === "https:", sameSite: "lax" as const, path: "/" } };
}

export async function GET(request: NextRequest) {
  try {
    const id = readLocationId(request.cookies.get(LOCATION_COOKIE)?.value, process.env.AUTH_SECRET ?? "");
    const row = id && await getPrisma().visitorLocationPreference.findFirst({
      where: { id, expiresAt: { gt: new Date() } },
      select: { city: true, state: true, analytics: true, alertGrant: true },
    });
    const response = NextResponse.json({ data: row ? {
      city: row.city, state: row.state, analytics: row.analytics, cartAlert: Boolean(row.alertGrant),
    } : null }, { headers });
    if (id && !row) response.cookies.set(LOCATION_COOKIE, "", { maxAge: 0, path: "/" });
    return response;
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { secret, cookie } = writeOptions(request);
    limitPaymentRequest(request, "visitor-location", 8);
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
      throw new RequestBodyError("Envie JSON.", 415);
    }
    const bytes = await readLimitedBody(request, { maxBytes: 512, timeoutMs: 5_000 });
    let body: unknown;
    try { body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
    catch { throw new RequestBodyError("JSON inválido.", 400); }
    const parsed = permissionSchema.safeParse(body);
    if (!parsed.success) throw new RequestBodyError("Preferência inválida.", 422);
    const { postalCode, analytics, cartAlert } = parsed.data;
    const existingId = readLocationId(request.cookies.get(LOCATION_COOKIE)?.value, secret);
    const preferences = getPrisma().visitorLocationPreference;
    const existing = existingId ? await preferences.findUnique({ where: { id: existingId },
      select: { revision: true, city: true, state: true, expiresAt: true },
    }) : null;
    // Do not resurrect a preference deleted by a different tab using the previous cookie.
    if (existingId && !existing) throw new RequestBodyError("Preferência mudou.", 409);
    const found = postalCode ? await lookupPostalCode(postalCode.replace("-", "")) : existing;
    if (!found || (!postalCode && existing && existing.expiresAt <= new Date())) {
      throw new RequestBodyError("Informe o CEP.", 422);
    }
    const location = cleanVisitorLocation(found.city, found.state);
    if (!location) throw new PostalCodeError("Cidade indisponível.", 503);

    const id = existingId ?? randomUUID();
    const saved = {
      ...location, analytics, alertGrant: cartAlert ? randomUUID() : null,
      revision: randomUUID(),
      expiresAt: new Date(Date.now() + LOCATION_MAX_AGE * 1000),
    };
    if (existing) {
      const result = await preferences.updateMany({ where: { id, revision: existing.revision }, data: saved });
      if (result.count !== 1) return fail(new RequestBodyError("Preferência mudou.", 409));
    } else {
      await preferences.create({ data: { id, ...saved } });
    }
    const response = NextResponse.json({ data: { ...location, analytics, cartAlert } }, { headers });
    response.cookies.set(LOCATION_COOKIE, signLocationId(id, secret), { ...cookie, maxAge: LOCATION_MAX_AGE });
    return response;
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { secret, cookie } = writeOptions(request);
    const id = readLocationId(request.cookies.get(LOCATION_COOKIE)?.value, secret);
    if (id) await getPrisma().visitorLocationPreference.deleteMany({ where: { id } });
    const response = new NextResponse(null, { status: 204, headers });
    response.cookies.set(LOCATION_COOKIE, "", { ...cookie, maxAge: 0 });
    return response;
  } catch (error) {
    return fail(error);
  }
}
