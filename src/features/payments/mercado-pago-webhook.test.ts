import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { build } from "esbuild";

test("Orders webhook authenticates the URL, reads only the provider order and logs fixed rejection codes", async () => {
  const secret = "synthetic-webhook-secret";
  const id = "ORDSYNTHETIC42";
  const ts = String(Date.now());
  const requestId = "Synthetic-Request-Id";
  const paths: string[] = [];
  const applied: string[] = [];
  const warnings: unknown[][] = [];
  const fixture = {
    readPaymentIntegration: async () => ({ secrets: { webhookSecret: secret, accessToken: "synthetic-access" } }),
    mercadoPagoRequest: async (path: string) => {
      paths.push(path);
      return {
        id, type: "online", external_reference: "synthetic-local", total_amount: "12.34", country_code: "BRA",
        user_id: "123", currency_id: "BRL", status: "failed", last_updated_date: "2026-09-29T12:00:00Z",
        transactions: { payments: [{ amount: "12.34", status: "failed", status_detail: "rejected", payment_method: { id: "pix", type: "bank_transfer" } }] },
      };
    },
    applyProviderOrder: async (order: { status: string }) => { applied.push(order.status); },
  };
  const bundle = await build({
    entryPoints: ["src/app/api/pagamentos/mercado-pago/webhook/route.ts"], write: false, bundle: true,
    platform: "node", format: "cjs", packages: "external",
    plugins: [{ name: "orders-webhook-fixtures", setup(builder) {
      builder.onResolve({ filter: /^@\/features\/payments\/(integration|provider|service)$/ }, args => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
        contents: "export const {readPaymentIntegration, mercadoPagoRequest, applyProviderOrder} = fixture;",
      }));
    } }],
  });
  const loaded = { exports: {} as { POST(request: Request): Promise<Response> } };
  vm.runInNewContext(bundle.outputFiles[0].text, {
    module: loaded, exports: loaded.exports, fixture, require: createRequire(import.meta.url), URL, Buffer,
    console: { warn: (...args: unknown[]) => warnings.push(args) },
  });
  const call = async (resource: string, signed: string) => {
    const digest = createHmac("sha256", secret).update(`id:${signed};request-id:${requestId};ts:${ts};`).digest("hex");
    const req = new Request(`https://example.com/webhook?data.id=${resource}&type=order`, {
      method: "POST", headers: { "x-request-id": requestId, "x-signature": `ts=${ts},v1=${digest}` },
      body: JSON.stringify({ data: { id: "ORDDIFFERENT" }, status: "processed", status_detail: "accredited" }),
    });
    const response = await loaded.exports.POST(req);
    assert.equal(req.bodyUsed, false);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response;
  };
  const rejected = await call("ORDDIFFERENT", id.toLowerCase());
  assert.equal(rejected.status, 401);
  assert.deepEqual(await rejected.json(), { error: "Assinatura inválida." });
  assert.deepEqual(warnings, [["PAYMENT_WEBHOOK_REJECTED", "signature_mismatch"]]);
  assert.equal(paths.length, 0);
  assert.equal(applied.length, 0);
  for (const signed of [id, id.toLowerCase()]) assert.equal((await call(id, signed)).status, 200);
  assert.deepEqual(paths, [`/v1/orders/${id}`, `/v1/orders/${id}`]);
  assert.deepEqual(applied, ["failed", "failed"]);
  assert.equal(warnings.length, 1);
});
