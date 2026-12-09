import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { canShowChristmasOffer, isChristmasCampaignActive } from "@/features/offers/christmas";

const soap = { name: "Sabonete de aveia", category: "Higiene", price: "5.99", promotionalPrice: "4.50", stock: 20, requiresPrescription: false };

test("Natal tem vigência em Brasília e seu selo exige desconto real e disponibilidade comprovada", () => {
  assert.equal(isChristmasCampaignActive(Date.parse("2026-12-09T02:59:59Z")), false);
  assert.equal(isChristmasCampaignActive(Date.parse("2026-12-09T03:00:00Z")), true);
  assert.equal(isChristmasCampaignActive(Date.parse("2026-12-26T02:59:59Z")), true);
  assert.equal(isChristmasCampaignActive(Date.parse("2026-12-26T03:00:00Z")), false);
  assert.equal(canShowChristmasOffer(soap), true);
  assert.equal(canShowChristmasOffer({ ...soap, promotionalPrice: null }), false);
  assert.equal(canShowChristmasOffer({ ...soap, promotionalPrice: "0.50" }), false);
  assert.equal(canShowChristmasOffer({ ...soap, stock: 0 }), false);
  assert.equal(canShowChristmasOffer({ ...soap, requiresPrescription: true }), false);
  assert.equal(canShowChristmasOffer({ ...soap, category: "Medicamentos" }), false);
  assert.equal(canShowChristmasOffer({ ...soap, name: "Fórmula infantil 800 g" }), false);
  assert.equal(canShowChristmasOffer({ ...soap, name: "Aptamil Premium 1 800 g", category: "Infantil" }), false);
  assert.equal(canShowChristmasOffer({ ...soap, name: "Protetor Mamilar de Silicone" }), false);
  assert.equal(canShowChristmasOffer({ ...soap, name: "NAN Comfor 1 800 g", category: "Higiene e alimentação infantil" }), false);
  assert.equal(canShowChristmasOffer({ ...soap, name: "Baby Cookies", category: "Biscoitos e snacks" }), false);
  assert.equal(canShowChristmasOffer({ ...soap, name: "Sabonete Baby" }), true);
  assert.equal(canShowChristmasOffer({ ...soap, name: "Alimento 800 g", category: "Alimentos" }), false);
  assert.equal(canShowChristmasOffer({ ...soap, inventorySource: "DISTRIBUTOR" }), false);
});

test("etiquetas cobrem as variantes do catálogo e saem da aba aberta à meia-noite", async () => {
  const mocks: Record<string, string> = {
    "next/link": "export default function Link(props) { return <a {...props}/>; }",
    "next/image": "export default function Image({priority, unoptimized, ...props}) { return <img {...props}/>; }",
    "next/navigation": "export const useRouter=()=>({push:()=>{}});",
  };
  const source = await build({
    stdin: { contents: `
      import {createRoot} from "react-dom/client";
      import {ChristmasCampaignProvider} from "./src/components/site/christmas-campaign";
      import {AnnouncementBar} from "./src/components/site/announcement-bar";
      import {CartProvider} from "./src/components/site/cart-provider";
      import {CatalogShippingProvider} from "./src/components/site/catalog-shipping-preview";
      import {CatalogProductCard} from "./src/components/site/catalog-product-card";
      import {PublicProductCard} from "./src/components/site/public-product-card";
      import {isChristmasCampaignActive} from "./src/features/offers/christmas";
      const product = {...${JSON.stringify(soap)}, slug:"sabonete", brand:null, imageUrl:null, activeIngredients:[], searchTerms:[], isPopularPharmacy:false, prescriptionType:"UNREVIEWED", inventorySource:"PHARMACY"};
      const medicine = {...product, name:"Medicamento sintético", category:"Medicamentos", requiresPrescription:true, prescriptionType:"ORDINARY"};
      const consultation = {kind:"CONSULTATION", id:"consultation", name:"Produto sob consulta", ean:"7891234567895", href:"/catalogo/item/7891234567895", categoryName:"Higiene"};
      createRoot(document.getElementById("root")).render(<ChristmasCampaignProvider initialActive={isChristmasCampaignActive()}>
        <AnnouncementBar />
        <main className="mx-auto max-w-7xl px-4">
          <CartProvider><CatalogShippingProvider>
            <div className="grid grid-cols-1 gap-4 min-[380px]:grid-cols-2 lg:grid-cols-3">
              <div data-case="promotion"><CatalogProductCard product={{...product,id:"promotion"}} /></div>
              <div data-case="regular"><CatalogProductCard product={{...product,id:"regular",promotionalPrice:null}} /></div>
              <div data-case="unavailable"><CatalogProductCard product={{...product,id:"unavailable",stock:0}} /></div>
              <div data-case="prescription"><CatalogProductCard topicSearch product={{...medicine,id:"prescription"}} /></div>
              <div data-case="consultation"><CatalogProductCard product={consultation} /></div>
              <div data-case="compact"><PublicProductCard variant="medicine-rail" product={{...medicine,id:"compact"}} /></div>
            </div>
          </CatalogShippingProvider></CartProvider>
        </main>
      </ChristmasCampaignProvider>);`, loader: "tsx", resolveDir: process.cwd() },
    bundle: true, outfile: "fixture.js", write: false, platform: "browser", format: "esm", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "christmas-fixture", setup(builder) {
      builder.onResolve({ filter: /^next\/(image|link|navigation)$/ }, args => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: mocks[args.path], loader: "tsx", resolveDir: process.cwd() }));
    } }],
  });
  const css = await postcss([tailwind()]).process(readFileSync("src/app/globals.css", "utf8"), { from: "src/app/globals.css" });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    const start = new Date("2026-12-25T23:59:58-03:00");
    await page.clock.install({ time: new Date(start.getTime() - 60_000) });
    await page.clock.pauseAt(start);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("https://natal.test/**", route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/") return route.fulfill({ contentType: "text/html", body: `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css.css}\n${source.outputFiles.find(file => file.path.endsWith(".css"))?.text ?? ""}</style><div id="root"></div><script type="module" src="/fixture.js"></script>` });
      if (path === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: source.outputFiles.find(file => file.path.endsWith(".js"))!.text });
      if (path === "/campaigns/natal-2026/selo.webp") {
        return route.fulfill({ contentType: "image/webp", body: readFileSync(`public${path}`) });
      }
      return route.abort();
    });
    await page.goto("https://natal.test/");
    const announcement = page.getByRole("region", { name: "Destaques da Wimifarma" });
    await expect(announcement).toHaveAttribute("data-theme", "christmas");
    await expect(announcement.getByRole("link")).toHaveAttribute("href", "/ofertas");
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator("[data-case=promotion]").getByRole("img", { name: "Oferta de Natal" })).toBeVisible();
      await expect(page.getByRole("img", { name: "Oferta de Natal" })).toHaveCount(1);
      for (const variety of ["regular", "unavailable", "prescription", "consultation", "compact"]) {
        const label = page.locator(`[data-case=${variety}]`).getByText("Natal Wimifarma", { exact: true });
        await expect(label).toBeVisible();
        await expect(label).toHaveAttribute("aria-hidden", "true");
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.clock.runFor(2100);
    await expect(page.locator("[data-christmas-label]")).toHaveCount(0);
    await expect(announcement).toHaveAttribute("data-theme", "delivery");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
