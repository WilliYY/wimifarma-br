import test from "node:test";
import assert from "node:assert/strict";
import { filters, packageReview } from "./internal-review";

test("Restrict internal catalog filters to recognized origins and scalar values", () => {
  assert.deepEqual(filters({ origem: ["ANB"], q: ["a", "b"], pagina: "-2", lista: "all" }),
    { origin: "", term: "", page: 1, state: "PRIVATE" });
  assert.equal(filters({ origem: "ANB", q: "  00000123 ", pagina: "3" }).term, "00000123");
  assert.equal(filters({ lista: "consultas", pagina: "9999999999999" }).page, 1);
  assert.equal(filters({ q: "_'".repeat(80) }).term.length, 90);
  assert.equal(filters({ q: "teste\u0000" }).term, "teste");
});

test("Retain existing package numbers with no additional tare or permission to ship", () => {
  const expected = { source: "Estimativa do cadastro", grams: 300, dimensions: "24 × 15 × 10" };
  const label = "Produto exemplo";
  assert.deepEqual(packageReview(label, null, { pesoEstimadoG: 300, measurementBasis: "estimated",
    medidasExternasPlanejadasCm: [24, 15, 10] }), expected);
  assert.deepEqual(packageReview(label, null, { grossWeightGrams: 300, basis: "estimated",
    lengthCm: 24, widthCm: 15, heightCm: 10, internal: "not for UI" }), expected);
  assert.deepEqual(packageReview(label, null, { weightGrams: 300, measurementBasis: "estimated",
    lengthCm: 24, widthCm: 15, heightCm: 10 }), expected);
});

test("Do not guess over invalid or incomplete saved measurements", () => {
  for (const category of ["Controlados", "Refrigerado", "Farmácia Popular"])
    assert.equal(packageReview("Exemplo 30 comprimidos", category, null), null);
  assert.equal(packageReview("Gel dermatológico 5 mg/g 30 g", null, null), null);
  assert.equal(packageReview("Sabonete 90 g", "Higiene", { measurementBasis: "estimated", pesoEstimadoG: 1,
    medidasExternasPlanejadasCm: [24, 15, 10] }), null);
  for (const raw of [{}, { basis: "measured" }, { measurementBasis: "estimated", pesoEstimadoG: -4,
    medidasExternasPlanejadasCm: [12, 14, 13] }, { basis: "estimated", grossWeightGrams: 180, lengthCm: 20, widthCm: null, heightCm: 2 }]) {
    assert.equal(packageReview("Exemplo 20 comprimidos", "Medicamentos", raw), null);
  }
});

test("Use conservative packaging for unambiguous counts, never derive a weight from dose alone", () => {
  for (const t of ["Exemplo 15 mg 30CPR", "Exemplo 10 mg COM REV CT BL AL PLAS TRANS X 30", "Exemplo 5 mg 30 comprimidos"]) {
    assert.equal(packageReview(t, null, null)?.grams, 500);
  }
  for (const name of ["Exemplo 500mg", "Kit de 12 comprimidos", "Injetável com 10 ampolas", "Produto 2 x 100 ml",
    "Medicamento controlado 30 comprimidos", "Exemplo 500 comprimidos", "Spray 50 mL", "Pilha 4un"]) {
    assert.equal(packageReview(name, null, null), null);
  }
});

test("Recognize a single oral pack in distributor labels without treating dosage as parcel weight", () => {
  for (const [name, grams] of [
    ["Exemplo 20 MG CAP MOLE CT BL AL AL X 120", 750],
    ["Exemplo 50 MG CAP DURA CT BL AL PLAS TRANS X 30", 500],
    ["Exemplo 40 MG + 25 MG COM REV CT BL AL/AL X 10", 500],
    ["Exemplo 500 MG COM  LIB PROL CT FR PLAS PVC OPC X 60", 500],
  ] as const) assert.equal(packageReview(name, null, null)?.grams, grams);
  for (const name of ["Exemplo 10 MG COM CT BL AL X 15+7", "Exemplo 30 + 20 CAP DURA CT BL AL X 10",
    "Exemplo 20 MG COM CT FR VIDRO X 20", "Exemplo 20 MG CAP MOLE CT BL AL X 121",
    "Kit Exemplo 20 MG CAP DURA CT BL AL X 10", "Exemplo 20 MG COM CT BL AL X 2 X 30"]) {
    assert.equal(packageReview(name, null, null), null);
  }
});
