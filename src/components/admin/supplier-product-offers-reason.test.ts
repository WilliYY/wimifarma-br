import assert from "node:assert/strict";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";
import { build } from "esbuild";

// Synthetic hooks and HTTP only; no browser, authenticated session or database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = { type?: unknown; props?: Record<string, any> };
async function form() {
  const state: unknown[] = [];
  let cursor = 0;
  const requests: Record<string, unknown>[] = [];
  const hooks = {
    useEffect: () => {},
    useRef: (initial: unknown) => {
      const index = cursor++;
      if (!(index in state)) state[index] = { current: initial };
      return state[index];
    },
    useState: (initial: unknown) => {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], (value: unknown) => { state[index] = typeof value === "function" ? value(state[index]) : value; }];
    },
  };
  const bundle = await build({ entryPoints: ["src/components/admin/supplier-product-offers.tsx"], bundle: true, write: false,
    platform: "node", format: "cjs", packages: "external", jsx: "automatic", plugins: [{ name: "form-reason-fixture", setup(builder) {
      builder.onResolve({ filter: /^react$|supplier-quote-history$/ }, args => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path === "react"
        ? "export const useState=hooks.useState; export const useEffect=hooks.useEffect; export const useRef=hooks.useRef; export const forwardRef=render=>render;"
        : "export const SupplierQuoteHistory=()=>null; export const observationLabels={};" }));
    } }] });
  const loaded = { exports: {} as { SupplierProductOffers(props: object): Node } };
  vm.runInNewContext(bundle.outputFiles[0].text, { module: loaded, exports: loaded.exports, require: createRequire(import.meta.url), hooks,
    AbortController, Date, console, fetch: async (_url: string, options: { body: string }) => {
      requests.push(JSON.parse(options.body)); return { ok: true, json: async () => ({ data: null, status: "APPLIED" }) };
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
  function render() { cursor = 0; return loaded.exports.SupplierProductOffers({ productId: "synthetic", ean: "7891234567895", isMedicine: false }); }
  function field(label: string) {
    const parent = nodes(render()).find(node => node.type === "label" && text(node.props?.children).startsWith(label));
    assert.ok(parent, label);
    const control = nodes(parent.props?.children).find(node => typeof node.props?.onChange === "function");
    assert.ok(control, label);
    return control.props!;
  }
  field("Código no fornecedor").onChange({ target: { value: "synthetic-sku" } });
  field("Custo final por unidade").onChange({ target: { value: "3,00" } });
  async function save() {
    const button = nodes(render()).find(node => text(node.props?.children) === "Salvar conferência da oferta");
    assert.ok(button);
    button.props!.onClick();
    await new Promise(resolve => setImmediate(resolve));
  }
  return { field, save, requests };
}

test("formulário pede motivo na confirmação, apara texto e omite motivo nas demais conferências", async () => {
  const f = await form();
  f.field("Conferi o EAN").onChange({ target: { checked: true } });
  assert.equal(f.field("Justificativa").required, true);
  await f.save();
  assert.equal(f.requests.length, 0);
  f.field("Justificativa").onChange({ target: { value: "  Custo e unidade conferidos na nota.  " } });
  await f.save();
  assert.equal(f.requests[0].increaseReason, "Custo e unidade conferidos na nota.");
  assert.equal(f.requests[0].confirmIncrease, true);
  await f.save();
  assert.equal("increaseReason" in f.requests[1], false);
  f.field("Conferi o EAN").onChange({ target: { checked: true } });
  f.field("Justificativa").onChange({ target: { value: "Custo e unidade conferidos na nota." } });
  f.field("Registrar como promoção").onChange({ target: { checked: true } });
  assert.equal(f.field("Conferi o EAN").disabled, true);
  await f.save();
  assert.equal(f.requests[2].promotion, true);
  assert.equal(f.requests[2].confirmIncrease, false);
  assert.equal("increaseReason" in f.requests[2], false);
});
