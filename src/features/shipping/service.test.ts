import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { defaultShippingSettings, type ShippingSelection, type ShippingSettings } from "./schema";
import { shippingFingerprint, signShippingQuote, verifyShippingQuote } from "./rules";
import { checkoutRequestSchema, type CheckoutRequest } from "@/features/orders/checkout";
import type { PrescriptionType } from "@/features/products/purchase-policy";
import { shippingOperationalRouteKey } from "./operational-cost";
import type { SupplierCommerceOffer } from "@/features/supplier-catalog/commerce";

test("direct Correios works without ME services and revokes stale signed conditions", async () => {
  const bundle = await build({ entryPoints: ["src/features/shipping/service.ts", "src/features/shipping/public-estimate.ts"], outdir: "unused", bundle: true, write: false, platform: "node", format: "cjs", packages: "external", plugins: [{ name: "direct-checkout-fixture", setup(builder) {
    builder.onResolve({ filter: /lib\/prisma$|^\.\/integration$|^\.\/provider$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path.endsWith("prisma") ? "export const getPrisma=()=>globalThis.fixture.tx;"
      : args.path.endsWith("integration") ? "export const readShippingIntegration=async()=>globalThis.fixture.integration;export const shippingAccessToken=async()=>{globalThis.fixture.tokenCalls++;return 'synthetic-token'};export const SHIPPING_INTEGRATION_ID='synthetic';"
      : "export const melhorEnvioRequest=async()=>[{id:1,error:'Serviço indisponível no momento.'}];" }));
  } }] });
  const env = { AUTH_SECRET: "synthetic-direct-checkout-key", CORREIOS_CHECKOUT_ENABLED: "true", CORREIOS_DELEGATED_ACCESS_KEY: "synthetic-key" };
  const product = { id: "synthetic-product", name: "Fralda sintética 20 unidades", slug: "synthetic", category: "Higiene", price: "50.00", promotionalPrice: null, status: "ACTIVE", deletedAt: null, stock: 10, requiresPrescription: false, isPopularPharmacy: false,
    prescriptionType: "UNREVIEWED" as PrescriptionType,
    shippingProfile: { enabled: true, transportReviewed: true, cargoKinds: ["general"], approvedCorreiosServiceCodes: undefined as ("03298" | "03220")[] | undefined, weightGrams: 300, widthCm: 15, heightCm: 5, lengthCm: 20 }, updatedAt: new Date(0), inventorySource: "PHARMACY", supplierOffers: [] };
  const integration = { settings: { ...defaultShippingSettings, enabled: true, serviceIds: [] as number[], contactEmail: "qa@example.invalid" }, revision: 1 };
  const tx = { product: { findMany: async () => [product], findUnique: async () => product }, shippingIntegration: { findUnique: async () => integration } };
  const fixture = { tx, integration, tokenCalls: 0 };
  const request = async (url: URL) => {
    const code = url.pathname.split("/").at(-1)!;
    const extra = code === "03298" ? "064" : "019";
    if (url.pathname.includes("servicos-adicionais")) return Response.json([{ codigo: extra, vlMinDeclarado: 25.63, vlMaxDeclarado: 39680.48 }]);
    return Response.json(url.pathname.startsWith("/prazo/") ? { coProduto: code, prazoEntrega: 3, entregaDomiciliar: "S" }
      : { coProduto: code, pcFinal: "20,74", vlSeguroAutomatico: "25,63",
        servicoAdicional: url.searchParams.has("vlDeclarado") ? [{ coServAdicional: extra, pcServicoAdicional: "0,74" }] : [] });
  };
  const service = { exports: {} as { quoteCart: (cep: string, items: CheckoutRequest["items"]) => Promise<ShippingSelection[]>; validateOrderShipping: (tx: unknown, input: CheckoutRequest) => Promise<{ postingLocation: { pointName: string }; benefit: { customerPriceCents: number } }> } };
  const estimate = { exports: {} as { estimateProductShipping: (input: { postalCode: string; productId: string; quantity: number }) => Promise<{ mode: string; options: { provider: string; serviceCode: string }[] }> } };
  for (const [index, module] of [service, estimate].entries()) vm.runInNewContext(bundle.outputFiles[index].text, { module, exports: module.exports, require: createRequire(import.meta.url), process: { env }, fixture, fetch: request, URL, URLSearchParams, Response, AbortSignal, Buffer, Date, console });
  const items = [{ productId: product.id, quantity: 1, expectedUnitPriceCents: 5000 }];
  const options = await service.exports.quoteCart("01001000", items);
  assert.deepEqual(Array.from(options, option => [option.provider, option.serviceCode]), [["correios", "03220"], ["correios", "03298"]]);
  assert.equal(fixture.tokenCalls, 0, "missing ME configuration cannot prevent direct quotes");
  const shown = await estimate.exports.estimateProductShipping({ postalCode: "01001000", productId: product.id, quantity: 1 });
  assert.equal(shown.mode, "available");
  assert.equal(shown.options.length, 2);
  assert.equal(shown.options[0].serviceCode, "03220");
  const input = checkoutRequestSchema.parse({ customer: { name: "Cliente sintético", phone: "44999990000" }, fulfillmentMethod: "DELIVERY", paymentMethod: "PIX", privacyConsent: true, address: { postalCode: "01001000", street: "Rua teste", number: "1", neighborhood: "Teste", city: "São Paulo", state: "SP" }, items, shippingToken: options[0].token });
  const saved = await service.exports.validateOrderShipping(tx, input);
  assert.equal(saved.postingLocation.pointName, "AC Ivaté");
  assert.equal(saved.benefit.customerPriceCents, 2074);
  Object.assign(product.shippingProfile, { pickupOnly: true });
  await assert.rejects(service.exports.quoteCart("01001000", items), /exclusivamente para retirada/);
  await assert.rejects(service.exports.validateOrderShipping(tx, input), /exclusivamente para retirada/, "previously signed quote cannot release pickup-only");
  await assert.rejects(estimate.exports.estimateProductShipping({ postalCode: "87525000", productId: product.id, quantity: 1 }), /exclusivamente para retirada/);
  delete (product.shippingProfile as Record<string, unknown>).pickupOnly;
  env.CORREIOS_CHECKOUT_ENABLED = "false";
  await assert.rejects(service.exports.validateOrderShipping(tx, input), /não aceita/);
  env.CORREIOS_CHECKOUT_ENABLED = "true";
  integration.revision++;
  await assert.rejects(service.exports.validateOrderShipping(tx, input), /opções de entrega mudaram/);
  integration.revision--;
  await assert.rejects(service.exports.validateOrderShipping(tx, { ...input, address: { ...input.address!, postalCode: "02002000" } }), /carrinho ou o CEP mudou/);
  await assert.rejects(service.exports.validateOrderShipping(tx, { ...input, cashbackRedeemCents: 1 }), /descontos ou as condições/);
  integration.settings.preparationDays++;
  await assert.rejects(service.exports.validateOrderShipping(tx, input), /prazo de preparação mudou/);
  integration.settings.preparationDays--;
  product.name = "Medicamento sintético 20mg";
  await assert.rejects(service.exports.validateOrderShipping(tx, input), /não aceita/);
  product.name = "Fralda sintética 20 unidades";
  integration.settings.serviceIds = [1];
  assert.equal((await service.exports.quoteCart("01001000", items)).length, 2, "known ME outage preserves direct options");
  product.price = "12.99";
  const lowValueItems = [{ ...items[0], expectedUnitPriceCents: 1299 }];
  const automatic = await service.exports.quoteCart("01001000", lowValueItems);
  assert.equal(automatic.length, 2);
  const automaticSelection = automatic.find(option => option.serviceCode === "03298")!;
  assert.equal(automaticSelection.packaging?.correiosInsuranceMode, "automatic");
  assert.equal(automaticSelection.packaging?.packages[0].insuranceValueCents, 1299);
  assert.equal(verifyShippingQuote(automaticSelection.token, env.AUTH_SECRET).packaging?.correiosInsuranceMode, "automatic");
  await service.exports.validateOrderShipping(tx, { ...input, items: lowValueItems, shippingToken: automaticSelection.token });
  const automaticEstimate = await estimate.exports.estimateProductShipping({ postalCode: "01001000", productId: product.id, quantity: 1 });
  assert.equal(automaticEstimate.mode, "available");
  assert.equal(automaticEstimate.options.length, 2);
  assert.equal("packaging" in automaticEstimate.options[0], false);
  product.price = "50.00";
  integration.settings.serviceIds = [];
  product.shippingProfile.approvedCorreiosServiceCodes = ["03298"];
  product.shippingProfile.cargoKinds = ["medication", "liquid"];
  product.name = "Medicamento sintético solução 20ml";
  product.category = "Medicamentos";
  const mip = await service.exports.quoteCart("01001000", items);
  assert.deepEqual(Array.from(mip, option => option.serviceCode), ["03298"]);
  await service.exports.validateOrderShipping(tx, { ...input, shippingToken: mip[0].token });
  product.requiresPrescription = true;
  product.prescriptionType = "ORDINARY";
  const ordinary = await service.exports.quoteCart("01001000", items);
  await service.exports.validateOrderShipping(tx, { ...input, shippingToken: ordinary[0].token });
  const forbidden = { ...verifyShippingQuote(ordinary[0].token, env.AUTH_SECRET), serviceId: 3220, serviceCode: "03220" as const };
  await assert.rejects(service.exports.validateOrderShipping(tx, { ...input, shippingToken: signShippingQuote(forbidden, env.AUTH_SECRET) }), /não aceita/);
  product.shippingProfile.approvedCorreiosServiceCodes = ["03220"];
  await assert.rejects(service.exports.validateOrderShipping(tx, { ...input, shippingToken: ordinary[0].token }), /não aceita/);
  product.shippingProfile.approvedCorreiosServiceCodes = ["03298", "03220"];
  await assert.rejects(service.exports.validateOrderShipping(tx, { ...input, shippingToken: ordinary[0].token }), /carrinho ou o CEP mudou/, "approval expansion still requires a fresh fingerprint");
  product.shippingProfile.approvedCorreiosServiceCodes = [];
  await assert.rejects(service.exports.quoteCart("01001000", items), /transporte autorizado/);
  product.shippingProfile.approvedCorreiosServiceCodes = ["03298"];
  for (const prescriptionType of ["ANTIMICROBIAL", "CONTROLLED", "UNREVIEWED"] as const) {
    product.prescriptionType = prescriptionType;
    await assert.rejects(service.exports.quoteCart("01001000", items), /atendimento/);
  }
});

