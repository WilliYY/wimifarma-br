import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";
import { chromium, expect, type Page } from "@playwright/test";

const origin = "http://127.0.0.1:3198";
const captureRoot = process.env.VISITOR_LOCATION_CAPTURE_ROOT;
const css = captureRoot ? Promise.all([import("postcss"), import("@tailwindcss/postcss"), readFile("src/app/globals.css", "utf8")])
  .then(([{ default: postcss }, { default: tailwind }, source]) => postcss([tailwind()]).process(source, { from: "src/app/globals.css" }))
  .then(result => result.css) : Promise.resolve("");
const bundle = build({
  stdin: { contents: "import React from 'react';import{createRoot}from'react-dom/client';import{VisitorLocationPreferences}from'./src/components/site/visitor-location-preferences';createRoot(document.getElementById('root')).render(<VisitorLocationPreferences/>);", resolveDir: process.cwd(), loader: "tsx" },
  bundle: true, write: false, platform: "browser", format: "esm", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
});

async function fixture(run: (page: Page) => Promise<void>) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><main class="mx-auto max-w-4xl p-4"><div id="root"></div></main><script type="module" src="/fixture.js"></script></html>' });
      if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: (await bundle).outputFiles[0].text });
      if (url.pathname === "/fixture.css") return route.fulfill({ contentType: "text/css", body: await css });
      return route.abort();
    });
    await run(page);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

async function capture(page: Page, name: string) {
  if (!captureRoot) return;
  await mkdir(captureRoot, { recursive: true });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: join(captureRoot, `${name}-${width}.png`), fullPage: true });
  }
}

test("optional location starts without consent and does not write on load", async () => {
  await fixture(async page => {
    const methods: string[] = [];
    await page.route("**/api/visitas/localizacao", route => {
      methods.push(route.request().method());
      return route.fulfill({ json: { data: null } });
    });
    await page.goto(origin);
    await expect(page.getByRole("button", { name: "Salvar preferência" })).toBeEnabled();
    await expect(page.getByRole("checkbox")).toHaveCount(2);
    for (const checkbox of await page.getByRole("checkbox").all()) await expect(checkbox).not.toBeChecked();
    assert.deepEqual(methods, ["GET"]);
    await expect(page.getByText(/pode comprar e navegar sem autorizar/)).toBeVisible();
    await capture(page, "preferencia-inicial");
  });
});

test("saving validates CEP, keeps purposes separate and clears CEP after success", async () => {
  await fixture(async page => {
    const submissions: unknown[] = [];
    await page.route("**/api/visitas/localizacao", route => {
      if (route.request().method() === "GET") return route.fulfill({ json: { data: null } });
      submissions.push(route.request().postDataJSON());
      return route.fulfill({ json: { data: { city: "Cidade sintética", state: "PR", analytics: true, cartAlert: false } } });
    });
    await page.goto(origin);
    await page.getByRole("checkbox", { name: /contar minha cidade/ }).check();
    await page.getByRole("button", { name: "Salvar preferência" }).click();
    await expect(page.getByRole("alert")).toContainText("CEP com 8 dígitos");
    assert.deepEqual(submissions, []);
    await page.getByLabel("CEP para consultar a cidade", { exact: true }).fill("87525-000");
    await page.getByRole("button", { name: "Salvar preferência" }).click();
    await expect(page.getByRole("status")).toContainText("Preferência salva");
    await expect(page.getByLabel("CEP para consultar a cidade", { exact: true })).toHaveValue("");
    await expect(page.getByText(/Cidade autorizada: Cidade sintética\/PR/)).toBeVisible();
    assert.deepEqual(submissions, [{ postalCode: "87525000", analytics: true, cartAlert: false }]);
    assert.deepEqual(await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) })), { local: [], session: [] });
    await capture(page, "preferencia-salva");
  });
});

