import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";

const bundle = () => build({
  stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {CheckoutShippingSummary} from './src/components/admin/checkout-shipping-summary';createRoot(document.getElementById('root')).render(<CheckoutShippingSummary/>);`, resolveDir: process.cwd(), loader: "tsx" },
  bundle: true, write: false, jsx: "automatic", platform: "browser", format: "iife", define: { "process.env.NODE_ENV": '"production"' },
});

test("ordem: resumo aparece antes do painel de configurações", async () => {
  const source = await readFile(new URL("../../app/admin/fretes/page.tsx", import.meta.url), "utf8");
  const components = Array.from(source.matchAll(/<(CheckoutShippingSummary|ShippingPanel)\b/g), match => match[1]);
  assert.deepEqual(components, ["CheckoutShippingSummary", "ShippingPanel"]);
});

test("resumo administrativo distingue carregamento, zero, contagens e falha sem fabricar números", async () => {
  const script = (await bundle()).outputFiles[0].text;
  const browser = await chromium.launch();
  try {
    for (const scenario of [
      { name: "zero", status: 200, data: { totals: { withOptions: 0, noOptions: 0, error: 0 } } },
      { name: "positivo", status: 200, data: { totals: { withOptions: 1234, noOptions: 56, error: 7 } } },
      { name: "falha", status: 503, data: { error: "private-database-sentinel" } },
      { name: "sem permissão", status: 401, data: { error: "private-session-sentinel" } },
      { name: "malformado", status: 200, data: { totals: { withOptions: -1, noOptions: 0, error: 0 } } },
    ]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      const errors: string[] = [], requests: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script });
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>' });
        if (url.pathname === "/api/admin/fretes/cotacoes/resumo") {
          requests.push(route.request().method() + " " + url.pathname + url.search);
          await gate;
          return route.fulfill({ status: scenario.status, json: { data: scenario.data.totals ? scenario.data : undefined, error: scenario.data.error } });
        }
        return route.abort();
      });
      try {
        await page.goto("http://127.0.0.1:3199/");
        await expect(page.getByText("Carregando consultas medidas…", { exact: true })).toBeVisible();
        assert.equal(await page.locator("dd").count(), 0, scenario.name);
        release();
        const summary = page.getByRole("region", { name: "Consultas medidas no checkout" });
        await expect(summary.getByText(/Últimos sete dias/)).toBeVisible();
        if (scenario.name === "zero" || scenario.name === "positivo") {
          await expect(summary.locator("dd")).toHaveText(scenario.name === "zero" ? ["0", "0", "0"] : ["1.234", "56", "7"]);
          await expect(summary.getByText("Com opções", { exact: true })).toBeVisible();
          await expect(summary.getByText("Sem opções", { exact: true })).toBeVisible();
          await expect(summary.getByText("Com erro", { exact: true })).toBeVisible();
          if (scenario.name === "zero") await expect(summary.getByText("Nenhuma consulta medida neste período.")).toBeVisible();
        } else {
          await expect(summary.getByText("Resumo de consultas indisponível no momento.")).toBeVisible();
          assert.equal(await summary.locator("dd").count(), 0, scenario.name);
        }
        assert.deepEqual(requests, ["GET /api/admin/fretes/cotacoes/resumo?days=7"]);
        assert.doesNotMatch(await summary.innerText(), /private-|conversão|pessoas|100%/);
        assert.deepEqual(errors, []);
      } finally { release(); await page.close(); }
    }
  } finally { await browser.close(); }
});