test("medication carrier acceptance is enforced both when quoting and submitting a signed quote", async () => {
  const bundle = await build({ entryPoints: ["src/features/shipping/service.ts"], bundle: true, write: false, platform: "node", format: "cjs", packages: "external", plugins: [{ name: "isolated-shipping-service", setup(builder) {
    builder.onResolve({ filter: /lib\/prisma$|^\.\/integration$|^\.\/provider$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path.endsWith("prisma")
      ? "export const getPrisma=()=>globalThis.fixture.tx;"
      : args.path.endsWith("integration")
        ? "export const readShippingIntegration=async()=>globalThis.fixture.integration;export const shippingAccessToken=async()=> 'synthetic-token';export const SHIPPING_INTEGRATION_ID='synthetic-integration';"
        : "export const melhorEnvioRequest=async(...args)=>globalThis.fixture.provider(...args);" }));
  } }] });
  const key = "synthetic-shipping-service-key";
  const env = { ...process.env, AUTH_SECRET: key, SUPERFRETE_API_TOKEN: "", SUPERFRETE_ENABLED: "false" };
  const profile = { enabled: true, transportReviewed: true, weightGrams: 350, widthCm: 15, heightCm: 10, lengthCm: 20, approvedServiceIds: undefined as number[] | undefined };
  const baseProduct = { id: "fixture-product", name: "Produto sintético", slug: "fixture", imageUrl: null, category: "Medicamentos", price: "10.00", promotionalPrice: null, status: "ACTIVE" as const, stock: 10, requiresPrescription: false, prescriptionType: undefined as PrescriptionType | undefined, isPopularPharmacy: false, shippingProfile: profile, updatedAt: new Date(0), inventorySource: "PHARMACY" as "PHARMACY" | "DISTRIBUTOR", ean: "7891234567895", supplierMarkupBps: 10000, supplierOffers: [] as SupplierCommerceOffer[] };
  let products = [baseProduct];
  const integration: { settings: ShippingSettings; revision: number } = { settings: { ...defaultShippingSettings, enabled: true, serviceIds: [1, 2, 3], contactEmail: "shipping@example.invalid" }, revision: 7 };
  let providerPrice = "10.00";
  let superFreteRequests = 0;
  const requests: { services: string; to?: { postal_code: string }; products: { id: string; weight: number; width: number; height: number; length: number; insurance_value: number; quantity: number }[]; volumes?: unknown }[] = [];
  const tx = { product: { findMany: async () => products }, shippingIntegration: { findUnique: async () => integration } };
  const fixture = { tx, integration, provider: async (...args: unknown[]) => {
    const request = args[3] as typeof requests[number];
    requests.push(request);
    const units = request.products ?? [];
    const packages = [{ dimensions: { width: 15, height: units.reduce((sum, item) => sum + item.height * item.quantity, 0), length: 20 }, weight: units.reduce((sum, item) => sum + item.weight * item.quantity, 0), insurance_value: units.reduce((sum, item) => sum + item.insurance_value * item.quantity, 0), products: units.map(({ id, quantity }) => ({ id, quantity })) }];
    return [1, 3].map(id => ({ id, name: `Serviço ${id}`, price: providerPrice, delivery_time: 3, company: { name: "Transportadora sintética" }, packages }));
  } };
  class PreparationDate extends Date {
    constructor(value?: string | number) { super(value ?? "2026-10-16T17:00:00-03:00"); }
  }
  const loaded = { exports: {} as { quoteCart: (cep: string, items: CheckoutRequest["items"]) => Promise<ShippingSelection[]>; validateOrderShipping: (transaction: unknown, input: CheckoutRequest) => Promise<unknown> } };
  const superFreteFetch = async (url: string, init: RequestInit) => {
    superFreteRequests++;
    assert.equal(url, "https://api.superfrete.com/api/v0/calculator");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer synthetic-superfrete-token");
    const { package: parcel, options } = JSON.parse(String(init.body));
    return Response.json([{ id: 1, has_error: false, currency: "R$", price: 8.5, delivery_time: 2, company: { id: 1 },
      packages: [{ dimensions: { width: parcel.width, height: parcel.height, length: parcel.length }, weight: parcel.weight, insurance_value: options.insurance_value }] }]);
  };
  vm.runInNewContext(bundle.outputFiles[0].text, { module: loaded, exports: loaded.exports, require: createRequire(import.meta.url),
    process: { env }, Buffer, Date: PreparationDate, fixture, console, fetch: superFreteFetch, AbortSignal });
  const items = [{ productId: baseProduct.id, quantity: 1, expectedUnitPriceCents: 1000 }];
  const options = await loaded.exports.quoteCart("01001000", items);
  assert.deepEqual(Array.from(options, option => option.serviceId), [1]);
  assert.equal(requests[0].services, "1,2");
  assert.equal(requests[0].volumes, undefined, "does not force one parcel per unit");
  assert.equal(requests[0].products[0].weight, 0.35, "uses packaged grams, converted to kilograms once");
  const input = checkoutRequestSchema.parse({ customer: { name: "Cliente sintético", phone: "44999990000" }, fulfillmentMethod: "DELIVERY", paymentMethod: "PIX", privacyConsent: true, address: { postalCode: "01001000", street: "Rua teste", number: "1", neighborhood: "Teste", city: "São Paulo", state: "SP" }, items, shippingToken: options[0].token });
  integration.settings.postingLocations = [{ serviceId: 1, city: "Umuarama", state: "PR", pointName: "Ponto QA" }];
  const savedQuote = await loaded.exports.validateOrderShipping(tx, input) as { postingLocation: { city: string; requiresTravel: boolean } };
  assert.equal(savedQuote.postingLocation.city, "Umuarama");
  assert.equal(savedQuote.postingLocation.requiresTravel, true);
  const forgedLocation = signShippingQuote({ ...verifyShippingQuote(input.shippingToken!, key), postingLocation: { city: "Cidade indevida", state: "SP", requiresTravel: false } }, key);
  const authoritative = await loaded.exports.validateOrderShipping(tx, { ...input, shippingToken: forgedLocation }) as typeof savedQuote;
  assert.equal(authoritative.postingLocation.city, "Umuarama", "server settings override a signed but stale posting plan");
  integration.revision = 8;
  await assert.rejects(loaded.exports.validateOrderShipping(tx, input), /opções de entrega mudaram/);
  integration.revision = 7;
  integration.settings.postingLocations = [];
  const unmappedQuote = await loaded.exports.validateOrderShipping(tx, input) as { postingLocation?: unknown };
  assert.equal(unmappedQuote.postingLocation, undefined, "does not invent a local posting point for unmapped services");
  const incompatible = signShippingQuote({ provider: "melhor-envio", serviceId: 3, carrier: "Outra transportadora", service: "Teste", priceCents: 1000, deliveryDays: 4, postalCode: "01001000", fingerprint: shippingFingerprint(items, products), revision: 7, expiresAt: Date.now() + 900000 }, key);
  await assert.rejects(loaded.exports.validateOrderShipping(tx, { ...input, shippingToken: incompatible }), /não aceita/);
  integration.settings.serviceIds = [3];
  await assert.rejects(loaded.exports.quoteCart("01001000", items), /transporte autorizado/);
  assert.equal(requests.length, 1, "does not ask an incompatible carrier for a quote");
  integration.settings.serviceIds = [1, 2, 3];
  products = [{ ...baseProduct, category: "Saude", requiresPrescription: true, prescriptionType: "ORDINARY" }];
  assert.deepEqual(Array.from(await loaded.exports.quoteCart("01001000", items), option => option.serviceId), [1]);
  assert.equal(requests.at(-1)?.services, "1,2");
  const ordinaryIncompatible = signShippingQuote({ provider: "melhor-envio", serviceId: 3, carrier: "Outra transportadora", service: "Teste", priceCents: 1000, deliveryDays: 4, postalCode: "01001000", fingerprint: shippingFingerprint(items, products), revision: 7, expiresAt: Date.now() + 900000 }, key);
  await assert.rejects(loaded.exports.validateOrderShipping(tx, { ...input, shippingToken: ordinaryIncompatible }), /não aceita/);
  products = [{ ...baseProduct, category: "Perfumaria" }];
  const nonMedicineOptions = await loaded.exports.quoteCart("01001000", items);
  assert.deepEqual(Array.from(nonMedicineOptions, option => option.serviceId), [1, 3]);
  await loaded.exports.validateOrderShipping(tx, { ...input, shippingToken: nonMedicineOptions.find(option => option.serviceId === 3)!.token });
  products = [{ ...baseProduct, category: "Perfumaria", shippingProfile: { ...profile, approvedServiceIds: [1] } }];
  assert.deepEqual(Array.from(await loaded.exports.quoteCart("01001000", items), option => option.serviceId), [1]);
  assert.equal(requests.at(-1)?.services, "1");
  await assert.rejects(loaded.exports.validateOrderShipping(tx, input), /carrinho ou o CEP mudou/, "approval changes invalidate previous quotes even when service remains allowed");
  const unapproved = signShippingQuote({ provider: "melhor-envio", serviceId: 3, carrier: "Outra transportadora", service: "Teste", priceCents: 1000, deliveryDays: 4, postalCode: "01001000", fingerprint: shippingFingerprint(items, products), revision: 7, expiresAt: Date.now() + 900000 }, key);
  await assert.rejects(loaded.exports.validateOrderShipping(tx, { ...input, shippingToken: unapproved }), /não aceita/);
  products = [{ ...baseProduct, category: "Perfumaria", shippingProfile: { ...profile, approvedServiceIds: [] } }];
  await assert.rejects(loaded.exports.quoteCart("01001000", items), /transporte autorizado/);
  products = [{ ...baseProduct, shippingProfile: { ...profile, enabled: false } }];
  await assert.rejects(loaded.exports.quoteCart("01001000", items), /perfil de envio está desativado/);
  products = [{ ...baseProduct, requiresPrescription: true }];
  await assert.rejects(loaded.exports.quoteCart("01001000", items), /atendimento/);
  assert.equal(requests.length, 4, "drafts and unclassified prescription items never reach the provider");
  products = [{ ...baseProduct, stock: 30 }];
  const tenItems = [{ ...items[0], quantity: 10 }];
  const consolidated = await loaded.exports.quoteCart("01001000", tenItems);
  assert.equal(requests.at(-1)?.products.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(requests.at(-1)?.products[0])), { id: baseProduct.id, weight: 0.35, width: 15, height: 10, length: 20, insurance_value: 10, quantity: 10 });
  const packed = verifyShippingQuote(consolidated[0].token, key) as ReturnType<typeof verifyShippingQuote> & { packaging: { packages: { weightGrams: number; items: { productId: string; quantity: number }[] }[] } };
  assert.equal(packed.packaging.packages.length, 1);
  assert.equal(packed.packaging.packages[0].weightGrams, 3500, "keeps the full weight of ten packed units without adding tare again");
  assert.deepEqual(packed.packaging.packages[0].items, [{ productId: baseProduct.id, quantity: 10 }]);
  const before = requests.length;
  await assert.rejects(loaded.exports.quoteCart("01001000", [{ ...items[0], quantity: 21 }]), /até 20 unidades.*farmácia/);
  assert.equal(requests.length, before, "oversized carts never reach the provider");

  integration.settings.freeShippingPolicy = { enabled: true, maximumSubsidyCents: 1000, minimumContributionBps: 1000, variableCostReserveBps: 700, packagingCostCents: 100, costMaxAgeHours: 24 };
  integration.settings.postingLocations = [1, 3].map(serviceId => ({ serviceId, city: "Ivaté", state: "PR" }));
  integration.settings.operationalCosts = [1, 3].map(serviceId => ({ serviceId, routeKey: shippingOperationalRouteKey(integration.settings, serviceId), tripCostCents: 0, parcelsPerTrip: 1, collectionFeeCents: 0, extraInsuranceCents: 0, returnReserveCents: 0, otherFeesCents: 0 }));
  const offer: SupplierCommerceOffer = { id: "synthetic-commercial", supplier: "ANB", eanNormalized: "07891234567895", unitCostCents: 10000, available: true, stockQuantity: 30, allocationQuantity: 5, reservedQuantity: 0, committedQuantity: 0, observedAt: new Date(Date.now() - 60_000), validUntil: new Date(Date.now() + 60_000) };
  products = [{ ...baseProduct, category: "Higiene", price: "200.00", inventorySource: "DISTRIBUTOR", supplierOffers: [offer] }];
  const commercialItems = [{ productId: baseProduct.id, quantity: 1, expectedUnitPriceCents: 20000 }];
  const near = await loaded.exports.quoteCart("01001000", commercialItems);
  assert.equal(near[0].deliveryDays, 5, "Friday cutoff to Tuesday adds two business preparation days to three transit days");
  assert.equal(verifyShippingQuote(near[0].token, key).preparationDays, 2);
  integration.settings.preparationDays = 6;
  const longerPreparation = await loaded.exports.quoteCart("01001000", commercialItems);
  assert.equal(longerPreparation[0].deliveryDays, 9, "configured business-day minimum takes precedence");
  await assert.rejects(loaded.exports.validateOrderShipping(tx, { ...input, items: commercialItems, shippingToken: near[0].token }), /prazo de preparação mudou/);
  integration.settings.preparationDays = defaultShippingSettings.preparationDays;
  assert.equal(near[0].benefit?.customerPriceCents, 0);
  const publicToken = Buffer.from(near[0].token.split(".")[0], "base64url").toString();
  for (const hidden of ["unitCostCents", "supplierOffers", "minimumContributionBps", "variableCostReserveBps"]) assert.equal(publicToken.includes(hidden), false);
  const commercialInput = { ...input, items: commercialItems, shippingToken: near[0].token };
  await loaded.exports.validateOrderShipping(tx, commercialInput);
  await assert.rejects(loaded.exports.validateOrderShipping(tx, { ...commercialInput, cashbackRedeemCents: 1 }), /descontos ou as condições/);
  offer.validUntil = new Date(Date.now() - 1);
  await assert.rejects(loaded.exports.validateOrderShipping(tx, commercialInput), /condições do frete mudaram/, "expired acquisition cost revokes the subsidy before order creation");
  offer.validUntil = new Date(Date.now() + 60_000);
  providerPrice = "30.00";
  const far = await loaded.exports.quoteCart("69005070", commercialItems);
  assert.equal(requests.at(-1)?.to?.postal_code, "69005070");
  assert.equal(far[0].priceCents, 3000);
  assert.equal(far[0].benefit?.customerPriceCents, 2000, "a costly destination never bypasses the subsidy cap");
  const legacy = { ...verifyShippingQuote(near[0].token, key) };
  delete legacy.benefit; delete legacy.economicPriceCents; delete legacy.discountCents;
  await assert.rejects(loaded.exports.validateOrderShipping(tx, { ...commercialInput, shippingToken: signShippingQuote(legacy, key) }), /condições do frete mudaram/, "old quotes require fresh customer consent");

  env.SUPERFRETE_API_TOKEN = "synthetic-superfrete-token";
  env.SUPERFRETE_ENABLED = "true";
  products = [{ ...baseProduct, category: "Higiene", shippingProfile: { ...profile, cargoKinds: ["general"] } } as typeof baseProduct];
  const combined = await loaded.exports.quoteCart("01001000", items);
  assert.equal(superFreteRequests, 1);
  const alternatives = combined.filter(option => option.serviceId === 1);
  assert.deepEqual(Array.from(alternatives, option => option.provider), ["melhor-envio", "superfrete"]);
  const superFrete = alternatives[1];
  const payload = verifyShippingQuote(superFrete.token, key);
  assert.equal(payload.provider, "superfrete");
  assert.equal(payload.benefit?.customerPriceCents, 850);
  assert.equal(superFrete.token.includes(env.SUPERFRETE_API_TOKEN), false);
  const accepted = await loaded.exports.validateOrderShipping(tx, { ...input, shippingToken: superFrete.token }) as typeof payload;
  assert.equal(accepted.provider, "superfrete");
  assert.equal(accepted.postingLocation?.pointName, "AC Ivaté");
  await assert.rejects(loaded.exports.validateOrderShipping(tx, { ...input, shippingToken: superFrete.token,
    address: { ...input.address!, postalCode: "41219620" } }), /carrinho ou o CEP mudou/);
  env.SUPERFRETE_ENABLED = "false";
  await assert.rejects(loaded.exports.validateOrderShipping(tx, { ...input, shippingToken: superFrete.token }), /não aceita os itens/);
  assert.equal((await loaded.exports.quoteCart("01001000", items)).some(option => option.provider === "superfrete"), false);
  assert.equal(superFreteRequests, 1);
});
