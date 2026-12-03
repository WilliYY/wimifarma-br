import assert from "node:assert/strict";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test, { after, before } from "node:test";
import type { PublicPmcReference } from "@/features/products/cmed-reference";
import { ProductPmcPrice } from "./product-pmc";

const previousReact = Reflect.get(globalThis, "React");
before(() => { Reflect.set(globalThis, "React", React); });
after(() => {
  if (previousReact === undefined) Reflect.deleteProperty(globalThis, "React");
  else Reflect.set(globalThis, "React", previousReact);
});

const reference: PublicPmcReference = {
  amountCents: 1000, column: "PMC 18 %", publishedOn: "2026-10-29",
  sourceUrl: "https://www.gov.br/anvisa/pt-br", presentation: "Apresentação sintética",
  laboratory: "Laboratório sintético", registration: "1234567890123", rates: [],
};

test("referência neutra permanece oculta sem autorização do consumidor", () => {
  assert.equal(renderToStaticMarkup(createElement(ProductPmcPrice, { reference })), "");
});

test("PMC aparece com rótulo visível sem riscado ou selo de promoção", () => {
  const price = renderToStaticMarkup(createElement(ProductPmcPrice, { reference, showReference: true }));
  assert.match(price, /PMC de referência/);
  assert.match(price, /R\$\s*10,00/);
  assert.match(price, /Não é preço anterior da loja/);
  assert.doesNotMatch(price, /<s>|<del>|line-through|OFF|>De /);
});
