import { estimateBaseShipping } from "../shipping/base-estimate";

export const origins = ["ANB", "Profarma", "DM", "Santa Cruz", "Documental"] as const;
export const pageSize = 40;
export type InternalFilters = Record<string, string | string[] | undefined>;

export function filters(params: InternalFilters) {
  const term = typeof params.q === "string" ? params.q.replace(/\p{Cc}/gu, "").trim().slice(0, 90) : "";
  const origin = origins.find(x => x === params.origem) ?? "";
  const page = typeof params.pagina === "string" && /^[1-9]\d{0,5}$/.test(params.pagina) ? Number(params.pagina) : 1;
  return { term, origin, page, state: params.lista === "consultas" ? "PUBLIC" : "PRIVATE" };
}

function record(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
}

function packaging(source: string, grams: unknown, sides: unknown[]) {
  if (typeof grams !== "number" || !Number.isInteger(grams) || grams < 1 || grams > 30000 ||
      sides.length !== 3 || sides.some(v => typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 150)) return null;
  return { source, grams, dimensions: sides.map(v => String(v).replace(".", ",")).join(" × ") };
}

/** For admin planning only. Never produces a writable shipping profile or a regulatory decision. */
export function packageReview(name: string, category: string | null, raw: unknown) {
  const normalized = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const group = (category ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (raw != null) {
    const item = record(raw);
    if (!item || (item.measurementBasis ?? item.basis) !== "estimated" || item.enabled || item.transportReviewed) return null;
    const sides = item.medidasExternasPlanejadasCm ?? [item.lengthCm, item.widthCm, item.heightCm];
    const weight = item.grossWeightGrams ?? item.weightGrams ?? item.pesoEstimadoG;
    const mass = normalized.match(/\b(\d+(?:[.,]\d+)?)\s*(g|kg)\b/);
    if (mass && typeof weight === "number" && weight <= Number(mass[1].replace(",", ".")) * (mass[2] === "kg" ? 1000 : 1)) return null;
    return Array.isArray(sides) ? packaging("Estimativa do cadastro", weight, sides) : null;
  }
  // Expand unambiguous retail counts. A dosage in mg is never the mass of a parcel.
  if (/\b(?:controlad\w*|refrigerad\w*|termolabil|aeros\w*|ampolas?|inj|kit|combo|multipack|hospitalar|vidro|pilhas?|alcool|inflamavel)\b/.test(normalized + " " + group)) return null;
  const compact = normalized.replace(/\s+/g, " ").trim();
  const blister = compact.match(/\b(com|cap)(?: rev| dura| mole)?(?: lib (?:prol|retard))? ct (?:bl |fr plas )[a-z /]+ x (\d{1,3})$/);
  // A single blister / plastic bottle can have several strengths for the same tablet.
  // Preserve the plus sign for packs and ambiguous quantities so the base policy rejects them.
  const strength = blister && compact.slice(0, blister.index).replace(
    /(\d mc?g) \+ (?=\d+(?:[.,]\d+)? mc?g\b)/g, "$1 ",
  );
  const title = blister ? strength + " " + blister[2] + (blister[1] === "com" ? " comprimidos" : " capsulas")
    : compact.replace(/(\d+)\s*cpr\b/g, "$1 comprimidos");
  const solid = /\b\d+\s*(?:comprimidos?|capsulas?|cp|cps|comp|caps)\b/.test(title);
  if (!solid && (!/\b(?:higiene|cabelos|cuidados capilares|perfumaria)\b/.test(group) || /mg\s*\/|%/.test(title))) return null;
  const estimate = estimateBaseShipping({ name: title, category: solid ? "Medicamentos " + group : group,
    requiresPrescription: false, isPopularPharmacy: false });
  if (!estimate || (solid && estimate.family !== "ORAL_SOLID")) return null;
  const draft = estimate.draft;
  return packaging("Simulação por apresentação", draft.weightGrams, [draft.lengthCm, draft.widthCm, draft.heightCm]);
}
