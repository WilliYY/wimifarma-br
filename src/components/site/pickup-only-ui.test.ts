import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import vm from "node:vm";
import { createRequire } from "node:module";

test("retirada exclusiva aparece na ficha/cartão e oculta entrega e endereço no checkout misto", async () => {
  const compiled = await build({ stdin: { contents: `
    import React from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    import { DeliveryEstimator } from './src/components/site/delivery-estimator';
    import { CheckoutDeliveryStep } from './src/components/site/checkout-delivery-step';
    import { CatalogShippingProvider, CatalogShippingButton } from './src/components/site/catalog-shipping-preview';
    export const detail=()=>renderToStaticMarkup(React.createElement(DeliveryEstimator,{product:fixture.product,initialPostalCode:'87525000'}));
    export const card=()=>renderToStaticMarkup(React.createElement(CatalogShippingProvider,null,React.createElement(CatalogShippingButton,{product:fixture.product})));
    export const checkout=()=>renderToStaticMarkup(React.createElement(CheckoutDeliveryStep,{address:{postalCode:'87525000',street:'',number:'',neighborhood:'',complement:'',city:'',state:''},fulfillmentMethod:'DELIVERY',onAddress:()=>{},onMethod:()=>{},onShipping:()=>{}}));
  `, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, platform: "node", format: "cjs", packages: "external", jsx: "automatic", plugins: [{ name: "pickup-ui-fixture", setup(builder) {
    builder.onResolve({ filter: /components\/site\/cart-provider$|^\.\/cart-provider$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const useCart=()=>({items:fixture.items,hydrated:true});" }));
  } }] });
  const product = { id: "synthetic-pickup", name: "Produto sintético", slug: "produto-sintetico", stock: 10, category: "Higiene",
    requiresPrescription: false, isPopularPharmacy: false, imageUrl: null, unitPriceCents: 1600, originalPriceCents: null, pickupOnly: true };
  const fixture = { product, items: [{ ...product, quantity: 1 }, { ...product, id: "synthetic-normal", pickupOnly: false, quantity: 1 }] };
  const loaded = { exports: {} as { detail(): string; card(): string; checkout(): string } };
  vm.runInNewContext(compiled.outputFiles[0].text, { module: loaded, exports: loaded.exports, require: createRequire(import.meta.url), process, console, URL, setTimeout, clearTimeout, fixture });
  const detail = loaded.exports.detail();
  assert.match(detail, /Somente retirada na farmácia/);
  assert.doesNotMatch(detail, /Entrega local grátis|name="postalCode"/);
  const card = loaded.exports.card();
  assert.match(card, /Somente retirada/);
  assert.doesNotMatch(card, /Ver frete/);
  const checkout = loaded.exports.checkout();
  assert.match(checkout, /somente para retirada/);
  assert.match(checkout, /value="PICKUP"/);
  assert.doesNotMatch(checkout, /value="DELIVERY"|name="postalCode"|Entrega local grátis/);
});
