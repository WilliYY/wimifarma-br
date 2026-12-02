import assert from "node:assert/strict";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";
import { build } from "esbuild";

// Synthetic React hooks and HTTP, without browser, credentials or database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = { type?: unknown; props?: Record<string, any> };
const ean = "7891234567895";
const offer = { id: "synthetic-offer", revision: 7, supplier: "ANB", eanNormalized: ean, externalCode: "synthetic-sku", stockQuantity: null as number | null, unitCostCents: 300, available: true, validUntil: "2026-12-03T12:00:00Z" };

async function fixture(inputOffers = [offer]) {
  const state: unknown[] = [];
  let cursor = 0;
  let productId = "synthetic-product";
  let refreshed = 0;
  let gets = 0;
  const effects: (() => void)[] = [];
  const requests: { method: string; body: Record<string, unknown> }[] = [];
  let response = { ok: true, status: "UNAVAILABLE", error: "" };
  let release: (() => void) | undefined;
  let pending: Promise<void> | undefined;
  const hooks = {
    useState(initial: unknown) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], (value: unknown) => { state[index] = typeof value === "function" ? value(state[index]) : value; }];
    },
    useRef(initial: unknown) {
      const index = cursor++;
      if (!(index in state)) state[index] = { current: initial };
      return state[index];
    },
    useEffect(effect: () => void, deps: unknown[]) {
      const index = cursor++;
      const previous = state[index] as unknown[] | undefined;
      if (!previous || deps.some((value, i) => value !== previous[i])) effects.push(effect);
      state[index] = deps;
    },
  };
  const bundle = await build({ entryPoints: ["src/components/admin/supplier-product-offers.tsx"], bundle: true, write: false,
    platform: "node", format: "cjs", packages: "external", jsx: "automatic", plugins: [{ name: "unavailable-fixture", setup(builder) {
      builder.onResolve({ filter: /^react$|supplier-quote-history$/ }, args => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path === "react"
        ? "export const useState=hooks.useState; export const useEffect=hooks.useEffect; export const useRef=hooks.useRef; export const forwardRef=render=>render;"
        : "export const SupplierQuoteHistory=()=>null; export const observationLabels={};" }));
    } }] });
  const loaded = { exports: {} as { SupplierProductOffers(props: object): Node } };
  vm.runInNewContext(bundle.outputFiles[0].text, { module: loaded, exports: loaded.exports, require: createRequire(import.meta.url), hooks,
    AbortController, Date, console, fetch: async (_url: string, options: { method?: string; body?: string }) => {
      if (!options.method) { gets++; return { ok: true, json: async () => ({ data: inputOffers, history: [] }) }; }
      requests.push({ method: options.method, body: JSON.parse(options.body!) });
      await pending;
      return { ok: response.ok, json: async () => response };
    } });
  function nodes(value: unknown): Node[] {
    if (Array.isArray(value)) return value.flatMap(nodes);
    if (!value || typeof value !== "object") return [];
    const node = value as Node;
    return [node, ...nodes(node.props?.children)];
  }
  function text(value: unknown): string {
    if (Array.isArray(value)) return value.map(text).join("");
    return typeof value === "string" ? value : value && typeof value === "object" ? text((value as Node).props?.children) : "";
  }
  function render() { cursor = 0; return loaded.exports.SupplierProductOffers({ productId, ean, isMedicine: false, onSaved: async () => { refreshed++; } }); }
  async function settle() { render(); while (effects.length) effects.shift()!(); await new Promise(resolve => setImmediate(resolve)); render(); }
  function button(label: string) {
    const found = nodes(render()).find(node => typeof node.props?.onClick === "function" && text(node.props?.children) === label);
    assert.ok(found, label); return found.props!;
  }
  function field(label: string) {
    const parent = nodes(render()).find(node => node.type === "label" && text(node.props?.children).startsWith(label));
    assert.ok(parent, label);
    const control = nodes(parent.props?.children).find(node => typeof node.props?.onChange === "function");
    assert.ok(control, label); return control.props!;
  }
  await settle();
  return { render, text, button, field, settle, requests, gets: () => gets, refreshed: () => refreshed,
    fail(error: string) { response = { ok: false, status: "", error }; },
    pause() { pending = new Promise(resolve => { release = resolve; }); }, release() { release!(); },
    product(value: string) { productId = value; render(); },
    confirm() { button("Registrar indisponibilidade").onClick(); field("Conferi agora este fornecedor").onChange({ target: { checked: true } }); field("Motivo da indisponibilidade").onChange({ target: { value: "  Portal confirma saldo indisponível.  " } }); },
  };
}

