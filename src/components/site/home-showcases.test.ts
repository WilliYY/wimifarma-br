import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

test("home ordena as duas fileiras MIP antes das marcas e mantém vitrines, carrinho e frete compartilhado", async () => {
  const captureRoot = process.env.HOME_SHOWCASES_CAPTURE_ROOT;
  const css = (await postcss([tailwind()]).process(readFileSync("src/app/globals.css", "utf8"), { from: "src/app/globals.css" })).css;
  const mocks: Record<string, string> = {
    "next/link": "import React from 'react';export default ({children,...props})=><a {...props}>{children}</a>;",
    "next/image": "import React from 'react';export default ({alt,priority,fill,sizes,...props})=><img alt={alt} {...props}/>;",
    "next/navigation": "export const useRouter=()=>({push:()=>{}});",
    "@/hooks/use-club-summary": "export const useClubSummary=()=>({guest:true,loading:false,joining:false,error:null,summary:null});",
    "@/components/site/brand-carousel": "import React from 'react';export const BrandCarousel=()=> <section data-brands-fixture/>;",
    "@/components/site/home-media-gallery": "export const HomeMediaGallery=()=>null;",
    "@/components/site/pix-discount-banner": "import React from 'react';export const PixDiscountBanner=()=> <section data-pix-fixture/>;",
    "@/components/site/hero-product-stage": "export const HeroProductStage=()=>null;",
    "./home-shortcuts.module.css": "export default {};",
    "./customer-reviews.module.css": "export default {};",
  };
  const bundle = await build({ stdin: { contents: `import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {CartProvider,useCart} from './src/components/site/cart-provider';
    import {HomePage} from './src/components/site/home-page';
    import {buildHomeCollections} from './src/features/products/home-collections';
    const withOtc=location.search.includes('otc');
    const products=Array.from({length:120},(_,i)=>({id:'synthetic-'+i,name:'Produto sintético '+i,slug:'synthetic-'+i,
      imageUrl:'/uploads/products/synthetic-'+i+'.webp',price:String(withOtc&&i<45?50+i:i+1),promotionalPrice:i%2===0?String((withOtc&&i<45?50+i:i+1)*0.9):null,brand:'Marca sintética',
      category:withOtc&&i<45?'Medicamentos':'Higiene',stock:20,requiresPrescription:false,prescriptionType:'UNREVIEWED',
      isPopularPharmacy:false,activeIngredients:[],searchTerms:[],
      catalogClassification:withOtc&&i<45?{kind:'MEDICINE',medicineClass:'OTHER',ethical:false,otc:true}:{kind:'HYGIENE',medicineClass:'UNCLASSIFIED',ethical:false,otc:false}}));
    const collections=buildHomeCollections(products,new Set(products.map(p=>p.imageUrl)),new Date('2026-10-19T12:00:00Z'));
    function CartState(){const cart=useCart();return <output hidden data-testid="cart-state">{JSON.stringify(cart.items)}</output>};createRoot(document.getElementById('root')).render(<CartProvider><CartState/><HomePage collections={collections} shortcuts={[]} customerReviews={[]}/></CartProvider>);`, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, outfile: "fixture.js", platform: "browser", format: "esm", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "home-showcases-fixture", setup(builder) {
      builder.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: "fixture" } : undefined);
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: mocks[args.path], loader: "tsx", resolveDir: process.cwd() }));
    } }] });
  const completeCss = css + "\n" + bundle.outputFiles.filter(file => file.path.endsWith(".css")).map(file => file.text).join("\n");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3195") return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>#root>section:first-child,#root>section[aria-labelledby="customer-reviews-title"],#root>section:last-child{display:none}</style><div id="root"></div><script type="module" src="/fixture.js"></script>' });
      if (url.pathname === "/fixture.css") return route.fulfill({ contentType: "text/css", body: completeCss });
      if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: bundle.outputFiles.find(file => file.path.endsWith(".js"))!.text });
      if (url.pathname === "/brand/logo-wimifarma.svg") return route.fulfill({ contentType: "image/svg+xml", body: readFileSync(join(process.cwd(), "public/brand/logo-wimifarma.svg")) });
      if (url.pathname.startsWith("/uploads/products/synthetic-")) return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><rect x="55" y="10" width="130" height="140" rx="12" fill="#f1f5f9"/><text x="120" y="70" text-anchor="middle" font-size="14">Produto</text><text x="120" y="90" text-anchor="middle" font-size="14">sintético</text></svg>' });
      if (url.pathname === "/api/miauby/carrinho") return route.fulfill({ json: {} });
      return route.abort();
    });
    for (const withOtc of [false, true]) {
      await page.goto(`http://127.0.0.1:3195/${withOtc ? "?otc" : ""}`);
      await expect(page.locator("#home-care")).toBeVisible();
      const care = page.locator("#home-care").locator("xpath=ancestor::section[1]");
      await expect(care.getByRole("heading", { name: "Cuidados para o dia a dia 🌸", exact: true })).toBeVisible();
      await expect(care.getByText("Beleza", { exact: true })).toBeVisible();
      await expect(care.getByText(/produtos? selecionados?/)).toHaveCount(0);
      await expect(care.getByRole("button", { name: /Ver produtos anteriores:|Ver próximos produtos:/ })).toHaveCount(0);
      await expect(care.getByRole("link", { name: "Ver catálogo", exact: true })).toHaveAttribute("href", "/catalogo?grupo=beauty&ordem=preco-asc");
      for (const [id, title, eyebrow, href] of [
        ["home-affordable", "Menores preços 💛", "Economia", "/catalogo?ordem=preco-asc"],
      ]) {
        const section = page.locator(`#${id}`).locator("xpath=ancestor::section[1]");
        await expect(section.getByRole("heading", { name: title, exact: true })).toBeVisible();
        await expect(section.getByText(eyebrow, { exact: true })).toBeVisible();
        await expect(section.getByText(/produtos? selecionados?/)).toHaveCount(0);
        await expect(section.getByRole("button", { name: /Ver produtos anteriores:|Ver próximos produtos:/ })).toHaveCount(0);
        await expect(section.getByRole("link", { name: "Ver catálogo", exact: true })).toHaveAttribute("href", href);
      }
      for (const title of ["Dia do Genérico Barato", "Dia do Idoso", "Dia do Bebê", "Cuidado para cada fase."]) {
        await expect(page.getByText(title, { exact: true })).toHaveCount(0);
      }
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 1000 });
        const order = await page.locator("#root>section").evaluateAll(sections => sections.flatMap(section => {
          const carousel = section.querySelector("#home-care,#home-affordable");
          return section.querySelector("[data-medicine-rail]") ? ["medicines"] : section.hasAttribute("data-brands-fixture") ? ["brands"] : section.hasAttribute("data-pix-fixture") ? ["pix"] : carousel ? [carousel.id] : section.querySelector("#club-banner-title") ? ["club"] : [];
        }));
        assert.deepEqual(order, [...(withOtc ? ["medicines"] : []), "brands", "home-care", "pix", "home-affordable", "club"]);
        await expect(page.locator("[data-medicine-rail]")).toHaveCount(withOtc ? 2 : 0);
        if (withOtc) {
          for (const row of await page.locator("[data-medicine-rail]").all()) await expect(row.locator('[data-copy="original"]')).toHaveCount(20);
          const ids = await page.locator('[data-medicine-rail] [data-copy="original"]').evaluateAll(cards => cards.map(card => (card as HTMLElement).dataset.productId));
          assert.equal(new Set(ids).size, 40);
        }
        await expect(page.locator("#home-otc")).toHaveCount(0);
        for (const id of ["home-care", "home-affordable"]) {
          const section = page.locator(`#${id}`).locator("xpath=ancestor::section[1]");
          const heading = (await section.getByRole("heading").boundingBox())!;
          const link = (await section.getByRole("link", { name: "Ver catálogo", exact: true }).boundingBox())!;
          assert.ok(link.x + link.width > heading.x + heading.width - 2, "Ver catálogo fica no canto direito");
          assert.ok(link.height >= 44, "Atalho mantém área de toque acessível");
        }
        const products = await page.locator("[data-home-product-card] a[href^='/produto/']").evaluateAll(links => links.map(link => link.getAttribute("href")));
        assert.equal(new Set(products).size, products.length);
        if (width < 640) {
          const rail = await page.locator("#home-care").boundingBox();
          const second = await page.locator("#home-care [data-home-product-card]").nth(1).boundingBox();
          assert.ok(rail && second && second.x + second.width <= rail.x + rail.width + 1, "dois cartões completos devem caber no mobile");
        }
        const photoTops = await page.locator("#home-care [data-product-photo]").evaluateAll(photos => photos.map(photo => photo.getBoundingClientRect().y));
        assert.ok(Math.max(...photoTops) - Math.min(...photoTops) < 1, "selos com e sem OFF devem manter as fotos alinhadas");
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (captureRoot && !withOtc) {
          mkdirSync(captureRoot, { recursive: true });
          await page.screenshot({ path: join(captureRoot, `banner-entre-vitrines-${width}.png`), fullPage: true });
        }
      }
    }
    const requests: unknown[] = [];
    await page.route("**/api/fretes/estimativa", route => {
      requests.push(route.request().postDataJSON());
      return route.fulfill({ json: { data: { mode: "available", options: [{ provider: "melhor-envio", serviceId: 1, carrier: "Correios", service: "PAC", priceCents: 1875, deliveryDays: 4 }] } } });
    });
    const cartBefore = await page.evaluate(() => document.querySelector('[data-testid="cart-state"]')!.textContent);
    for (const selector of ["#home-care", '[data-medicine-rail] [data-copy="original"]', "#home-affordable"]) {
      const card = page.locator(`${selector} article`).first();
      const productId = (await card.getByRole("link").getAttribute("href"))!.split("/").at(-1);
      const opener = card.getByRole("button", { name: /^Ver frete de / });
      await expect(opener).toHaveCount(1);
      await expect(opener).toHaveText("Ver frete");
      await expect(card.getByText(/Frete grátis/)).toHaveCount(0);
      await expect(opener).not.toHaveAccessibleName(/grátis/);
      await expect(opener).toHaveAccessibleDescription(/Valores e benefícios dependem do CEP, pedido e modalidade/);
      await opener.click();
      await expect(page.getByRole("dialog", { name: "Frete e prazo" })).toHaveCount(1);
      const cep = page.getByRole("textbox", { name: "CEP", exact: true });
      await expect(cep).toHaveValue(selector === "#home-care" ? "" : "80010-000");
      await cep.fill("80010-000");
      assert.equal(requests.length, 0, "abrir ou preencher o diálogo não consulta a API");
      if (selector === "#home-affordable") {
        await page.getByRole("button", { name: "Consultar", exact: true }).click();
        await expect.poll(() => requests.length).toBe(1);
        assert.deepEqual(requests[0], { postalCode: "80010000", productId, quantity: 1 });
        await expect(page.getByRole("status")).toContainText("PAC");
        await expect(page.getByRole("status")).toContainText("18,75");
        await expect(page.getByText("Frete grátis nesta cotação", { exact: true })).toHaveCount(0);
      }
      await page.getByRole("button", { name: "Fechar", exact: true }).click();
      await expect(opener).toBeFocused();
    }
    assert.equal(await page.evaluate(() => document.querySelector('[data-testid="cart-state"]')!.textContent), cartBefore);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
