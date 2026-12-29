import "server-only";
import { getPrisma } from "@/lib/prisma";
import { requireAdminPageRole } from "@/features/auth/permissions";
import { filters, packageReview, pageSize, type InternalFilters } from "./internal-review";

type RecordRow = {
  code: string | null; ean: string; name: string; category: string | null;
  origin: string; package: unknown; total: number; current: number;
};

export async function internalList(params: InternalFilters) {
  await requireAdminPageRole(["ADMIN"]);
  const query = filters(params);
  const term = query.term.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  // Use only a projection of package fields on the requested page. Never send a supplier record to the client.
  const rows = await getPrisma().$queryRaw<RecordRow[]>`
    WITH blocked AS (
      SELECT catalog_identity_gtin(ean) AS code FROM "Product"
      UNION SELECT catalog_identity_gtin("eanNormalized") FROM "Product"
      UNION SELECT "gtinCanonical" FROM "CatalogIdentitySuppression"
    ), candidates AS (
      SELECT i."gtinCanonical" AS code, i.name,
        CASE
          WHEN i."sourceRecord"->>'supplier' = 'ANB' OR
            (i."sourceRecord"->>'supplier' IS NULL AND i."sourceRecord"->>'originType' IN
            ('ANB_HISTORICAL_DOCUMENTATION','ANB_AND_RETAIL_DOCUMENTATION','MANUFACTURER_AND_HISTORICAL_ANB_DOCUMENTATION',
             'ANB_AND_MANUFACTURER_DOCUMENTATION','ANB_AND_DOCUMENTED_PRESENTATION')) THEN 'ANB'
          WHEN i."sourceRecord"->>'supplier' = 'PROFARMA' THEN 'Profarma'
          WHEN i."sourceRecord"->>'supplier' = 'DM Paraná' THEN 'DM'
          WHEN i."sourceRecord"->>'supplier' IN ('SANTA_CRUZ','Santa Cruz') THEN 'Santa Cruz'
          ELSE 'Documental' END AS origin
      FROM "CatalogIdentity" i
      WHERE i."publicState"::text = ${query.state} AND i."suppressedAt" IS NULL
        AND NOT EXISTS (SELECT 1 FROM blocked b WHERE b.code = i."gtinCanonical")
        AND (i."publicState" = 'PRIVATE' OR (
          i."regulatoryStatus" = 'NON_MEDICINE' AND i."reviewedAt" <= ${new Date()}
          AND i."reviewIdentitySha256" = i."identitySha256" AND i."identitySha256" ~ '^[a-f0-9]{64}$'
          AND length(btrim(i."reviewedBy")) > 0 AND length(btrim(i."reviewEvidence")) >= 20
          AND catalog_identity_gtin(i.ean) = i."gtinCanonical"))
        AND (strpos(i."gtinCanonical", ${term}) > 0 OR
          strpos(translate(lower(i.name), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), ${term}) > 0)
    ), matching AS (
      SELECT * FROM candidates WHERE ${query.origin} = '' OR origin = ${query.origin}
    ), totals AS (
      SELECT count(*)::int AS total, least(${query.page}::int, greatest(1,ceil(count(*)::numeric / ${pageSize})::int)) AS current
      FROM matching
    ), items AS (
      SELECT * FROM matching ORDER BY name, code LIMIT ${pageSize}
      OFFSET (SELECT (current - 1) * ${pageSize} FROM totals)
    )
    SELECT t.total, t.current, m.code, m.origin, i.ean, m.name, i."categoryName" AS category,
      coalesce(nullif(i."sourceRecord"->'packagePreparation', 'null'::jsonb),
               nullif(i."sourceRecord"->'packagingHypothesis', 'null'::jsonb), i."sourceRecord"->'shippingProfile') AS package
    FROM totals t LEFT JOIN items m ON true LEFT JOIN "CatalogIdentity" i ON i."gtinCanonical" = m.code
    ORDER BY m.name, m.code`;
  const items = rows.flatMap(row => row.code ? [{ ean: row.ean, name: row.name, category: row.category,
    origin: row.origin, estimate: packageReview(row.name, row.category, row.package) }] : []);
  return { ...query, page: rows[0].current, total: rows[0].total, items };
}
