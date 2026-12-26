import assert from "node:assert/strict";
import test, { before } from "node:test";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { chromium, expect, type Page } from "@playwright/test";

const origin = "http://127.0.0.1:3194";
const captureRoot = process.env.PIX_CAPTURE_ROOT;
const bundle = build({
  stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
    import {CartProvider,useCart} from './src/components/site/cart-provider';
    import {CheckoutPage} from './src/components/site/checkout-page';
    import {PixDiscountBanner} from './src/components/site/pix-discount-banner';
    function RemovePending(){const{removeProduct}=useCart();return <button onClick={()=>removeProduct('synthetic-pending')}>Remover item pendente</button>;}
    const previousAddress = new URLSearchParams(location.search).has('previousAddress');
    createRoot(document.getElementById('root')).render(location.pathname==='/banner'?<PixDiscountBanner/>:
      <CartProvider>{location.search.includes("confirmation")&&<RemovePending/>}<CheckoutPage initialCustomer={{name:'',phone:'',email:location.search.includes('mail')?'buyer@example.invalid':'',street:previousAddress?'Rua anterior':'',neighborhood:previousAddress?'Bairro anterior':''}}
        isCustomer={true} pixUnavailable={location.search==='?outage'} paymentConfig={['?manual','?outage'].includes(location.search)?null:{publicKey:'TEST-synthetic',environment:'test',brands:[]}}/></CartProvider>);`,
    resolveDir: process.cwd(), loader: "tsx" },
  bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  plugins: [{ name: "pix-fixture", setup(builder) {
    const mocks: Record<string, string> = {
      "next/link": "import React from 'react';export default ({children,...props})=><a {...props}>{children}</a>;",
      "next/image": "import React from 'react';export default ({unoptimized,priority,fill,...props})=><img {...props}/>;",
      "next/script": "export default ()=>null;",
    };
    builder.onResolve({ filter: /^next\/(link|image|script)$|pix-discount-banner\.module\.css$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, async args => {
      if (args.path.endsWith(".css")) {
        const source = await readFile("src/components/site/pix-discount-banner.module.css", "utf8");
        const classes = Object.fromEntries([...source.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(match => [match[1], match[1]]));
        return { contents: `export default ${JSON.stringify(classes)}` };
      }
      return { contents: mocks[args.path], loader: "tsx", resolveDir: process.cwd() };
    });
  } }],
});
const css = readFile("src/app/globals.css", "utf8").then(source => postcss([tailwind()]).process(source, { from: "src/app/globals.css" })).then(result => result.css).then(async source => `${source}\n${await readFile("src/components/site/pix-discount-banner.module.css", "utf8")}`);

before(async () => { await Promise.all([bundle, css]); });

async function fixture(width: number, run: (page: Page, orders: Record<string, unknown>[]) => Promise<void>, path = "/checkout") {
  if (captureRoot) await mkdir(captureRoot, { recursive: true });
  const browser = await chromium.launch();
  const orders: Record<string, unknown>[] = [];
  const errors: string[] = [];
  try {
    const context = await browser.newContext({ viewport: { width, height: 950 }, reducedMotion: "reduce" });
    await context.addInitScript(({ confirmation, prescription }) => localStorage.setItem("wimifarma-cart-v1", JSON.stringify([
      { id: "synthetic-item", slug: "synthetic-item", name: "Produto sintético", imageUrl: null, category: "Teste", unitPriceCents: 10000, originalPriceCents: null, stock: 10, requiresPrescription: prescription, ...(prescription ? { prescriptionType: "ANTIMICROBIAL" } : {}), isPopularPharmacy: false, quantity: 1 },
      ...(confirmation ? [{ id: "synthetic-pending", slug: "synthetic-pending", name: "Item pendente sintético", imageUrl: null, category: "Teste", unitPriceCents: 2000, originalPriceCents: null, stock: 10, requiresPrescription: false, isPopularPharmacy: false, quantity: 1, pickupRequiresConfirmation: true }] : []),
    ])), { confirmation: path.includes("confirmation"), prescription: path.includes("prescription") });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      const json = (data: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(data) });
      if (["/checkout", "/banner"].includes(url.pathname)) return route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script></html>' });
      if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: (await bundle).outputFiles[0].text });
      if (url.pathname === "/fixture.css") return route.fulfill({ contentType: "text/css", body: await css });
      if (url.pathname === "/brand/logo-wimifarma.svg") return route.fulfill({ contentType: "image/svg+xml", body: await readFile("public/brand/logo-wimifarma.svg") });
      if (url.pathname === "/payments/pix-symbol.svg") return route.fulfill({ contentType: "image/svg+xml", body: await readFile("public/payments/pix-symbol.svg") });
      if (url.pathname === "/api/health") return json({ timestamp: "2026-10-19T12:00:00.000Z" });
      if (url.pathname === "/api/minha-conta/cashback") return json({ data: { balance: "10.00" } });
      if (url.pathname === "/api/minha-conta/club") return json({ data: { member: true, joinedAt: null, balancePoints: 2000, pendingPoints: 0, lifetimeEarnedPoints: 2000, lifetimeRedeemedPoints: 0, transactions: [] } });
      if (url.pathname === "/api/minha-conta/receitas") {
        const id = request.headers()["x-checkout-request-id"];
        return json({ data: { id, expiresAt: new Date(Date.now() + 600000).toISOString() } });
      }
      if (url.pathname === "/api/pedidos") {
        const body = request.postDataJSON(); orders.push(body);
        if (path.includes("confirmation")) return json({ data: { id: "synthetic-pickup", number: "WF-RETIRADA", totalCents: 12000, paymentMethod: body.paymentMethod, pickupRequiresConfirmation: true, preparationReadyAt: "2026-12-04T12:00:00.000Z" } });
        assert.equal(body.onlineMethod, "pix");
        if (path.includes("mail") || path.includes("expired")) {
          return json({ data: { id: "synthetic-retry-" + orders.length, number: "WF-RETRY", totalCents: 9700, paymentMethod: "ONLINE" } });
        }
        assert.equal(body.cashbackRedeemCents, 1000); assert.equal(body.wimicoinsRedeemPoints, 2000);
        assert.equal(Object.hasOwn(body, "pixDiscountCents"), false);
        return json({ data: { id: "synthetic-order", number: "WF-SYNTHETIC", totalCents: 6790, paymentMethod: "ONLINE" } });
      }
      if (url.pathname.startsWith("/api/pagamentos/synthetic-retry-")) {
        const orderId = url.pathname.split("/").at(-1);
        const first = orderId === "synthetic-retry-1";
        const expired = path.includes("expired");
        const payerEmail = first && !expired ? "buyer@example.invalid" : "other@example.invalid";
        if (request.method() === "POST") assert.deepEqual(request.postDataJSON(), { method: "pix", email: payerEmail });
        return json({ data: { orderId, number: "WF-RETRY", amountCents: 9700, payerEmail, environment: "test", method: "pix",
          status: first ? expired ? "CANCELED" : "FAILED" : "PENDING",
          statusDetail: first ? expired ? "expired" : "invalid_payer_email" : "waiting_transfer",
          pixCode: first ? null : "NEW-SYNTHETIC-PIX", pixExpiresAt: first ? null : new Date(Date.now() + 7200000).toISOString() } });
      }
      if (url.pathname === "/api/pagamentos/synthetic-order") return json({ data: { orderId: "synthetic-order", number: "WF-SYNTHETIC", amountCents: 6790, status: "PENDING", statusDetail: null, pixCode: "SYNTHETIC-PIX", pixExpiresAt: new Date(Date.now() + 7_200_000).toISOString(), payerEmail: "buyer@example.invalid", qrDataUrl: null, environment: "test", publicKey: "TEST-synthetic", method: "pix" } });
      return route.abort();
    });
    await page.goto(`${origin}${path}`);
    if (path === "/checkout") await expect(page.getByRole("heading", { name: "Finalize sua compra" })).toBeVisible();
    await run(page, orders);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

test("Pix, cartão e dinheiro mostram o total correspondente sem criar pedido", async () => {
  await fixture(390, async (page, orders) => {
    await page.getByText("Retirar na farmacia", { exact: true }).click();
    const summary = page.getByRole("region", { name: "Resumo da compra" });
    await expect(page.getByRole("group", { name: "Forma de pagamento", exact: true }).getByRole("radio", { checked: true })).toHaveCount(0);
    await expect(summary.getByText("Desconto no Pix (3%)", { exact: true })).toHaveCount(0);
    await expect(summary.locator("strong")).toHaveText(/100,00/);
    await expect(page.getByRole("button", { name: "Escolha a forma de pagamento" })).toBeDisabled();
    if (captureRoot) await page.screenshot({ path: join(captureRoot, "checkout-sem-pix-390.png"), fullPage: true });
    await page.getByText("Pix", { exact: true }).click();
    await expect(summary.getByText("Desconto no Pix (3%)", { exact: true })).toBeVisible();
    await expect(summary.locator("strong")).toHaveText(/97,00/);
    if (captureRoot) await page.screenshot({ path: join(captureRoot, "checkout-pix-aplicado-390.png"), fullPage: true });
    for (const method of ["Cartão", "Dinheiro na retirada"]) {
      await page.getByText(method, { exact: true }).click();
      await expect(page.getByRole("radio", { name: method, exact: true })).toBeChecked();
      await expect(summary.getByText("Desconto no Pix (3%)", { exact: true })).toHaveCount(0);
      await expect(summary.locator("strong")).toHaveText(/100,00/);
    }
    await page.getByText("Pix", { exact: true }).click();
    await expect(summary.locator("strong")).toHaveText(/97,00/);
    assert.equal(orders.length, 0);
  });
});

test("sem escolha de pagamento o handler também impede criar pedido", async () => {
  await fixture(390, async (page, orders) => {
    await page.getByText("Retirar na farmacia", { exact: true }).click();
    await page.getByLabel("Nome completo").fill("Cliente Sintético");
    await page.getByLabel("WhatsApp / telefone").fill("+55 (44) 99999-0000");
    await page.getByLabel(/^E-mail/).fill("buyer@example.invalid");
    const submit = page.getByRole("button", { name: "Escolha a forma de pagamento" });
    await expect(submit).toBeDisabled();
    await submit.evaluate((button: HTMLButtonElement) => {
      // Invoke the React callback directly to verify the guard beyond the disabled UI.
      const key = Object.keys(button).find(value => value.startsWith("__reactProps$"));
      if (!key) throw new Error("React event props unavailable");
      (button as unknown as Record<string, { onClick: () => void }>)[key].onClick();
    });
    await expect(page.getByRole("alert").filter({ hasText: "Escolha uma forma de pagamento para continuar." })).toBeVisible();
    assert.equal(orders.length, 0);
  });
});

test("checkout reaproveita CEP na entrega, preserva retirada, Pix e CEP do rascunho", async () => {
  await fixture(390, async (page, orders) => {
    const storageKey = "wimifarma-shipping-postal-code";
    const lookups: string[] = [];
    await page.route("**/api/cep/*", route => {
      const postalCode = new URL(route.request().url()).pathname.split("/").at(-1);
      if (postalCode !== "87525000" && postalCode !== "87485000") return route.fulfill({ status: 404, json: { error: "CEP não encontrado." } });
      lookups.push(postalCode);
      return route.fulfill({ json: { data: { postalCode, city: postalCode === "87525000" ? "Ivaté" : "Douradina", state: "PR", street: "Rua do destino", neighborhood: "Bairro do destino" } } });
    });
    await expect(page.getByLabel("Endereco", { exact: true })).toHaveValue("Rua anterior");
    await expect(page.getByLabel("Bairro", { exact: true })).toHaveValue("Bairro anterior");
    await page.getByText("Retirar na farmacia", { exact: true }).click();
    await page.evaluate(key => localStorage.setItem(key, "87525000"), storageKey);
    await page.reload();
    await expect(page.getByRole("radio", { name: /Retirar na farmacia/ })).toBeChecked();
    await expect(page.getByLabel("CEP", { exact: true })).toHaveCount(0);
    assert.deepEqual(lookups, []);
    await page.getByText("Pix", { exact: true }).click();
    await page.getByText("Receber em casa", { exact: true }).click();
    const postal = page.getByLabel("CEP", { exact: true });
    await expect(postal).toHaveValue("87525-000");
    await expect(page.getByLabel("Cidade", { exact: true })).toHaveValue("Ivaté");
    await expect(page.getByLabel("UF", { exact: true })).toHaveValue("PR");
    await expect(page.getByLabel("Endereco", { exact: true })).toHaveValue("Rua do destino");
    await expect(page.getByLabel("Bairro", { exact: true })).toHaveValue("Bairro do destino");
    await expect(page.getByRole("progressbar", { name: /Ivaté/ })).toHaveAttribute("aria-valuenow", "100");
    await expect(page.getByRole("radio", { name: "Pix", exact: true })).toBeChecked();

    await postal.fill("01001-000");
    await expect(page.getByText("CEP não encontrado.")).toBeVisible();
    await expect(page.getByRole("progressbar")).toHaveCount(0);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), storageKey), "87525000");

    await postal.fill("87485-000");
    await expect(page.getByRole("progressbar", { name: /Douradina/ })).toHaveAttribute("aria-valuenow", "100");
    assert.equal(await page.evaluate(key => localStorage.getItem(key), storageKey), "87485000");
    await page.evaluate(key => localStorage.setItem(key, "87525000"), storageKey);
    await page.reload();
    await expect(postal).toHaveValue("87485-000");
    await expect(page.getByLabel("Cidade", { exact: true })).toHaveValue("Douradina");
    await postal.fill("");
    await page.getByText("Retirar na farmacia", { exact: true }).click();
    await page.getByText("Receber em casa", { exact: true }).click();
    await expect(postal).toHaveValue("");
    await page.getByLabel("Numero", { exact: true }).fill("42");
    await page.reload();
    await expect(postal).toHaveValue("");
    const number = page.getByLabel("Numero", { exact: true });
    await expect(number).toHaveValue("42");
    await number.fill("");
    const street = page.getByLabel("Endereco", { exact: true });
    const neighborhood = page.getByLabel("Bairro", { exact: true });
    await street.fill("Rua digitada");
    await neighborhood.fill("Bairro digitado");
    await page.reload();
    await expect(street).toHaveValue("Rua digitada");
    await expect(neighborhood).toHaveValue("Bairro digitado");
    await expect(postal).toHaveValue("");
    assert.equal(orders.length, 0);
  }, "/checkout?previousAddress");
});

test("checkout manual exige escolha e não converte cartão local em Pix ao trocar entrega", async () => {
  await fixture(320, async (page, orders) => {
    await page.getByText("Retirar na farmacia", { exact: true }).click();
    const summary = page.getByRole("region", { name: "Resumo da compra" });
    const pending = page.getByRole("button", { name: "Escolha a forma de pagamento" });
    await expect(pending).toBeDisabled();
    await expect(summary.locator("strong")).toHaveText(/100,00/);
    await page.getByText("Pix", { exact: true }).click();
    await expect(summary.locator("strong")).toHaveText(/97,00/);
    await page.getByText("Cartão", { exact: true }).click();
    await expect(summary.locator("strong")).toHaveText(/100,00/);
    await expect(page.getByRole("button", { name: "Confirmar pedido", exact: true })).toBeEnabled();
    await page.getByText("Receber em casa", { exact: true }).click();
    await expect(pending).toBeDisabled();
    await expect(page.getByRole("radio", { name: "Pix", exact: true })).not.toBeChecked();
    await expect(summary.getByText("Desconto no Pix (3%)", { exact: true })).toHaveCount(0);
    assert.equal(orders.length, 0);
  }, "/checkout?manual");
});

test("falha de configuração não oferece Pix manual e mantém dinheiro na retirada", async () => {
  await fixture(390, async (page, orders) => {
    await page.getByText("Retirar na farmacia", { exact: true }).click();
    await expect(page.getByText(/Pix temporariamente indisponível/)).toBeVisible();
    await expect(page.getByRole("radio", { name: "Pix", exact: true })).toHaveCount(0);
    await expect(page.getByText("Dinheiro na retirada", { exact: true })).toBeVisible();
    assert.equal(orders.length, 0);
  }, "/checkout?outage");
});

for (const reason of ["mail", "expired", "expired-prescription", "mail-prescription"]) {
  test("Pix permite revisar sem cobrança automática após " + reason, async () => {
    await fixture(reason.startsWith("mail") ? 390 : 1280, async (page, orders) => {
      await page.getByText("Retirar na farmacia", { exact: true }).click();
      await page.getByText("Pix", { exact: true }).click();
      await page.getByLabel("Nome completo").fill("Pessoa Sintética");
      await page.getByLabel("WhatsApp / telefone").fill("+55 (44) 99999-0000");
      const email = page.getByLabel("E-mail", { exact: true });
      const submit = page.getByRole("button", { name: "Gerar Pix e finalizar" });
      if (reason.startsWith("mail")) {
        await expect(email).toHaveValue("buyer@example.invalid");
      } else {
        await email.fill("other@example.invalid");
      }
      const attach = async () => {
        const uploaded = page.waitForResponse(response => response.url().endsWith("/api/minha-conta/receitas"), { timeout: 7000 });
        await page.locator('input[type="file"]').setInputFiles({ name: "sintetico.pdf", mimeType: "application/pdf", buffer: Buffer.from("sintetico") });
        await uploaded;
        await expect(page.locator('input[type="file"]')).toBeEnabled();
      };
      if (reason.includes("prescription")) await attach();
      await submit.click();
      await page.getByRole("button", { name: reason.startsWith("mail") ? "Corrigir e-mail" : "Revisar pedido e gerar novo Pix" }).click();
      if (reason.startsWith("mail")) {
        await expect(email).toBeFocused();
        await expect(email).toHaveAttribute("aria-invalid", "true");
        await submit.click();
        await email.fill("sem-arroba");
        await submit.click();
        await expect(email).toBeFocused();
        await email.fill("other@example.invalid");
      }
      await expect(email).toHaveValue("other@example.invalid");
      assert.equal(orders.length, 1);
      if (reason.includes("prescription")) {
        if (reason.startsWith("expired")) await expect(page.getByText(/anexe a receita novamente/)).toBeVisible();
        await submit.click();
        assert.equal(orders.length, 1);
        await attach();
      }
      await submit.click();
      await expect(page.getByLabel("Código Pix copia e cola")).toHaveValue("NEW-SYNTHETIC-PIX");
      if (reason.includes("prescription")) {
        assert.ok(orders[0].prescriptionUploadId);
        assert.ok(orders[1].prescriptionUploadId);
        assert.notEqual(orders[0].prescriptionUploadId, orders[1].prescriptionUploadId);
      }
      assert.equal(orders.length, 2);
      assert.notEqual(orders[0].checkoutRequestId, orders[1].checkoutRequestId);
      assert.deepEqual(orders[0].items, orders[1].items);
      assert.equal(orders[1].paymentMethod, "ONLINE");
    }, "/checkout?" + reason);
  });
}

test("retomada usa o snapshot do pagamento sem exigir nova escolha nem criar pedido", async () => {
  await fixture(390, async (page, orders) => {
    await page.evaluate(() => sessionStorage.setItem("wimifarma-active-payment:guest", "synthetic-order"));
    await page.reload();
    await expect(page.getByLabel("Código Pix copia e cola")).toHaveValue("SYNTHETIC-PIX");
    await expect(page.getByText(/R\$\s*67,90/, { exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Forma de pagamento", exact: true })).toHaveCount(0);
    assert.equal(orders.length, 0);
  });
});

test("retoma a mesma compra sem a sessão da aba e baixa a cesta quando o Pix é confirmado", async () => {
  await fixture(390, async (page, orders) => {
    await page.getByText("Retirar na farmacia", { exact: true }).click();
    await page.getByText("Pix", { exact: true }).click();
    await page.getByRole("checkbox", { name: "Usar saldo de cashback" }).check();
    await page.getByRole("checkbox", { name: "Usar saldo de WimiCoins" }).check();
    await page.getByLabel("Nome completo").fill("Cliente Sintético");
    await page.getByLabel("WhatsApp / telefone").fill("+55 (44) 99999-0000");
    await page.getByLabel("E-mail", { exact: true }).fill("buyer@example.invalid");
    await page.getByRole("button", { name: "Gerar Pix e finalizar" }).click();
    await expect(page.getByLabel("Código Pix copia e cola")).toHaveValue("SYNTHETIC-PIX");
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await expect(page.getByLabel("Código Pix copia e cola")).toHaveValue("SYNTHETIC-PIX");
    assert.equal(orders.length, 1);
    await page.route("**/api/pagamentos/synthetic-order?cart=1", route => route.fulfill({
      json: { data: { orderId: "synthetic-order", status: "PAID" } },
    }));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => page.evaluate(() => localStorage.getItem("wimifarma-checkout-link-v1:guest"))).toBeNull();
    await page.reload();
    await expect(page.getByText("Seu carrinho está vazio")).toBeVisible();
    assert.equal(orders.length, 1);
  });
});

test("Pix combina resgates e preserva o valor na resposta de pagamento", async () => {
  await fixture(390, async (page, orders) => {
    await page.getByText("Retirar na farmacia", { exact: true }).click();
    await page.getByText("Pix", { exact: true }).click();
    await page.getByRole("checkbox", { name: "Usar saldo de cashback" }).check();
    await page.getByRole("checkbox", { name: "Usar saldo de WimiCoins" }).check();
    const summary = page.getByRole("region", { name: "Resumo da compra" });
    await expect(summary.locator("strong")).toHaveText(/67,90/);
    await expect(summary.getByText(/2,10/)).toBeVisible();
    if (captureRoot) await page.screenshot({ path: join(captureRoot, "pix-checkout-390.png"), fullPage: true });
    await page.getByLabel("Nome completo").fill("Cliente Sintético");
    await page.getByLabel("WhatsApp / telefone").fill("+55 (44) 99999-0000");
    await page.getByLabel("E-mail", { exact: true }).fill("buyer@example.invalid");
    await page.getByRole("button", { name: "Gerar Pix e finalizar" }).click();
    await expect(page.getByLabel("Código Pix copia e cola")).toHaveValue("SYNTHETIC-PIX");
    await expect(page.getByText(/R\$\s*67,90/, { exact: true })).toBeVisible();
    assert.equal(orders.length, 1);
  });
});

test("banner Pix mantém marca, oferta e link em telas pequenas e grandes", async () => {
  for (const width of [320, 390, 640, 700, 768, 1024, 1440]) await fixture(width, async page => {
    await expect(page.getByRole("heading", { name: "3% de desconto no Pix", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Aproveitar", exact: true })).toHaveAttribute("href", "/catalogo?ordem=preco-asc");
    await expect(page.getByText("Escolha Pix no checkout. Frete à parte.", { exact: true })).toBeVisible();
    await expect(page.getByText("Seu cuidado com mais economia", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("img", { name: "Wimifarma" })).toBeVisible();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await expect.poll(() => page.getByRole("img", { name: "Wimifarma" }).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    const card = page.locator('[data-motion]');
    const bounds = await card.boundingBox();
    assert.ok(bounds && bounds.height <= (width < 768 ? 270 : 210));
    assert.ok((await page.getByRole("link", { name: "Aproveitar", exact: true }).boundingBox())!.height >= 44);
    const pieces = await card.locator('.brand, .amount, .message, .action').evaluateAll(elements => elements.map(element => { const box = element.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }; }));
    for (const piece of pieces) assert.ok(piece.left >= bounds.x && piece.right <= bounds.x + bounds.width, `conteúdo cortado em ${width}px`);
    for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i], b = pieces[j];
      assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, `colisão entre elementos em ${width}px`);
    }
    assert.equal(await card.evaluate(element => element.getAnimations({ subtree: true }).length), 0);
    if (captureRoot) {
      await mkdir(captureRoot, { recursive: true });
      await card.screenshot({ path: join(captureRoot, `pix-banner-${width}.png`) });
    }
  }, "/banner");
});

test("banner Pix pausa movimento fora da tela, durante foco e em aba oculta", async () => {
  await fixture(1280, async page => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const card = page.locator('[data-motion]');
    const states = () => card.evaluate(element => element.getAnimations({ subtree: true }).map(animation => animation.playState));
    await expect(card).toHaveAttribute("data-motion", "active");
    await expect.poll(states).toEqual(["running", "running"]);
    await page.getByRole("link", { name: "Aproveitar", exact: true }).focus();
    await expect.poll(states).toEqual(["paused", "paused"]);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await expect.poll(states).toEqual(["running", "running"]);
    await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new Event("visibilitychange")); });
    await expect(card).toHaveAttribute("data-motion", "paused");
    await expect.poll(states).toEqual(["paused", "paused"]);
    await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: false }); document.dispatchEvent(new Event("visibilitychange")); const spacer = document.createElement("div"); spacer.style.height = "150vh"; document.body.prepend(spacer); window.scrollTo(0, 0); });
    await expect(card).toHaveAttribute("data-motion", "paused");
    await card.scrollIntoViewIfNeeded();
    await expect(card).toHaveAttribute("data-motion", "active");
    await expect.poll(states).toEqual(["running", "running"]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => card.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
  }, "/banner");
});


test("item a confirmar força retirada presencial, sem pagamento antecipado e sem prazo de preparo", async () => {
  for (const width of [390, 1440]) await fixture(width, async (page, orders) => {
    await expect(page.getByRole("radio", { name: "Pix", exact: true })).toHaveCount(0);
    await expect(page.getByText("Receber em casa", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("CEP", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("radio", { name: "Dinheiro na retirada", exact: true })).toBeChecked();
    await page.evaluate(() => sessionStorage.setItem("wimifarma-active-payment:guest", "synthetic-order"));
    await page.reload();
    await expect(page.getByRole("radio", { name: "Dinheiro na retirada", exact: true })).toBeChecked();
    await expect(page.getByLabel("Código Pix copia e cola")).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: /Usar saldo/ })).toHaveCount(0);
    await expect(page.getByText(/Pronto em até 30 minutos/)).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Solicitação de retirada." })).toContainText("Aguarde a confirmação antes de ir à loja.");
    await page.getByLabel("Nome completo").fill("Cliente Sintético");
    await page.getByLabel("WhatsApp / telefone").fill("+55 (44) 99999-0000");
    await page.getByText("Maquininha na retirada", { exact: true }).click();
    await page.getByRole("button", { name: "Solicitar retirada", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Solicitação recebida", exact: true })).toBeVisible();
    await expect(page.getByText(/Preparação prevista até/)).toHaveCount(0);
    assert.equal(orders.length, 1);
    const body = orders[0];
    assert.equal(body.fulfillmentMethod, "PICKUP"); assert.equal(body.paymentMethod, "CARD_ON_DELIVERY");
    assert.equal(body.address, undefined); assert.equal(body.shippingToken, undefined); assert.equal(body.onlineMethod, undefined);
    assert.equal(body.storeCreditRedeemCents, 0); assert.equal(body.cashbackRedeemCents, 0); assert.equal(body.wimicoinsRedeemPoints, 0);
  }, "/checkout?confirmation");
});

test("remover item a confirmar restaura entrega e formas regulares sem apagar dados", async () => {
  await fixture(390, async (page, orders) => {
    await page.getByLabel("Nome completo").fill("Cliente Preservado");
    await page.getByRole("button", { name: "Remover item pendente", exact: true }).click();
    await expect(page.getByText("Receber em casa", { exact: true })).toBeVisible();
    await expect(page.getByLabel("CEP", { exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Pix", exact: true })).toHaveCount(1);
    await expect(page.getByLabel("Nome completo")).toHaveValue("Cliente Preservado");
    assert.equal(orders.length, 0);
  }, "/checkout?confirmation");
});
