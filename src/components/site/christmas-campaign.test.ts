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

test("banner e selo natalinos funcionam no celular e desktop e saem da aba aberta à meia-noite", async () => {
  const mocks: Record<string, string> = {
    "next/link": "export default function Link(props) { return <a {...props}/>; }",
    "next/image": "export default function Image({priority, unoptimized, ...props}) { return <img {...props}/>; }",
  };
  const source = await build({
    stdin: { contents: `
      import {createRoot} from "react-dom/client";
      import {ChristmasCampaignProvider, ChristmasBanner, ChristmasOfferBadge} from "./src/components/site/christmas-campaign";
      import {AnnouncementBar} from "./src/components/site/announcement-bar";
      import {isChristmasCampaignActive} from "./src/features/offers/christmas";
      createRoot(document.getElementById("root")).render(<ChristmasCampaignProvider initialActive={isChristmasCampaignActive()}>
        <AnnouncementBar />
        <main className="mx-auto max-w-7xl px-4">
          <ChristmasBanner placement="home" />
          <ChristmasBanner placement="offers" fallback={<h1>Ofertas da semana</h1>} />
          <div id="selecao-de-ofertas"><ChristmasOfferBadge /></div>
        </main>
      </ChristmasCampaignProvider>);`, loader: "tsx", resolveDir: process.cwd() },
    bundle: true, outfile: "fixture.js", write: false, platform: "browser", format: "esm", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "christmas-fixture", setup(builder) {
      builder.onResolve({ filter: /^next\/(image|link)$/ }, args => ({ path: args.path, namespace: "fixture" }));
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
      if (["/campaigns/natal-2026/banner.webp", "/campaigns/natal-2026/selo.webp", "/brand/logo-wimifarma-compact.webp"].includes(path)) {
        return route.fulfill({ contentType: "image/webp", body: readFileSync(`public${path}`) });
      }
      return route.abort();
    });
    await page.goto("https://natal.test/");
    await expect(page.getByRole("link", { name: "Ver ofertas de Natal", exact: true })).toHaveAttribute("href", "/ofertas");
    await expect(page.getByRole("link", { name: "Ver produtos", exact: true })).toHaveAttribute("href", "#selecao-de-ofertas");
    await expect(page.getByRole("region", { name: "Destaques da Wimifarma" })).toHaveAttribute("data-theme", "christmas");
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator("[data-christmas-banner]")).toHaveCount(2);
      await expect(page.getByRole("img", { name: "Oferta de Natal" })).toBeVisible();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.clock.runFor(2100);
    await expect(page.locator("[data-christmas-banner]")).toHaveCount(0);
    await expect(page.getByRole("img", { name: "Oferta de Natal" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Ofertas da semana" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Destaques da Wimifarma" })).toHaveAttribute("data-theme", "delivery");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
