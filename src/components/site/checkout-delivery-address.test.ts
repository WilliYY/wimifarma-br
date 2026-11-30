import assert from "node:assert/strict";
import test, { after } from "node:test";
import { build } from "esbuild";
import { chromium, expect, type Browser, type Page } from "@playwright/test";

const origin = "http://127.0.0.1:3194";
const oldAddress = { postalCode: "01001-000", street: "Rua Antiga Sintética", number: "321", complement: "Apto antigo", neighborhood: "Bairro Antigo", city: "São Paulo", state: "SP" };
const savedAddress = { postalCode: "80010-000", street: "Rua Salva Sintética", number: "77", complement: "Fundos", neighborhood: "Bairro Salvo", city: "Curitiba", state: "PR" };
let browser: Browser | undefined;
let script: Promise<string> | undefined;
after(async () => { await browser?.close(); });

async function fixture({ initialAddress = oldAddress, preferred = "" } = {}) {
  script ??= build({
    stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {CheckoutDeliveryStep} from './src/components/site/checkout-delivery-step';function App(){const [address,setAddress]=React.useState(Reflect.get(window,'initialAddress'));return <><button onClick={()=>setAddress(${JSON.stringify(savedAddress)})}>Usar endereço salvo</button><CheckoutDeliveryStep address={address} initialAddress={{street:'Rua do perfil',neighborhood:'Bairro do perfil'}} fulfillmentMethod="DELIVERY" onAddress={setAddress} onMethod={()=>{}} onShipping={()=>{}} compact/><output id="address-state">{JSON.stringify(address)}</output></>};createRoot(document.getElementById('root')).render(<App/>);`, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true, write: false, jsx: "automatic", platform: "browser", format: "iife", define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "empty-cart", setup(builder) {
      builder.onResolve({ filter: /cart-provider$/ }, args => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const useCart=()=>({items:[]});" }));
    } }],
  }).then(result => result.outputFiles[0].text);
  browser ??= await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors: string[] = [], unexpected: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(({ initialAddress, preferred }) => {
    Reflect.set(window, "initialAddress", initialAddress);
    if (preferred) localStorage.setItem("wimifarma-shipping-postal-code", preferred);
    Reflect.set(window, "postalRequests", []);
    const originalFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (!url.pathname.startsWith("/api/cep/")) return originalFetch(input, init);
      // Deliberately ignore abort: even a late transport result must not restore the old address.
      return new Promise<Response>(resolve => Reflect.get(window, "postalRequests").push({ code: url.pathname.split("/").pop(), resolve }));
    };
  }, { initialAddress, preferred });
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>' });
    if (url.origin === origin && url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: await script });
    unexpected.push(url.pathname);
    return route.abort();
  });
  await page.goto(origin);
  await expect(page.getByLabel("CEP", { exact: true })).toBeVisible();
  return { page, close: async () => { await context.close(); assert.deepEqual(errors, []); assert.deepEqual(unexpected, []); } };
}

async function requests(page: Page) {
  return page.evaluate(() => Reflect.get(window, "postalRequests").map((entry: { code: string }) => entry.code) as string[]);
}
async function respond(page: Page, code: string, payload: unknown, status = 200) {
  await expect.poll(async () => (await requests(page)).includes(code)).toBe(true);
  await page.evaluate(({ code, payload, status }) => {
    const entry = Reflect.get(window, "postalRequests").findLast((entry: { code: string }) => entry.code === code);
    entry.resolve(new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } }));
  }, { code, payload, status });
}
async function address(page: Page) { return JSON.parse(await page.locator("#address-state").innerText()) as typeof oldAddress; }
const lookup = (code: string) => ({ data: { postalCode: code, street: "Rua da Consulta", neighborhood: "Bairro da Consulta", city: "Curitiba", state: "PR" } });

test("trocar o CEP limpa o número e complemento anteriores; mudar só a máscara preserva o endereço", async () => {
  const f = await fixture(); const { page } = f;
  try {
    await respond(page, "01001000", lookup("01001000"));
    await page.getByLabel("CEP", { exact: true }).fill("01001000");
    assert.deepEqual(await address(page), oldAddress);
    await page.waitForTimeout(400);
    assert.deepEqual(await requests(page), ["01001000"]);
    await page.getByLabel("CEP", { exact: true }).fill("80010-000");
    assert.deepEqual(await address(page), { postalCode: "80010-000", street: "", number: "", complement: "", neighborhood: "", city: "", state: "" });
    await respond(page, "80010000", lookup("80010000"));
    await expect(page.getByLabel("Endereco", { exact: true })).toHaveValue("Rua da Consulta");
    await expect(page.getByLabel("Numero", { exact: true })).toHaveValue("");
    await expect(page.getByLabel(/^Complemento/)).toHaveValue("");
  } finally { await f.close(); }
});

test("CEP preferido preenche apenas o endereço vazio; endereço salvo escolhido explicitamente mantém todos os campos", async () => {
  const f = await fixture({ preferred: "87485000", initialAddress: { postalCode: "", street: "Rua do perfil", number: "", complement: "", neighborhood: "Bairro do perfil", city: "", state: "" } });
  const { page } = f;
  try {
    await expect(page.getByLabel("CEP", { exact: true })).toHaveValue("87485-000");
    await respond(page, "87485000", { data: { postalCode: "87485000", street: "", neighborhood: "", city: "Douradina", state: "PR" } });
    await expect(page.getByLabel("Cidade", { exact: true })).toHaveValue("Douradina");
    await expect(page.getByLabel("Endereco", { exact: true })).toHaveValue("");
    await page.getByRole("button", { name: "Usar endereço salvo" }).click();
    await respond(page, "80010000", lookup("80010000"));
    await expect(page.getByText("Endereco encontrado. Confira os dados e informe o numero.", { exact: true })).toBeVisible();
    assert.deepEqual(await address(page), savedAddress);
    await expect.poll(() => page.evaluate(() => localStorage.getItem("wimifarma-shipping-postal-code"))).toBe("80010000");
  } finally { await f.close(); }
});

test("resposta de CEP antigo e falha da consulta atual preservam a correção manual do novo endereço", async () => {
  const f = await fixture(); const { page } = f;
  try {
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    await page.getByLabel("CEP", { exact: true }).fill("80010-000");
    await page.getByLabel("Numero", { exact: true }).fill("88");
    await page.getByLabel(/^Complemento/).fill("Casa nova");
    await page.getByLabel("Endereco", { exact: true }).fill("Rua Manual");
    await page.getByLabel("Bairro", { exact: true }).fill("Bairro Manual");
    await page.getByLabel("Cidade", { exact: true }).fill("Curitiba");
    await page.getByLabel("UF", { exact: true }).fill("PR");
    await respond(page, "80010000", { error: "Consulta sintética indisponível." }, 503);
    await expect(page.getByRole("button", { name: "Tentar novamente" })).toBeVisible();
    const manual = await address(page);
    await respond(page, "01001000", lookup("01001000"));
    await page.waitForTimeout(50);
    assert.deepEqual(await address(page), manual);
    assert.equal(await page.evaluate(() => localStorage.getItem("wimifarma-shipping-postal-code")), null);
    await page.getByRole("button", { name: "Tentar novamente" }).click();
    await expect.poll(async () => (await requests(page)).length).toBe(3);
    await respond(page, "80010000", lookup("80010000"));
    await expect(page.getByText("Endereco encontrado. Confira os dados e informe o numero.", { exact: true })).toBeVisible();
    assert.deepEqual(await address(page), manual);
    assert.equal(manual.number, "88");
    assert.equal(manual.complement, "Casa nova");
  } finally { await f.close(); }
});
