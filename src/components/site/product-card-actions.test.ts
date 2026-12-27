import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { chromium, expect, type Page } from "@playwright/test";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

const origin = "http://127.0.0.1:3196";
const quantityLabel = "Quantidade de unidades de Produto sintético";

const bundle = build({
  stdin: {
    contents: `import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {CartProvider,useCart} from './src/components/site/cart-provider';
      import {CartStorage} from './src/components/site/cart-storage';
      import {Toaster} from 'sonner';
      import {PublicProductCard} from './src/components/site/public-product-card';
      import {ProductPurchasePanel} from './src/components/site/product-purchase-panel';
      import {ProductPmcDetails} from './src/components/site/product-pmc';
      const kind=new URLSearchParams(location.search).get('kind');
      const product={id:'synthetic-product',slug:'produto-sintetico',name:kind==='detail-kit'?'Kit Elmex Sensitive 2 × 110 g':kind==='soap'?'Sabonete sintético 90 g':'Produto sintético',
        imageUrl:kind==='photo-grid'?'/fixture-product.svg':null,category:'Produto',brand:'Marca sintética',activeIngredients:[],searchTerms:[],
        price:kind==='soap'?'3.44':kind==='promotion'||kind==='pmc-above'||kind.includes('promotion')?'100.00':kind==='tiny'?'0.17':kind==='penny'?'0.01':'6.87',
        promotionalPrice:kind==='promotion'||kind==='pmc-above'||kind.includes('promotion')?'80.00':null,isPopularPharmacy:false,requiresPrescription:kind==='restricted'||kind==='detail-restricted',
        prescriptionType:kind==='restricted'||kind==='detail-restricted'?'CONTROLLED':kind.startsWith('pmc')&&!kind.startsWith('pmc-rx')?'UNREVIEWED':'ORDINARY',stock:kind==='unavailable'||['detail-unavailable','detail-restricted','detail-pickup'].includes(kind)?0:['demand','detail-stock-drop'].includes(kind)?1:kind==='detail-three'?3:15,
        ...(kind.startsWith('pmc')?{requiresPrescription:kind.startsWith('pmc-rx'),catalogClassification:{kind:'MEDICINE',medicineClass:'GENERIC',ethical:false,otc:!kind.startsWith('pmc-rx')},
          pmcReference:{amountCents:kind==='pmc-above'?7000:kind.includes('promotion')?20000:1000,column:'PMC 0 %',publishedOn:'2026-10-09',sourceUrl:'https://www.gov.br/anvisa/pt-br/assuntos/medicamentos/cmed/precos/arquivos/lista_pmc__20261009_115232671.xlsx/@@download/file',presentation:'10 MG COM X 10',laboratory:'Laboratório sintético',registration:'1234567890123',rates:[{label:'PMC 0 %',cents:1000},{label:'PMC 19,5 %',cents:1250},{label:'PMC 19,5 %  ALC',cents:1200}]}}:{}),
        pickupRequiresConfirmation:kind==='detail-pickup',inventorySource:kind==='demand'?'DISTRIBUTOR':'PHARMACY',supplierDemandAllowed:kind==='demand'};
      const cartProduct={...product,unitPriceCents:687,originalPriceCents:null};
      if(kind==='detail-stock-drop') {
        new CartStorage(localStorage).commit({type:'add',product:{...cartProduct,stock:3},quantity:3});
      }
      const addToOtherCart=(cart,id)=>cart.commit({type:'add',product:{...cartProduct,id},quantity:1});
      if(kind==='cart-limit') {
        const cart=new CartStorage(localStorage);
        for(let i=0;i<30;i++) addToOtherCart(cart,'other-'+i);
      }
      window.removeFromAnotherCart=(id=product.id,replacement)=>{
        const cart=new CartStorage(localStorage);
        cart.commit({type:'remove',productId:id});
        if(replacement) addToOtherCart(cart,replacement);
      };
      const cards=kind==='diaper-grid'?[
        {...product,id:'diaper-78',slug:'fralda-78',name:'Fralda sintética M 78 unidades',brand:'Marca sintética',category:'Fraldas infantis',prescriptionType:'UNREVIEWED',price:'116.73'},
        {...product,id:'diaper-88',slug:'fralda-88',name:'Fralda sintética M 88 unidades',brand:'Marca sintética',category:'Fraldas infantis',prescriptionType:'UNREVIEWED',price:'130.00',promotionalPrice:'117.98'},
        {...product,id:'diaper-kit',slug:'kit-fralda',name:'Kit Fralda sintética 2 pacotes 78 unidades',brand:'Marca sintética',category:'Fraldas infantis',prescriptionType:'UNREVIEWED',price:'199.90'},
      ]:(kind==='grid'||kind==='large-grid'||kind==='pmc-grid'||kind==='photo-grid')?[
        {...product,prescriptionType:'UNREVIEWED',price:kind==='large-grid'?'1299.90':'6.90',promotionalPrice:kind==='large-grid'?'999.99':'4.99',cashbackEnabled:true,cashbackRateBps:200},
        {...product,id:'synthetic-demand',slug:'sob-demanda',name:'Tadalafila 20 mg 4 comprimidos revestidos',price:kind==='large-grid'?'0.01':'4.85',inventorySource:'DISTRIBUTOR',supplierDemandAllowed:true,
          brand:'EUROFARMA LABORATÓRIOS S.A',activeIngredients:['Composição sintética longa para conferir a linha de detalhes']},
        {...product,id:'synthetic-generic',slug:'generico-sintetico',name:'Loratadina 10 mg 12 comprimidos',brand:'BIOLAB SANUS FARMACÊUTICA LTDA',price:'19.90',requiresPrescription:true,prescriptionType:'ORDINARY',cashbackEnabled:true,cashbackRateBps:100,
          catalogClassification:{kind:'MEDICINE',medicineClass:'GENERIC',ethical:true,otc:false}},
        {...product,id:'synthetic-similar',slug:'similar-sintetico',name:'Tadalafila 5 mg 30 comprimidos revestidos',brand:'MULTILAB INDUSTRIA E COMERCIO DE PRODUTOS FARMACEUTICOS LTDA',price:'12.90',requiresPrescription:true,prescriptionType:kind==='large-grid'?'CONTROLLED':'ORDINARY',cashbackEnabled:true,cashbackRateBps:100,
          catalogClassification:{kind:'MEDICINE',medicineClass:'SIMILAR',ethical:true,otc:false}}
      ]:[product];
      function CartState(){const cart=useCart();return <output hidden data-testid="cart-state">{JSON.stringify(cart.items)}</output>};createRoot(document.getElementById('root')).render(kind==='pmc-details'?<ProductPmcDetails reference={product.pmcReference}/>:<CartProvider><CartState/>{kind==='cart-limit'&&<Toaster/>}{kind.startsWith('detail-')?<ProductPurchasePanel product={cartProduct}/>:cards.map(item=><PublicProductCard key={item.id} product={item} variant={kind.endsWith('compact')?'medicine-rail':'default'} weeklyOffer={kind==='pmc-weekly'}/>)}</CartProvider>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  platform: "browser",
  format: "esm",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "product-card-fixture", setup(builder) {
    const mocks: Record<string, string> = {
      "next/navigation": "export const useRouter=()=>({push:path=>{window.lastNavigation=path;}});",
      "next/link": "import React from 'react';export default ({children,...props})=><a {...props}>{children}</a>;",
      "next/image": "import React from 'react';export default ({alt,...props})=><img alt={alt} {...props}/>;",
    };
    builder.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: "fixture" } : undefined);
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: mocks[args.path], loader: "tsx", resolveDir: process.cwd() }));
  } }],
});

let css: Promise<string> | undefined;

function fixtureStyles(enabled: boolean) {
  if (!enabled) return Promise.resolve("");
  return css ??= postcss([tailwind()]).process(readFileSync("src/app/globals.css", "utf8"), { from: "src/app/globals.css" }).then(result => result.css);
}

async function fixture(run: (page: Page) => Promise<void>, kind = "physical") {
  const script = (await bundle).outputFiles[0].text;
  const styles = await fixtureStyles(Boolean(process.env.PRODUCT_CARD_CAPTURE_ROOT) || kind.endsWith("grid") || kind.startsWith("pmc"));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: `<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>${kind.endsWith("grid") ? '#root{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:minmax(0,1fr);gap:12px;max-width:960px;margin:16px auto;padding:0 12px}@media(min-width:900px){#root{grid-template-columns:repeat(3,minmax(0,1fr))}}' : '#root{width:min(280px,calc(50vw - 24px));margin:24px}'}${kind === "large-grid" ? '#root{max-width:648px}' : ''}</style><div id="root"></div><script type="module" src="/fixture.js"></script>` });
      if (url.pathname === "/fixture.css") return route.fulfill({ contentType: "text/css", body: styles });
      if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script });
      if (url.pathname === "/fixture-product.svg") return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="200"><rect x="3" y="3" width="114" height="194" rx="8" fill="#f1f5f9" stroke="#b70c32" stroke-width="4"/><text x="60" y="95" text-anchor="middle" font-size="12">Produto</text><text x="60" y="112" text-anchor="middle" font-size="12">sintético</text></svg>' });
      if (url.pathname === "/api/miauby/carrinho") return route.fulfill({ json: {} });
      return route.abort();
    });
    await page.goto(`${origin}/?kind=${kind}`);
    await run(page);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

async function expectCartQuantity(page: Page, quantity: number) {
  await expect.poll(() => page.evaluate(() => JSON.parse(document.querySelector('[data-testid="cart-state"]')!.textContent ?? "[]")[0]?.quantity)).toBe(quantity);
}

async function buyAfterExternalRemoval(button: ReturnType<Page["getByRole"]>) {
  await button.evaluate(element => {
    // Simulate another cart writing to storage before this tab receives its storage event.
    (window as unknown as { removeFromAnotherCart(): void }).removeFromAnotherCart();
    (element as HTMLButtonElement).click();
  });
}

test("fraldas mostram preço do pacote e por fralda sem mudar compra, promoção ou alinhamento", async () => {
  await fixture(async page => {
    const cards = page.getByRole("article");
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(cards.nth(0).getByText(/R\$\s*1,50 por fralda/)).toBeVisible();
      await expect(cards.nth(1).getByText(/R\$\s*1,34 por fralda/)).toBeVisible();
      await expect(cards.nth(0).getByRole("group", { name: "Preço do pacote com 78 fraldas" })).toContainText(/R\$\s*116,73/);
      await expect(cards.nth(1).getByRole("group", { name: "Preço do pacote com 88 fraldas" })).toContainText(/R\$\s*117,98/);
      await expect(cards.nth(2).getByText("Para 1 kit.", { exact: true })).toBeVisible();
      assert.equal(await cards.nth(2).getByText(/por fralda/).count(), 0);
      const geometry = await cards.evaluateAll(elements => elements.map(element => {
        const price = element.querySelector('[role="group"]')!;
        const unit = price.querySelector("p")!;
        return { cardHeight: element.getBoundingClientRect().height, priceTop: price.getBoundingClientRect().top - element.getBoundingClientRect().top, fits: unit.scrollWidth <= unit.clientWidth && unit.scrollHeight <= 16 };
      }));
      assert.ok(geometry.every(item => item.fits), `comparativo cortado em ${width}px`);
      assert.ok(Math.max(...geometry.map(item => item.cardHeight)) - Math.min(...geometry.map(item => item.cardHeight)) < 1);
      assert.ok(Math.max(...geometry.map(item => item.priceTop)) - Math.min(...geometry.map(item => item.priceTop)) < 1);
      const captureRoot = process.env.PRODUCT_CARD_CAPTURE_ROOT;
      if (captureRoot) {
        mkdirSync(captureRoot, { recursive: true });
        await page.screenshot({ path: join(captureRoot, `diaper-${width}.png`), fullPage: true });
      }
    }
    await cards.nth(1).getByRole("button", { name: "Adicionar", exact: true }).click();
    const cart = await page.evaluate(() => JSON.parse(document.querySelector('[data-testid="cart-state"]')!.textContent ?? "[]"));
    assert.equal(cart[0].unitPriceCents, 11798);
    assert.equal(cart[0].quantity, 1);
  }, "diaper-grid");
});

test("cards compactos mantêm benefícios fora do preço e altura uniforme sem espaços excessivos", async () => {
  await fixture(async page => {
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(4);
    await expect(cards.nth(2).getByText(/cashback/)).toHaveCount(0);
    await expect(cards.nth(3).getByText(/cashback/)).toHaveCount(0);
    const title = cards.first().getByRole("link", { name: "Ver Produto sintético · Marca sintética", exact: true });
    await expect(title).toHaveText("Produto sintético Marca sintética");
    await expect(title.locator(".font-black")).toHaveText("Marca sintética");
    const eurofarma = cards.nth(1).getByRole("link");
    await expect(eurofarma).toHaveText("Tadalafila 20 mg 4 comp. rev. EUROFARMA");
    await expect(eurofarma).toHaveAttribute("title", "Tadalafila 20 mg 4 comprimidos revestidos · EUROFARMA LABORATÓRIOS S.A");
    await expect(eurofarma).toHaveAttribute("aria-label", "Ver Tadalafila 20 mg 4 comprimidos revestidos · EUROFARMA LABORATÓRIOS S.A");
    await expect(cards.nth(2).getByRole("link")).toHaveText("Loratadina 10 mg 12 comp. BIOLAB");
    const multilab = cards.nth(3).getByRole("link");
    await expect(multilab).toHaveText("Tadalafila 5 mg 30 comp. rev. MULTILAB");
    await expect(multilab).toHaveAttribute("title", "Tadalafila 5 mg 30 comprimidos revestidos · MULTILAB INDUSTRIA E COMERCIO DE PRODUTOS FARMACEUTICOS LTDA");
    await expect(title.locator(".line-clamp-3")).toHaveCount(1);
    const compositionText = "Composição sintética longa para conferir a linha de detalhes";
    const composition = cards.nth(1).getByText(compositionText, { exact: true });
    await expect(composition).toHaveText(compositionText);
    await expect(composition).toHaveAttribute("title", compositionText);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(composition).toBeVisible();
      const compositionGeometry = await composition.evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const text = range.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return {
          fits: element.scrollHeight <= element.clientHeight && element.scrollWidth <= element.clientWidth,
          visibleText: text.top >= box.top && text.bottom <= box.bottom && text.left >= box.left && text.right <= box.right,
        };
      });
      assert.ok(compositionGeometry.fits && compositionGeometry.visibleText, `composição foi recortada em ${width}px`);
      if (width === 390) {
        for (const link of [eurofarma, multilab]) {
          const titleBox = await link.boundingBox();
          const brandBox = await link.locator(".font-black").boundingBox();
          assert.ok(titleBox && brandBox);
          assert.ok(brandBox.y >= titleBox.y && brandBox.y + brandBox.height <= titleBox.y + titleBox.height, "marca deve caber no título de três linhas em 390px");
          assert.ok(brandBox.x >= titleBox.x && brandBox.x + brandBox.width <= titleBox.x + titleBox.width, "marca não deve ser cortada horizontalmente");
        }
      }
      const sizes = await cards.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
      if (process.env.PRODUCT_CARD_CAPTURE_ROOT) {
        mkdirSync(process.env.PRODUCT_CARD_CAPTURE_ROOT, { recursive: true });
        await page.screenshot({ path: join(process.env.PRODUCT_CARD_CAPTURE_ROOT, `cards-compactos-${width}.png`), fullPage: true });
      }
      assert.ok(Math.max(...sizes) <= 520, `cards ainda longos em ${width}px: ${sizes.join(", ")}`);
      await expect(cards.getByText(/Consulte seu CEP para frete grátis|Consulte os detalhes|^Frete grátis$/)).toHaveCount(0);
      assert.ok(Math.max(...sizes) - Math.min(...sizes) < 1, `benefícios alteraram altura em ${width}px`);
      const first = cards.nth(0);
      const off = await first.getByText("27% OFF", { exact: true }).boundingBox();
      const badgeRow = await first.locator("[data-product-badges]").boundingBox();
      const photo = await first.locator("[data-product-photo]").boundingBox();
      const cashback = await first.getByText(/cashback/).boundingBox();
      const price = await first.getByRole("group", { name: "Preço do produto", exact: true }).boundingBox();
      const controls = await first.locator("[data-product-controls]").boundingBox();
      assert.ok(off && badgeRow && photo && cashback && price && controls);
      assert.ok(off.y >= badgeRow.y && off.y + off.height <= photo.y, `OFF sobrepôs a foto em ${width}px`);
      assert.ok(photo.y + photo.height <= cashback.y, `cashback sobrepôs a foto em ${width}px`);
      await expect(first.getByText(/Pix/)).toHaveCount(0);
      assert.ok(cashback.y + cashback.height <= price.y, `cashback alongou a área de preço em ${width}px`);
      assert.ok(price.height <= 120 && controls.y - (price.y + price.height) <= 16, `espaço excessivo antes das ações em ${width}px`);
      const note = await first.getByText("Para 1 unidade.", { exact: true }).boundingBox();
      assert.ok(note && note.y + note.height <= controls.y, `condição unitária sobrepôs as ações em ${width}px`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await expect(first.getByText(/R\$\s*0,10/)).toBeVisible();
    }
  }, "grid");
});

test("foto usa a área útil compacta sem recortar ou deformar a embalagem", async () => {
  await fixture(async page => {
    const first = page.getByRole("article").first();
    const image = first.getByRole("img");
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBe(120);
      assert.equal(await image.evaluate(element => getComputedStyle(element).objectFit), "contain");
      const bounds = await image.boundingBox();
      const card = await first.boundingBox();
      assert.ok(bounds && card && bounds.height >= 104 && bounds.height <= 144);
      assert.ok(bounds.x >= card.x && bounds.x + bounds.width <= card.x + card.width);
      const buy = first.getByRole("button", { name: "Comprar", exact: true });
      assert.ok((await buy.boundingBox())!.height >= 44);
      if (process.env.PRODUCT_CARD_CAPTURE_ROOT) {
        await page.screenshot({ path: join(process.env.PRODUCT_CARD_CAPTURE_ROOT, `cards-fotos-${width}.png`), fullPage: true });
      }
    }
  }, "photo-grid");
});

test("preço real maior não sobrepõe condição unitária ou ações em tela estreita", async () => {
  await fixture(async page => {
    const first = page.getByRole("article").first();
    for (const width of [320, 390, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      const prices = first.getByRole("group", { name: "Preço do produto", exact: true });
      const regular = await prices.getByText(/R\$\s*999,99/, { exact: true }).boundingBox();
      const unit = await prices.getByText("Para 1 unidade.", { exact: true }).boundingBox();
      const controls = await first.locator("[data-product-controls]").boundingBox();
      assert.ok(regular && unit && controls);
      await expect(first.getByText(/Pix/)).toHaveCount(0);
      assert.ok(regular.y + regular.height <= unit.y, `preço regular sobrepôs unidade em ${width}px`);
      assert.ok(unit.y + unit.height <= controls.y, `unidade sobrepôs ações em ${width}px`);
      assert.ok(await prices.evaluate(element => element.scrollWidth <= element.clientWidth), `preço cortado em ${width}px`);
      const sizes = await page.getByRole("article").evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
      assert.ok(Math.max(...sizes) - Math.min(...sizes) < 1, `card sem Pix/assistido alterou a altura em ${width}px`);
      if (width === 1024) assert.ok((await prices.boundingBox())!.width <= 176, "fixture deve cobrir a coluna estreita da busca");
    }
  }, "large-grid");
});

test("cards alinham preços e ações com promoção, cashback, fornecedor e genérico", async () => {
  await fixture(async page => {
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(4);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      if (process.env.PRODUCT_CARD_CAPTURE_ROOT) {
        mkdirSync(process.env.PRODUCT_CARD_CAPTURE_ROOT, { recursive: true });
        await page.screenshot({ path: join(process.env.PRODUCT_CARD_CAPTURE_ROOT, `cards-padrao-${width}.png`), fullPage: true });
      }
      const prices = page.getByRole("group", { name: "Preço do produto", exact: true });
      const firstPrice = await prices.nth(0).boundingBox();
      const secondPrice = await prices.nth(1).boundingBox();
      assert.ok(firstPrice && secondPrice);
      assert.ok(Math.abs(firstPrice.y - secondPrice.y) < 1, `preços desalinhados em ${width}px: ${firstPrice.y} / ${secondPrice.y}`);
      const firstBuy = await cards.nth(0).getByRole("button", { name: "Comprar", exact: true }).boundingBox();
      const secondBuy = await cards.nth(1).getByRole("button", { name: "Comprar", exact: true }).boundingBox();
      assert.ok(firstBuy && secondBuy);
      assert.ok(Math.abs(firstBuy.y - secondBuy.y) < 1, `botões desalinhados em ${width}px`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await expect(cards.nth(1).getByText("Frete grátis", { exact: true })).toHaveCount(0);
      for (const index of [2, 3]) {
        await expect(cards.nth(index).getByText("Frete grátis", { exact: true })).toHaveCount(0);
        await expect(cards.nth(index).getByText(/cashback/)).toHaveCount(0);
        await expect(cards.nth(index).getByText(/Consulte seu CEP para frete grátis/)).toHaveCount(0);
      }
    }
    assert.deepEqual(await page.evaluate(() => JSON.parse(document.querySelector('[data-testid="cart-state"]')!.textContent ?? "[]")), []);
    await cards.nth(0).getByRole("button", { name: "Adicionar", exact: true }).click();
    await expect(cards.nth(0).getByRole("textbox", { name: quantityLabel })).toHaveValue("1");
    await expect(cards.nth(1).getByRole("button", { name: "Adicionar", exact: true })).toBeVisible();
  }, "grid");
});

test("card permite digitar unidades e mantém a quantidade ao comprar e usar mais/menos", async () => {
  await fixture(async page => {
    await page.clock.install();
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    const input = page.getByRole("textbox", { name: quantityLabel });
    await expect(input).toHaveAttribute("inputmode", "numeric");
    await expect(input).toHaveAttribute("title", "Digite a quantidade de unidades (de 1 a 15)");
    await input.fill("12");
    await expectCartQuantity(page, 12);
    if (process.env.PRODUCT_CARD_CAPTURE_ROOT) {
      mkdirSync(process.env.PRODUCT_CARD_CAPTURE_ROOT, { recursive: true });
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 700 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: join(process.env.PRODUCT_CARD_CAPTURE_ROOT, `quantidade-${width}.png`) });
      }
    }
    await page.clock.fastForward(450);
    await page.getByRole("button", { name: "Aumentar Produto sintético", exact: true }).click();
    await expect(input).toHaveValue("13");
    await page.getByRole("button", { name: "Diminuir Produto sintético", exact: true }).click();
    await expect(input).toHaveValue("12");
    const buy = page.getByRole("button", { name: "Comprar", exact: true });
    await buy.click();
    await expectCartQuantity(page, 12);
    assert.equal(await page.evaluate(() => (window as unknown as { lastNavigation: string }).lastNavigation), "/checkout");
    await buyAfterExternalRemoval(buy);
    await expectCartQuantity(page, 1);
  });
});

test("ficha limita a adição ao saldo restante sem alterar a quantidade ao comprar agora", async () => {
  await fixture(async page => {
    await page.clock.install();
    const input = page.getByRole("spinbutton");
    const add = page.getByRole("button", { name: "Adicionar ao carrinho", exact: true });
    const buy = page.getByRole("button", { name: "Comprar agora", exact: true });
    await input.fill("2");
    await add.click();
    await expectCartQuantity(page, 2);
    await expect(input).toHaveAttribute("max", "1");
    await expect(input).toHaveValue("1");
    await expect(page.getByRole("button", { name: "Aumentar quantidade" })).toBeDisabled();
    await expect(page.getByText("Você pode adicionar mais 1 unidade.", { exact: true })).toBeVisible();
    await input.fill("3");
    await expect(input).toHaveValue("1");
    await expect(page.getByText("Valor de mais 1 unidade", { exact: true })).toBeVisible();
    await buy.click();
    await expectCartQuantity(page, 2);
    await page.clock.fastForward(450);
    await add.click();
    await expectCartQuantity(page, 3);
    await expect(input).toHaveCount(0);
    await expect(page.getByText("Limite de 3 unidades atingido.", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Quantidade disponível já na cesta" })).toBeDisabled();
    await page.evaluate(() => { delete (window as unknown as { lastNavigation?: string }).lastNavigation; });
    await buy.click();
    await expectCartQuantity(page, 3);
    assert.equal(await page.evaluate(() => (window as unknown as { lastNavigation: string }).lastNavigation), "/checkout");
  }, "detail-three");
});

test("ficha preserva a cesta e pede revisão quando o saldo cai de três para um", async () => {
  await fixture(async page => {
    await expectCartQuantity(page, 3);
    await expect(page.getByText("Você tem 3 unidades na cesta. O limite atual é de 1 unidade.", { exact: false })).toBeVisible();
    await expect(page.getByRole("spinbutton")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Comprar agora|Adicionar ao carrinho/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Revisar cesta" }).click();
    assert.equal(await page.evaluate(() => (window as unknown as { lastNavigation: string }).lastNavigation), "/carrinho");
    await expectCartQuantity(page, 3);
  }, "detail-stock-drop");
});

test("ficha do kit usa a quantidade selecionada na primeira compra e preserva a quantidade já na cesta", async () => {
  await fixture(async page => {
    await page.clock.install();
    const input = page.getByRole("spinbutton", { name: "Quantidade de kits de Kit Elmex Sensitive 2 × 110 g" });
    await expect(page.getByText("Total de 1 kit", { exact: true })).toBeVisible();
    await expect(input).toHaveAttribute("title", "Digite a quantidade de kits (de 1 a 15)");
    await input.fill("2");
    const buy = page.getByRole("button", { name: "Comprar agora" });
    await buy.click();
    await expectCartQuantity(page, 2);
    await input.fill("3");
    await expect(page.getByText("Valor de mais 3 kits", { exact: true })).toBeVisible();
    await expect(page.getByText("Comprar agora mantém 2 kits na cesta. Adicionar ao carrinho soma a quantidade selecionada.", { exact: true })).toBeVisible();
    await buy.click();
    await expectCartQuantity(page, 2);
    assert.equal(await page.evaluate(() => (window as unknown as { lastNavigation: string }).lastNavigation), "/checkout");
    await page.evaluate(() => { delete (window as unknown as { lastNavigation?: string }).lastNavigation; });
    await page.getByRole("button", { name: "Adicionar ao carrinho" }).click();
    await expectCartQuantity(page, 5);
    assert.equal(await page.evaluate(() => (window as unknown as { lastNavigation?: string }).lastNavigation), undefined);
    await buyAfterExternalRemoval(buy);
    await expectCartQuantity(page, 3);
    assert.equal(await page.evaluate(() => (window as unknown as { lastNavigation: string }).lastNavigation), "/checkout");
    await expect(input).toHaveAttribute("max", "12");
    await input.fill("15");
    await expect(input).toHaveValue("12");
    await expect(page.getByText("Você pode adicionar mais 12 kits.", { exact: true })).toBeVisible();
    await page.clock.fastForward(450);
    await page.getByRole("button", { name: "Adicionar ao carrinho" }).click();
    await expectCartQuantity(page, 15);
    await expect(page.getByRole("button", { name: "Quantidade disponível já na cesta" })).toBeDisabled();
    await expect(buy).toBeEnabled();
  }, "detail-kit");
});

test("Comprar usa o limite atualizado quando outra aba altera a cesta antes do clique", async () => {
  await fixture(async page => {
    const buy = page.getByRole("button", { name: "Comprar", exact: true });
    await expect(buy).toBeEnabled();
    const clickAfterChange = (removeId: string, replacement?: string) => buy.evaluate((element, { removeId, replacement }) => {
      const state = window as unknown as { removeFromAnotherCart(id: string, replacement?: string): void; lastNavigation?: string };
      state.lastNavigation = undefined;
      state.removeFromAnotherCart(removeId, replacement);
      (element as HTMLButtonElement).click();
      return state.lastNavigation;
    }, { removeId, replacement });
    assert.equal(await clickAfterChange("other-0"), "/checkout");
    await expect(page.getByRole("textbox", { name: quantityLabel })).toHaveValue("1");
    assert.equal(await clickAfterChange("synthetic-product", "other-0"), undefined);
    await expect(page.getByText("Seu carrinho ja tem 30 produtos diferentes.", { exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: quantityLabel })).toHaveCount(0);
  }, "cart-limit");
});

test("card rejeita letras, sinais e frações; normaliza vazio, zero e limite físico", async () => {
  await fixture(async page => {
    await page.clock.install();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 500));
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    const input = page.getByRole("textbox", { name: quantityLabel });
    await input.fill("3");
    for (const invalid of ["1e2", "-2", "+2", "2.5", "3,5", "abc", "1 2"]) {
      await input.fill(invalid);
      await expect(input).toHaveValue("3");
      await expectCartQuantity(page, 3);
    }
    await input.fill("");
    await expect(input).toHaveValue("");
    await input.press("Tab");
    await expect(input).toHaveValue("3");
    await expectCartQuantity(page, 3);
    await input.fill("");
    await input.pressSequentially("12");
    await expectCartQuantity(page, 12);
    await input.fill("999999999999999999999999999");
    await expect(input).toHaveValue("15");
    await expectCartQuantity(page, 15);
    await expect(page.getByRole("button", { name: "Aumentar Produto sintético", exact: true })).toBeDisabled();
    await input.fill("0");
    await expect(input).toHaveValue("1");
    await expectCartQuantity(page, 1);
    await input.fill("");
    await page.getByRole("button", { name: "Comprar", exact: true }).click();
    await expect(input).toHaveValue("1");
    await expectCartQuantity(page, 1);
    await page.getByRole("button", { name: "Diminuir Produto sintético", exact: true }).click();
    const add = page.getByRole("button", { name: "Adicionar", exact: true });
    await expect(add).toBeVisible();
    await add.click();
    await expect(input).toHaveCount(0);
    await page.clock.runFor(450);
    await page.clock.resume();
    await add.click();
    await expect(input).toHaveValue("1");
  });
});

test("card respeita compra sob demanda e seu limite de protocolo", async () => {
  await fixture(async page => {
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    const input = page.getByRole("textbox", { name: quantityLabel });
    await input.fill("25");
    await expectCartQuantity(page, 25);
    await input.fill("1000");
    await expect(input).toHaveValue("999");
    await expectCartQuantity(page, 999);
  }, "demand");
});

test("ficha indisponível oferece apenas Avise-me, sem consulta de retirada ou compra", async () => {
  await fixture(async page => {
    await expect(page.getByText("Produto indisponível", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Produto indisponível" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Avise-me quando chegar" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Consultar/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Comprar agora|Adicionar ao carrinho|Solicitar retirada/ })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Quantidade do produto" })).toHaveCount(0);
  }, "detail-unavailable");
});

test("ficha sem saldo preserva prioridade de atendimento assistido e retirada sob confirmação", async () => {
  for (const kind of ["detail-restricted", "detail-pickup"]) {
    await fixture(async page => {
      await expect(page.getByRole("button", { name: "Avise-me quando chegar" })).toHaveCount(0);
      if (kind === "detail-restricted") {
        await expect(page.getByRole("link", { name: "Consultar no WhatsApp" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Solicitar retirada" })).toHaveCount(0);
      } else {
        await expect(page.getByText("Disponibilidade a confirmar", { exact: true })).toBeVisible();
        await expect(page.getByRole("button", { name: "Solicitar retirada" })).toBeVisible();
      }
    }, kind);
  }
});

test("itens assistidos ou indisponíveis não recebem campo de compra", async () => {
  for (const kind of ["restricted", "unavailable"]) {
    await fixture(async page => {
      await expect(page.getByRole("textbox", { name: quantityLabel })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Comprar", exact: true })).toHaveCount(0);
      if (kind === "restricted") await expect(page.getByRole("link", { name: "Consultar no WhatsApp" })).toBeVisible();
      else await expect(page.getByRole("button", { name: "Avise-me quando chegar" })).toBeVisible();
      await expect(page.getByText("3% no Pix", { exact: true })).toHaveCount(0);
      await expect(page.getByText("no Pix", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Frete grátis", { exact: true })).toHaveCount(0);
    }, kind);
  }
});

test("card mostra somente o preço real do carrinho, sem antecipar Pix ou criar referência riscada", async () => {
  await fixture(async page => {
    const prices = page.getByRole("group", { name: "Preço do produto", exact: true });
    await expect(prices.locator("s")).toHaveCount(0);
    await expect(prices.locator("strong")).toHaveText(/R\$\s*3,44/);
    await expect(prices.getByText(/R\$\s*3,34/, { exact: true })).toHaveCount(0);
    await expect(prices.getByText("Para 1 unidade.", { exact: true })).toBeVisible();
    await expect(page.getByRole("article").getByText(/Pix/)).toHaveCount(0);
    if (process.env.PRODUCT_CARD_CAPTURE_ROOT) {
      mkdirSync(process.env.PRODUCT_CARD_CAPTURE_ROOT, { recursive: true });
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 760 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: join(process.env.PRODUCT_CARD_CAPTURE_ROOT, `preco-pix-${width}.png`), fullPage: true });
      }
    }
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    await expectCartQuantity(page, 1);
    await expect(page.getByRole("textbox", { name: "Quantidade de unidades de Sabonete sintético 90 g" })).toHaveAttribute("title", "Digite a quantidade de unidades (de 1 a 15)");
    const item = await page.evaluate(() => JSON.parse(document.querySelector('[data-testid="cart-state"]')!.textContent!)[0]);
    assert.equal(item.unitPriceCents, 344);
    assert.equal(item.originalPriceCents, null);
  }, "soap");
});

test("promoção cadastrada mantém somente referência real e preço atual do carrinho", async () => {
  await fixture(async page => {
    const prices = page.getByRole("group", { name: "Preço do produto", exact: true });
    await expect(prices.locator("s")).toHaveText(/100,00/);
    await expect(prices.locator("strong")).toHaveText(/R\$\s*80,00/);
    await expect(page.getByRole("article").getByText(/Pix/)).toHaveCount(0);
    await expect(page.getByText("20% OFF", { exact: true })).toBeVisible();
    await expect(page.getByText("23% OFF", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    await expectCartQuantity(page, 1);
    const item = await page.evaluate(() => JSON.parse(document.querySelector('[data-testid="cart-state"]')!.textContent!)[0]);
    assert.equal(item.unitPriceCents, 8000);
    assert.equal(item.originalPriceCents, 10000);
  }, "promotion");
});

test("PMC elegível mostra referência explícita sem riscado, promoção ou desconto Pix", async () => {
  await fixture(async page => {
    const prices = page.getByRole("group", { name: "Preço do produto", exact: true });
    await expect(prices.getByText(/PMC de referência/)).toBeVisible();
    await expect(prices.locator("s")).toHaveCount(0);
    await expect(prices.locator("strong")).toHaveText(/6,87/);
    await expect(page.getByText(/% OFF/)).toHaveCount(0);
    await expect(page.getByText(/32%|34%|Pix/)).toHaveCount(0);
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 760 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `PMC overflow at ${width}px`);
      if (process.env.PRODUCT_CARD_CAPTURE_ROOT && [390, 1280].includes(width)) {
        mkdirSync(process.env.PRODUCT_CARD_CAPTURE_ROOT, { recursive: true });
        await page.screenshot({ path: join(process.env.PRODUCT_CARD_CAPTURE_ROOT, `pmc-${width}.png`), fullPage: true });
      }
    }
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    await expectCartQuantity(page, 1);
    const item = await page.evaluate(() => JSON.parse(document.querySelector('[data-testid="cart-state"]')!.textContent!)[0]);
    assert.equal(item.unitPriceCents, 687);
    assert.equal(item.originalPriceCents, null);
  }, "pmc-mip");
});

test("medicamento com receita mostra só o preço atual sem referência neutra ou selo promocional", async () => {
  await fixture(async page => {
    const prices = page.getByRole("group", { name: "Preço do produto", exact: true });
    await expect(prices.getByText(/PMC CMED|10,00/)).toHaveCount(0);
    await expect(prices.locator("s")).toHaveCount(0);
    await expect(prices.locator("strong")).toHaveText(/6,87/);
    await expect(page.getByText(/abaixo do PMC|OFF|Pix/)).toHaveCount(0);
  }, "pmc-rx");
});

test("PMC sem economia não empresta sua base ao percentual da promoção cadastrada", async () => {
  await fixture(async page => {
    await expect(page.getByText(/PMC CMED|70,00/)).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Preço do produto", exact: true }).locator("strong")).toHaveText(/80,00/);
    await expect(page.getByText("20% OFF", { exact: true })).toHaveCount(1);
    await expect(page.getByText(/abaixo do PMC/)).toHaveCount(0);
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    await expectCartQuantity(page, 1);
    const item = await page.evaluate(() => JSON.parse(document.querySelector('[data-testid="cart-state"]')!.textContent!)[0]);
    assert.equal(item.unitPriceCents, 8000);
    assert.equal(item.originalPriceCents, 10000);
  }, "pmc-above");
});

test("PMC mantém cards mistos alinhados e detalhes oficiais legíveis no celular", async () => {
  await fixture(async page => {
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(4);
    await expect(page.getByText(/PMC de referência/)).toHaveCount(2);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const sizes = await cards.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
      assert.ok(Math.max(...sizes) - Math.min(...sizes) < 1);
      if (process.env.PRODUCT_CARD_CAPTURE_ROOT) await page.screenshot({ path: join(process.env.PRODUCT_CARD_CAPTURE_ROOT, `pmc-grid-${width}.png`), fullPage: true });
    }
  }, "pmc-grid");
  await fixture(async page => {
    await page.locator("#root").evaluate(element => { element.style.width = "calc(100vw - 32px)"; element.style.margin = "16px"; });
    await page.getByText("Sobre o PMC e a comparação de preços", { exact: true }).click();
    await expect(page.getByRole("table")).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(4);
    await expect(page.getByRole("link", { name: "Consultar a edição oficial da CMED" })).toHaveAttribute("href", /www\.gov\.br\/anvisa\//);
    await expect(page.getByText(/Não representa um preço anterior/)).toBeVisible();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.PRODUCT_CARD_CAPTURE_ROOT) await page.screenshot({ path: join(process.env.PRODUCT_CARD_CAPTURE_ROOT, `pmc-details-${width}.png`), fullPage: true });
    }
  }, "pmc-details");
});

test("preço unitário em centavos continua igual ao carrinho em várias unidades", async () => {
  await fixture(async page => {
    const prices = page.getByRole("group", { name: "Preço do produto", exact: true });
    await expect(prices.locator("strong")).toHaveText(/R\$\s*0,17/);
    await expect(prices.getByText("Para 1 unidade.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    await page.getByRole("textbox", { name: quantityLabel }).fill("3");
    await expectCartQuantity(page, 3);
    const item = await page.evaluate(() => JSON.parse(document.querySelector('[data-testid="cart-state"]')!.textContent!)[0]);
    assert.equal(item.unitPriceCents, 17);
    const subtotal = item.unitPriceCents * item.quantity;
    assert.equal(subtotal, 51);
  }, "tiny");
  await fixture(async page => {
    await expect(page.getByText("3% no Pix", { exact: true })).toHaveCount(0);
    await expect(page.locator("s")).toHaveCount(0);
  }, "penny");
});

for (const kind of ["pmc-promotion", "pmc-promotion-compact"]) test(`${kind}: promoção real tem um selo e PMC neutro em mobile`, async () => {
  await fixture(async page => {
    const prices = page.getByRole("group", { name: "Preço do produto", exact: true });
    await expect(page.getByText("20% OFF", { exact: true })).toHaveCount(1);
    await expect(page.getByText("60% OFF", { exact: true })).toHaveCount(0);
    await expect(prices.locator("s")).toHaveText(/100,00/);
    const reference = prices.getByText(/PMC de referência/).first();
    await expect(reference).toContainText(/200,00/);
    await expect(reference.locator("s, del, .line-through")).toHaveCount(0);
    await expect(prices.locator("strong")).toHaveText(/80,00/);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 760 });
      await expect(reference).toBeVisible();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  }, kind);
});

test("oferta semanal com PMC isolado é apresentada como preço atual", async () => {
  await fixture(async page => {
    await expect(page.getByText("Preço atual", { exact: true })).toBeVisible();
    await expect(page.getByText(/PMC de referência/)).toBeVisible();
    await expect(page.getByText(/% OFF/)).toHaveCount(0);
  }, "pmc-weekly");
});

test("receita com PMC e promoção mantém preço/carrinho sem ganhar selo promocional", async () => {
  await fixture(async page => {
    await expect(page.getByText(/% OFF|PMC de referência/)).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Preço do produto", exact: true }).locator("strong")).toHaveText(/80,00/);
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    await expectCartQuantity(page, 1);
    const item = await page.evaluate(() => JSON.parse(document.querySelector('[data-testid="cart-state"]')!.textContent!)[0]);
    assert.equal(item.unitPriceCents, 8000);
    assert.equal(item.originalPriceCents, 10000);
  }, "pmc-rx-promotion");
});