test("ruptura envia identidade/revisão sem custo, bloqueia duplo clique e preserva formulário", async () => {
  const f = await fixture();
  f.field("Código no fornecedor").onChange({ target: { value: "unsaved-sku" } });
  f.field("Custo final por unidade").onChange({ target: { value: "9,99" } });
  const openedBefore = Date.now();
  f.confirm();
  f.pause();
  const action = f.button("Confirmar indisponibilidade desta oferta");
  action.onClick(); action.onClick();
  assert.equal(f.requests.length, 1);
  assert.equal(f.button("Salvar conferência da oferta").disabled, true);
  const request = f.requests[0];
  assert.equal(request.method, "PATCH");
  assert.deepEqual(Object.keys(request.body).sort(), ["productId", "offerId", "supplier", "eanNormalized", "revision", "observedAt", "reason"].sort());
  assert.equal(request.body.revision, 7);
  assert.equal(request.body.eanNormalized, ean);
  assert.equal(request.body.reason, "Portal confirma saldo indisponível.");
  assert.ok(Date.parse(String(request.body.observedAt)) >= openedBefore);
  f.release(); await f.settle(); await f.settle();
  assert.equal(f.refreshed(), 1); assert.equal(f.gets(), 2);
  assert.equal(f.field("Código no fornecedor").value, "unsaved-sku");
  assert.equal(f.field("Custo final por unidade").value, "9,99");
  assert.match(f.text(f.render()), /somente na oferta ANB.*Outras fontes/);
});

test("confirmação exige revisão e motivo; erro expirado exige reabrir sem retry", async () => {
  const f = await fixture();
  f.button("Registrar indisponibilidade").onClick();
  assert.equal(f.button("Confirmar indisponibilidade desta oferta").disabled, true);
  f.button("Confirmar indisponibilidade desta oferta").onClick();
  assert.equal(f.requests.length, 0);
  f.confirm(); f.fail("Conferência expirada.");
  f.button("Confirmar indisponibilidade desta oferta").onClick();
  await f.settle(); await f.settle();
  assert.equal(f.requests.length, 1); assert.equal(f.refreshed(), 0);
  assert.match(f.text(f.render()), /Conferência expirada.*Confira novamente o portal e reabra/);
  f.button("Registrar indisponibilidade").onClick();
  assert.equal(f.field("Conferi agora este fornecedor").checked, false);
});

test("oferta retirada, saldo zero e EAN divergente bloqueiam a ação sem PATCH", async () => {
  for (const overrides of [{ available: false }, { stockQuantity: 0 }, { eanNormalized: "7891234567888" }]) {
    const f = await fixture([{ ...offer, ...overrides }]);
    assert.equal(f.button("Registrar indisponibilidade").disabled, true);
    f.button("Registrar indisponibilidade").onClick();
    assert.equal(f.requests.length, 0);
    assert.doesNotMatch(f.text(f.render()), /Confirmar indisponibilidade desta oferta/);
  }
});

test("resposta de outro produto não atualiza catálogo nem mensagem do produto atual", async () => {
  const f = await fixture();
  f.confirm(); f.pause(); f.button("Confirmar indisponibilidade desta oferta").onClick();
  f.product("other-product"); f.release(); await f.settle();
  assert.equal(f.refreshed(), 0);
  assert.doesNotMatch(f.text(f.render()), /Indisponibilidade registrada somente/);
});
