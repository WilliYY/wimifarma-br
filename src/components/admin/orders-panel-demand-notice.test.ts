import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";

const bundle = build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {OrdersPanel} from './src/components/admin/orders-panel';const fixture=window.fixture;createRoot(document.getElementById('root')).render(<OrdersPanel initialOrders={[fixture.order]} canManageCredits={fixture.admin}/>);`, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "demand-notice-navigation", setup(builder) {
  builder.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "next/navigation", namespace: "fixture" }));
  builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const useRouter=()=>({refresh:()=>{}});" }));
} }] });

function orderFixture() {
  return {
    id: "synthetic-demand-order", number: "WIM-TESTE-DEMANDA", customerId: null,
    customerName: "Cliente fictício", customerPhone: "00000000000", customerEmail: null,
    fulfillmentMethod: "PICKUP", paymentMethod: "CASH", paymentStatus: "PENDING", status: "PENDING",
    requiresPrescriptionReview: false, prescriptionReviewedAt: null, subtotalCents: 3990, deliveryFeeCents: 0, totalCents: 3990,
    postalCode: null, street: null, addressNumber: null, complement: null, neighborhood: null, city: null, state: null, notes: null,
    privacyConsentAt: "2026-11-30T12:00:00.000Z", createdAt: "2026-11-30T12:00:00.000Z", updatedAt: "2026-11-30T12:00:00.000Z",
    items: [{ id: "synthetic-item", orderId: "synthetic-demand-order", productId: "synthetic-product", productName: "Produto sintético", productSlug: "produto-sintetico", productImageUrl: null,
      unitPriceCents: 1995, quantity: 2, totalCents: 3990, inventorySource: "DISTRIBUTOR", supplierDemandAllowed: true as boolean | undefined,
      supplierCode: "ANB", ean: "01234567890128", eanSource: "offer", createdAt: "2026-11-30T12:00:00.000Z" }],
  };
}

test("demand review notice is ADMIN-only, uses the stored flag and never blocks or changes confirmation", { timeout: 90000 }, async () => {
  const script = (await bundle).outputFiles[0].text;
  const browser = await chromium.launch();
  try {
    for (const scenario of ["admin-demand", "staff-demand", "legacy", "not-demand", "physical"] as const) {
      let order = orderFixture();
      if (scenario === "legacy") order.items[0].supplierDemandAllowed = undefined;
      if (scenario === "not-demand") order.items[0].supplierDemandAllowed = false;
      if (scenario === "physical") order.items[0].inventorySource = "PHARMACY";
      const before = structuredClone(order);
      const requests: { method: string; path: string; body: unknown }[] = [];
      const errors: string[] = [];
      const page = await browser.newPage({ viewport: { width: scenario === "admin-demand" ? 390 : 1440, height: 1000 } });
      page.on("pageerror", error => errors.push(error.message));
      await page.route("**/*", route => {
        const request = route.request(), url = new URL(request.url());
        if (url.hostname !== "127.0.0.1") { errors.push("Unexpected external request"); return route.abort(); }
        if (request.method() === "PATCH" && url.pathname === `/api/pedidos/${order.id}`) {
          const body = request.postDataJSON();
          requests.push({ method: request.method(), path: url.pathname, body });
          order = { ...order, status: body.status };
          return route.fulfill({ json: { data: order } });
        }
        if (request.method() !== "GET" || url.pathname !== "/") { errors.push("Unexpected API request"); return route.abort(); }
        return route.fulfill({ contentType: "text/html", body: '<html lang="pt-BR"><div id="root"></div></html>' });
      });
      await page.goto("http://127.0.0.1:3208");
      await page.evaluate(value => Reflect.set(window, "fixture", value), { order, admin: scenario !== "staff-demand" });
      await page.addScriptTag({ content: script });
      await page.getByRole("button", { name: `Ver detalhes do pedido ${order.number}`, exact: true }).click();
      const notice = page.getByRole("note", { name: "Condição de aquisição sob demanda" });
      if (scenario === "admin-demand") {
        await expect(notice).toBeVisible();
        await expect(notice).toContainText("Reconfirme custo, unidade faturada e disponibilidade");
        await expect(notice).toContainText("preço de venda do pedido");
        assert.doesNotMatch(await notice.innerText(), /R\$|30\/11|reservado|SPIKE_REVIEW|DISPLAY_PRICE_ONLY/);
        const detail = page.getByLabel(`Detalhes do pedido ${order.number}`, { exact: true });
        const positions = await detail.evaluate(element => ({ notice: [...element.querySelectorAll('[role="note"], .admin-order-actions')].map(node => node.getAttribute("role") ?? "actions") }));
        assert.deepEqual(positions.notice, ["note", "actions"]);
      } else await expect(notice).toHaveCount(0);
      assert.deepEqual(requests, []);
      const confirm = page.getByRole("button", { name: "Confirmar", exact: true });
      await expect(confirm).toBeEnabled();
      await confirm.click();
      await expect(notice).toHaveCount(0);
      assert.deepEqual(requests, [{ method: "PATCH", path: `/api/pedidos/${order.id}`, body: { status: "CONFIRMED" } }]);
      assert.deepEqual(order.items, before.items);
      assert.equal(order.totalCents, before.totalCents);
      assert.equal(order.paymentStatus, before.paymentStatus);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test("retirada a confirmar orienta ADMIN e equipe e mantém a confirmação manual existente", { timeout: 90000 }, async () => {
  const script = (await bundle).outputFiles[0].text;
  const browser = await chromium.launch();
  try {
    for (const scenario of ["admin", "staff", "ordinary", "delivery", "confirmed"] as const) {
      let order = { ...orderFixture(), pickupRequiresConfirmation: true };
      if (scenario === "ordinary") order.pickupRequiresConfirmation = false;
      if (scenario === "delivery") order.fulfillmentMethod = "DELIVERY";
      if (scenario === "confirmed") order.status = "CONFIRMED";
      const before = structuredClone(order);
      const requests: unknown[] = [];
      const errors: string[] = [];
      const page = await browser.newPage({ viewport: { width: scenario === "staff" ? 390 : 1440, height: 1000 } });
      page.on("pageerror", error => errors.push(error.message));
      await page.route("**/*", route => {
        const request = route.request(), url = new URL(request.url());
        if (url.hostname !== "127.0.0.1") { errors.push("Unexpected external request"); return route.abort(); }
        if (request.method() === "PATCH" && url.pathname === `/api/pedidos/${order.id}`) {
          const body = request.postDataJSON();
          requests.push(body);
          order = { ...order, status: body.status };
          return route.fulfill({ json: { data: order } });
        }
        if (request.method() !== "GET" || url.pathname !== "/") { errors.push("Unexpected API request"); return route.abort(); }
        return route.fulfill({ contentType: "text/html", body: '<html lang="pt-BR"><div id="root"></div></html>' });
      });
      await page.goto("http://127.0.0.1:3208");
      await page.evaluate(value => Reflect.set(window, "fixture", value), { order, admin: scenario === "admin" });
      await page.addScriptTag({ content: script });
      const row = page.locator(`article[data-order-id="${order.id}"]`);
      const awaitingConfirmation = scenario === "admin" || scenario === "staff";
      if (awaitingConfirmation) await expect(row).toContainText("Retirada a confirmar");
      else await expect(row).not.toContainText("Retirada a confirmar");
      await page.getByRole("button", { name: `Ver detalhes do pedido ${order.number}`, exact: true }).click();
      const notice = page.getByRole("note", { name: "Retirada a confirmar", exact: true });
      assert.deepEqual(requests, []);
      if (awaitingConfirmation) {
        await expect(notice).toContainText("Confirme a disponibilidade dos itens e o valor com o cliente antes de avançar.");
        const confirm = page.getByRole("button", { name: "Confirmar disponibilidade para retirada", exact: true });
        await expect(confirm).toBeEnabled();
        await confirm.click();
        await expect(notice).toHaveCount(0);
        await expect(row).not.toContainText("Retirada a confirmar");
        await expect(page.getByRole("button", { name: "Separar", exact: true })).toBeEnabled();
        assert.deepEqual(requests, [{ status: "CONFIRMED" }]);
      } else {
        await expect(notice).toHaveCount(0);
        await expect(page.getByRole("button", { name: scenario === "confirmed" ? "Separar" : "Confirmar", exact: true })).toBeEnabled();
      }
      assert.deepEqual(order.items, before.items);
      assert.equal(order.totalCents, before.totalCents);
      assert.equal(order.paymentStatus, before.paymentStatus);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