test("both purposes off uses DELETE without CEP and removal resets existing consent", async () => {
  await fixture(async page => {
    const writes: { method: string; body: string | null }[] = [];
    await page.route("**/api/visitas/localizacao", route => {
      if (route.request().method() === "GET") return route.fulfill({ json: { data: { city: "Cidade sintética", state: "PR", analytics: true, cartAlert: true } } });
      writes.push({ method: route.request().method(), body: route.request().postData() });
      return route.fulfill({ status: 204 });
    });
    await page.goto(origin);
    await expect(page.getByRole("checkbox", { name: /contar minha cidade/ })).toBeChecked();
    await page.getByRole("button", { name: "Remover autorização" }).click();
    await expect(page.getByRole("status")).toContainText("Autorização removida");
    for (const checkbox of await page.getByRole("checkbox").all()) await expect(checkbox).not.toBeChecked();
    await page.getByRole("button", { name: "Salvar preferência" }).click();
    await expect.poll(() => writes.length).toBe(2);
    assert.deepEqual(writes, [{ method: "DELETE", body: null }, { method: "DELETE", body: null }]);
  });
});

test("failed removal reports error without claiming authorization removed", async () => {
  await fixture(async page => {
    await page.route("**/api/visitas/localizacao", route => route.request().method() === "GET"
      ? route.fulfill({ json: { data: { city: "Cidade sintética", state: "PR", analytics: false, cartAlert: true } } })
      : route.fulfill({ status: 503, json: { message: "indisponível" } }));
    await page.goto(origin);
    await page.getByRole("button", { name: "Remover autorização" }).click();
    await expect(page.getByRole("alert")).toContainText("Não foi possível remover");
    await expect(page.getByRole("status")).toBeEmpty();
    await expect(page.getByRole("checkbox", { name: /mostrar minha cidade/ })).toBeChecked();
  });
});

test("preference read failure still allows explicit removal", async () => {
  await fixture(async page => {
    await page.route("**/api/visitas/localizacao", route => route.request().method() === "GET"
      ? route.fulfill({ status: 503 }) : route.fulfill({ status: 204 }));
    await page.goto(origin);
    await expect(page.getByRole("alert")).toContainText("Não foi possível consultar");
    await expect(page.getByText("Sua preferência atual não pôde ser confirmada.")).toBeVisible();
    await expect(page.getByText("Nenhuma cidade autorizada neste navegador.")).toHaveCount(0);
    await page.getByRole("button", { name: "Remover autorização" }).click();
    await expect(page.getByRole("status")).toContainText("Autorização removida");
  });
});

test("concurrent preference change asks for a new read without automatic retry", async () => {
  await fixture(async page => {
    let writes = 0;
    await page.route("**/api/visitas/localizacao", route => {
      if (route.request().method() === "GET") return route.fulfill({ json: { data: null } });
      writes++;
      return route.fulfill({ status: 409 });
    });
    await page.goto(origin);
    await page.getByRole("checkbox", { name: /contar minha cidade/ }).check();
    await page.getByLabel("CEP para consultar a cidade", { exact: true }).fill("87525000");
    await page.getByRole("button", { name: "Salvar preferência" }).click();
    await expect(page.getByRole("alert")).toContainText("Recarregue esta página");
    await expect(page.getByRole("status")).toBeEmpty();
    assert.equal(writes, 1);
  });
});

test("existing city permits partial revocation without reentering CEP", async () => {
  await fixture(async page => {
    const submissions: unknown[] = [];
    await page.route("**/api/visitas/localizacao", route => {
      if (route.request().method() === "GET") return route.fulfill({ json: { data: { city: "Cidade sintética", state: "PR", analytics: true, cartAlert: true } } });
      submissions.push(route.request().postDataJSON());
      return route.fulfill({ json: { data: { city: "Cidade sintética", state: "PR", analytics: false, cartAlert: true } } });
    });
    await page.goto(origin);
    await expect(page.getByRole("checkbox", { name: /contar minha cidade/ })).toBeChecked();
    await page.getByRole("checkbox", { name: /contar minha cidade/ }).uncheck();
    await page.getByRole("button", { name: "Salvar preferência" }).click();
    await expect(page.getByRole("status")).toContainText("Preferência salva");
    assert.deepEqual(submissions, [{ analytics: false, cartAlert: true }]);
    await expect(page.getByRole("checkbox", { name: /contar minha cidade/ })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: /mostrar minha cidade/ })).toBeChecked();
  });
});
