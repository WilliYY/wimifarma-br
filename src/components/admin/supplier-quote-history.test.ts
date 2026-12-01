import assert from "node:assert/strict";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { build } from "esbuild";
import type { QuoteObservation } from "./supplier-quote-history";

async function renderHistory(history: QuoteObservation[]) {
  const bundle = await build({
    entryPoints: ["src/components/admin/supplier-quote-history.tsx"], bundle: true, write: false,
    platform: "node", format: "cjs", packages: "external", jsx: "automatic",
    plugins: [{ name: "quote-chart-fixture", setup(builder) {
      builder.onResolve({ filter: /^react$/ }, () => ({ path: "react", external: true }));
      builder.onResolve({ filter: /^recharts$/ }, () => ({ path: "recharts", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ loader: "tsx", contents: `
        import React from 'react';
        export const ResponsiveContainer=({children})=>children;
        export const LineChart=({children,data,accessibilityLayer})=>React.createElement('div',{'data-chart':JSON.stringify(data),'data-accessible':accessibilityLayer},children);
        export const Line=({dataKey,name,isAnimationActive})=>React.createElement('span',{'data-series':dataKey,'data-animated':isAnimationActive},name);
        export const CartesianGrid=()=>null; export const XAxis=()=>null;
        export const YAxis=()=>null; export const Tooltip=()=>null;
      ` }));
    } }],
  });
  const loaded = { exports: {} as { SupplierQuoteHistory(props: { history: QuoteObservation[]; ean: string; basis: number }): ReactElement } };
  vm.runInNewContext(bundle.outputFiles[0].text, { module: loaded, exports: loaded.exports, require: createRequire(import.meta.url) });
  const html = renderToStaticMarkup(loaded.exports.SupplierQuoteHistory({ history, ean: "7890000000000", basis: 1200 }));
  const encoded = html.match(/data-chart="([^"]+)"/)?.[1];
  const chart = encoded ? JSON.parse(encoded.replaceAll("&quot;", '"').replaceAll("&amp;", "&")) : [];
  return { html, chart };
}

function observation(id: string, status: string, cents: number | null, day = 30): QuoteObservation {
  return { id, supplier: "Fornecedor sintético", observedAt: `2026-11-${day}T12:30:00.000Z`, unitCostCents: cents,
    stockQuantity: null, status, promotion: status === "PROMOTION_RECORDED", basisAfterCents: 1200 };
}

test("regular cost, lowest promotion and highest spike coexist daily without changing regular median or ANB display", async () => {
  const history = [
    observation("regular", "APPLIED", 1200), observation("promotion", "PROMOTION_RECORDED", 500),
    observation("other-promotion", "PROMOTION_RECORDED", 700), observation("spike", "SPIKE_REVIEW", 3000),
    observation("other-spike", "SPIKE_REVIEW", 2500),
    { ...observation("ANB", "DISPLAY_PRICE_ONLY", null), displayPriceCents: 650 },
    ...[29, 28, 27, 26].map((day, i) => observation(`regular-${day}`, "APPLIED", 1100 - i * 100, day)),
  ];
  const { html, chart } = await renderHistory(history);
  assert.deepEqual(chart.find((point: { day: string }) => point.day === "30/11"), {
    day: "30/11", cost: 1200, basis: 1200, displayed: 650, promotion: 500, spike: 3000, explainedIncrease: null,
  });
  assert.match(html, /Menor promoção registrada/);
  assert.match(html, /Maior alta em revisão/);
  assert.match(html, /Mediana dos dias com custo regular: R\$\s*10,00/);
  assert.match(html, /Razão não registrada/);
  assert.match(html, /Aumento fora do padrão/);
  assert.match(html, /09:30.*Fornecedor sintético/);
  assert.match(html, /data-accessible="true"/);
  assert.doesNotMatch(html, /data-animated="true"/);
});

test("promotion-only and spike-only days remain visible, without contributing to the regular median", async () => {
  const { html, chart } = await renderHistory([
    observation("promotion", "PROMOTION_RECORDED", 500), observation("spike", "SPIKE_REVIEW", 3000, 29),
    { ...observation("flagged", "APPLIED", 100, 28), promotion: true },
  ]);
  assert.equal(chart.find((point: { day: string }) => point.day === "30/11").promotion, 500);
  assert.equal(chart.find((point: { day: string }) => point.day === "29/11").spike, 3000);
  assert.ok(chart.every((point: { cost: number | null }) => point.cost === null));
  assert.match(html, /Mediana disponível após 5 dias com cotação regular/);
  assert.match(html, /data-chart=/);
});

test("table shows available before/after bases and preserves legacy observations without a before basis", async () => {
  const { html } = await renderHistory([
    { ...observation("spike", "SPIKE_REVIEW", 3000), basisBeforeCents: 1100 },
    observation("legacy", "APPLIED", 1200, 29),
  ]);
  assert.match(html, /Base anterior/);
  assert.match(html, /Base após conferência/);
  assert.match(html, /R\$\s*11,00/);
  assert.match(html, /R\$\s*12,00/);
  assert.match(html, /Conferência aplicada/);
  assert.match(html, /—/);
});

test("applied increases display only supplied reasons as escaped text and remain distinct from pending spikes", async () => {
  const { html, chart } = await renderHistory([
    { ...observation("explained", "APPLIED", 3000), basisBeforeCents: 1200, basisAfterCents: 3000, increaseReason: "  Ajuste <script>fornecedor</script> & revisão  " },
    { ...observation("unexplained", "APPLIED", 2500), basisBeforeCents: 1200, basisAfterCents: 2500 },
    { ...observation("blank", "APPLIED", 2600), basisBeforeCents: 1200, basisAfterCents: 2600, increaseReason: "  " },
    { ...observation("pending", "SPIKE_REVIEW", 4000), basisBeforeCents: 1200, increaseReason: "não aplicado" },
    { ...observation("base-kept", "DROP_BASE_KEPT", 3500), basisBeforeCents: 5000, basisAfterCents: 5000, increaseReason: "Fornecedor reajustou a oferta, base preservada" },
  ]);
  assert.equal(chart[0].explainedIncrease, 3500);
  assert.equal(chart[0].spike, 4000);
  assert.match(html, /Maior alta aplicada com motivo informado/);
  assert.match(html, /Motivo informado: Ajuste &lt;script&gt;fornecedor&lt;\/script&gt; &amp; revisão/);
  assert.match(html, /Motivo informado: Fornecedor reajustou a oferta, base preservada/);
  assert.match(html, /Base aumentou · motivo não registrado/);
  assert.match(html, /Razão não registrada/);
  assert.doesNotMatch(html, /<script>|Motivo informado: não aplicado/);
});

test("without comparable bases, applied observations do not invent an increase or a reason", async () => {
  const { html, chart } = await renderHistory([
    observation("legacy", "APPLIED", 3000),
  ]);
  assert.equal(chart[0].explainedIncrease, null);
  assert.doesNotMatch(html, /Motivo informado:|Base aumentou/);
});
