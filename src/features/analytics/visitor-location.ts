import type { PrismaClient } from "@/generated/prisma/client";
import { readVisitorId, signVisitorId } from "@/features/analytics/visitor-identity";
import { getPrisma } from "@/lib/prisma";

export const LOCATION_COOKIE = "wimi-location";
export const LOCATION_MAX_AGE = 30 * 24 * 60 * 60;

export function signLocationId(id: string, secret: string) {
  return signVisitorId(id, `location:${secret}`);
}

export function readLocationId(cookie: string | undefined, secret: string) {
  return secret ? readVisitorId(cookie, `location:${secret}`) : null;
}

type LocationDb = Pick<PrismaClient, "visitorLocationPreference">;
type Location = { city: string; state: string };

export function cleanVisitorLocation(city: string, state: string): Location | null {
  const name = city.trim().normalize("NFC").replace(/ +/g, " ");
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .’'-]{0,79}$/u.test(name) || !/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(state)) return null;
  return { city: name, state };
}

export async function getVisitorLocationSummary(prisma: LocationDb, now = new Date()) {
  const grouped = await prisma.visitorLocationPreference.groupBy({
    by: ["city", "state"],
    where: { analytics: true, expiresAt: { gt: now } },
    _count: { id: true },
  });
  const cities = grouped.map(({ city, state, _count }) => ({ city, state, count: _count.id }));
  return {
    total: cities.reduce((sum, row) => sum + row.count, 0),
    cities: cities.sort((a, b) => b.count - a.count || a.city.localeCompare(b.city, "pt-BR") || a.state.localeCompare(b.state)).slice(0, 10),
  };
}

export async function readCartLocationGrant(prisma: LocationDb, id: string) {
  const preference = await prisma.visitorLocationPreference.findFirst({
    where: { id, expiresAt: { gt: new Date() } }, select: { alertGrant: true },
  });
  return preference?.alertGrant ?? null;
}

export async function cartAlertWithLocation(prisma: LocationDb, text: string, grant: string) {
  const row = await prisma.visitorLocationPreference.findFirst({
    where: { alertGrant: grant, expiresAt: { gt: new Date() } }, select: { city: true, state: true },
  });
  const location = row && cleanVisitorLocation(row.city, row.state);
  return location ? `${text}\nCidade informada pelo visitante: ${location.city}/${location.state}` : text;
}

let cleanupStarted = false;

export function startVisitorLocationCleanup() {
  if (cleanupStarted) return;
  cleanupStarted = true;
  function clean() {
    void Promise.resolve().then(() => getPrisma().visitorLocationPreference.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    })).catch(() => console.warn("VISITOR_LOCATION_CLEANUP_FAILED"));
  }
  setTimeout(clean, 60_000).unref();
  setInterval(clean, 6 * 60 * 60 * 1000).unref();
}
