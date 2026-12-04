import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { chromium, expect } from "@playwright/test";

const evidenceDirectory = process.env.MIAUBY_QA_DIR ?? "outputs/miauby-cards-2026-10-29";

test("atendimento mobile libera a compra, acompanha conteúdo tardio e mantém chat e desktop acessíveis", async () => {
  const bundle = await build({ stdin: { contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {FloatingWhatsApp} from './src/components/site/floating-whatsapp';function Fixture(){const[ready,setReady]=useState(false);const[viewer,setViewer]=useState({key:"opaque-ana",name:"Ana"});return <><main><button onClick={()=>setViewer({key:"opaque-bia",name:"Bia"})}>Trocar conta</button><button onClick={()=>setViewer(null)}>Sair da conta</button><button onClick={()=>setReady(true)}>Montar compra fictícia</button><div style={{height:200}}/>{ready&&<section data-product-purchase-panel style={{height:240}}>Compra fictícia</section>}<div style={{height:1600}}/></main><FloatingWhatsApp viewer={viewer}/></>}createRoot(document.getElementById('root')).render(<Fixture/>);`, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"', "process.env.NEXTAUTH_URL": '""', "process.env.NEXTAUTH_URL_INTERNAL": '""', "process.env.VERCEL_URL": '""' }, plugins: [{ name: "floating-fixture", setup(builder) {
    builder.onResolve({ filter: /^next\/(navigation|image|link)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ resolveDir: process.cwd(), loader: "tsx", contents: args.path === "next/navigation" ? "export const usePathname=()=>window.location.pathname;" : args.path === "next/link" ? "import React from 'react';export default function Link(props){return <a {...props}/>;}" : "import React from 'react';export default function Image({priority,unoptimized,...props}){return <img {...props}/>;}" }));
  } }] });
  const css = (await postcss([tailwind()]).process(await fs.readFile("src/app/globals.css", "utf8"), { from: "src/app/globals.css" })).css;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 700 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    const errors: string[] = [];
    await page.addInitScript({ content: `window.miaubyRequests=[];window.miaubyPending=[];window.sessionReads=0;window.currentSession={user:{id:"ana-test",name:"Ana Maria"},expires:new Date(Date.now()+60000).toISOString()};window.fetch=(url,options)=>{if(url==="/api/auth/session"){window.sessionReads++;if(window.sessionUnavailable)throw new Error("Synthetic offline");return Promise.resolve(new Response(JSON.stringify(window.currentSession),{status:200}));}if(url!=="/api/miauby")throw new Error("Unexpected fetch");window.miaubyRequests.push(options);return new Promise(resolve=>window.miaubyPending.push(()=>resolve(new Response(JSON.stringify({message:"Resposta privada antiga",products:[]}),{status:200}))));};` });
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/*", async route => {
      const request = route.request(); const url = new URL(request.url());
      if (url.hostname !== "127.0.0.1" || request.method() !== "GET") { errors.push("Unexpected external request or write"); return route.abort(); }
      if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: bundle.outputFiles[0].text });
      if (url.pathname === "/fixture.css") return route.fulfill({ contentType: "text/css", body: css });
      if (url.pathname === "/brand/miauby-avatar.webp") return route.fulfill({ contentType: "image/webp", body: await fs.readFile("public/brand/miauby-avatar.webp") });
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' });
    });
    await page.goto("http://127.0.0.1:3213/produto/sintetico");
    assert.deepEqual(errors, [], "Fixture deve carregar sem erros JavaScript");
    const trigger = page.getByRole("button", { name: "Conversar com a Miauby", exact: true });
    await expect(trigger).toBeVisible();
    const launcherAvatar = trigger.locator("img");
    await expect(launcherAvatar).toHaveAttribute("src", "/brand/miauby-avatar.webp");
    await expect(launcherAvatar).toHaveJSProperty("naturalWidth", 640);
    await expect(trigger.locator(".lucide-bot")).toHaveCount(0);
    const notice = page.getByRole("complementary", { name: "Dica da Miauby", exact: true });
    await expect(notice).toContainText("Bem-vindo, Ana!");
    await fs.mkdir(evidenceDirectory, { recursive: true });
    await page.screenshot({ path: `${evidenceDirectory}/welcome-390.png` });
    await page.evaluate(() => window.scrollTo(0, 80));
    await expect(notice).toHaveCount(0);
    await expect(trigger).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(await page.evaluate("window.miaubyRequests.length"), 0, "Saudações não consultam o assistente");
    await page.getByRole("button", { name: "Montar compra fictícia", exact: true }).click();
    await expect(trigger).toBeVisible();
    await page.setViewportSize({ width: 768, height: 700 });
    await expect(trigger).toBeVisible();
    const whatsapp = page.getByRole("link", { name: "Chamar Wimifarma no WhatsApp", exact: true });
    await expect(whatsapp).toBeVisible();
    const whatsappUrl = await whatsapp.getAttribute("href");
    await page.setViewportSize({ width: 390, height: 700 });
    await expect(trigger).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect(trigger).toBeVisible();
    await expect(whatsapp).toBeHidden();
    await page.evaluate(() => {
      const purchase = document.createElement("button");
      purchase.textContent = "Comprar sintético";
      purchase.id = "synthetic-sticky-purchase";
      purchase.style.cssText = "position:fixed;bottom:0;left:0;width:100%;height:76px;background:#0b5369;color:white;z-index:40";
      purchase.onclick = () => { purchase.dataset.clicked = "true"; };
      document.body.append(purchase);
    });
    const purchase = page.getByRole("button", { name: "Comprar sintético", exact: true });
    await expect.poll(() => trigger.evaluate(button => {
      const dock = document.getElementById("synthetic-sticky-purchase");
      return dock !== null && button.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top;
    }), { message: "Launcher fica acima da compra fixa" }).toBe(true);
    await page.screenshot({ path: `${evidenceDirectory}/sticky-purchase-390.png` });
    await purchase.click();
    await expect(purchase).toHaveAttribute("data-clicked", "true");
    await purchase.evaluate(element => element.remove());
    await trigger.click();
    const chat = page.getByRole("dialog", { name: "Conversa com a Miauby", exact: true });
    await expect(chat).toBeVisible();
    const chatAvatar = chat.getByRole("img", { name: "Miauby", exact: true });
    await expect(chatAvatar).toHaveAttribute("src", "/brand/miauby-avatar.webp");
    await expect(chatAvatar).toHaveJSProperty("naturalWidth", 640);
    const box = (await chat.boundingBox())!;
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 700);
    assert.ok((await trigger.boundingBox())!.y >= box.y + box.height, "O atalho deve ficar abaixo da conversa aberta");
    await expect(chat.getByRole("button", { name: "Fechar conversa", exact: true })).toBeVisible();
    const humanHelp = chat.getByRole("link", { name: "Falar com a equipe no WhatsApp", exact: true });
    await expect(humanHelp).toBeVisible();
    assert.ok((await humanHelp.boundingBox())!.height >= 44);
    assert.equal(await humanHelp.getAttribute("href"), whatsappUrl);
    await chat.getByRole("textbox", { name: "Pergunte para a Miauby", exact: true }).fill("Dúvida fictícia de teste");
    const send = chat.getByRole("button", { name: "Enviar pergunta", exact: true });
    await expect(send).toBeEnabled();
    assert.ok(await send.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      return hit === element || element.contains(hit);
    }), "Os atalhos não podem cobrir o botão Enviar");
    await page.keyboard.press("Escape");
    await expect(chat).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await page.setViewportSize({ width: 320, height: 568 });
    await trigger.click();
    await expect(humanHelp).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    for (const [width, height] of [[320, 390], [768, 500], [768, 600], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      const dialogBounds = (await chat.boundingBox())!;
      assert.ok(dialogBounds.y >= 0 && dialogBounds.y + dialogBounds.height <= height, `Painel cabe em ${width}×${height}`);
      await expect(chat.getByRole("button", { name: "Fechar conversa" })).toBeInViewport();
      await expect(chat.getByRole("textbox")).toBeInViewport();
    }
    await page.setViewportSize({ width: 768, height: 700 });
    await expect(humanHelp).toBeHidden();
    await expect(whatsapp).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(whatsapp).toBeVisible();
    await expect(chat.getByRole("button", { name: "Consultar preço de um produto", exact: true })).toBeVisible();
    await page.screenshot({ path: `${evidenceDirectory}/chat-1280.png` });
    // Hold a response while another identity mounts. The mocked transport ignores abort.
    await chat.getByRole("textbox").fill("Mensagem privada Ana");
    await chat.getByRole("button", { name: "Enviar pergunta", exact: true }).click();
    await expect(chat.getByRole("textbox")).toBeFocused();
    assert.equal(await page.evaluate("window.miaubyRequests.length"), 1);
    await page.getByRole("button", { name: "Trocar conta", exact: true }).click();
    await expect(chat).toHaveCount(0);
    assert.equal(await page.evaluate("window.miaubyRequests[0].signal.aborted"), true);
    await page.evaluate("window.miaubyPending.shift()()");
    await expect(notice).toContainText("Bem-vindo, Bia!");
    await expect(notice).toHaveCount(0, { timeout: 9_000 });
    await trigger.click();
    await expect(chat.getByRole("textbox")).toHaveValue("");
    await expect(chat).not.toContainText("Mensagem privada Ana");
    await expect(chat).not.toContainText("Resposta privada antiga");
    await chat.getByRole("textbox").fill("Mensagem privada Bia");
    await chat.getByRole("button", { name: "Enviar pergunta", exact: true }).click();
    await page.getByRole("button", { name: "Sair da conta", exact: true }).click();
    assert.equal(await page.evaluate("window.miaubyRequests[1].signal.aborted"), true);
    await page.evaluate("window.miaubyPending.shift()()");
    await trigger.click();
    await expect(chat.getByRole("textbox")).toHaveValue("");
    await expect(chat).not.toContainText("Mensagem privada Bia");
    await expect(chat).not.toContainText("Resposta privada antiga");
    await expect(chat.getByRole("button", { name: "Enviar pergunta", exact: true })).toBeDisabled();
    const stored = await page.evaluate(() => JSON.stringify(sessionStorage));
    assert.ok(!/Ana|Bia|Mensagem|Resposta/.test(stored), "Storage não contém nomes ou conversas");
    await page.getByRole("button", { name: "Trocar conta", exact: true }).click();
    await expect(notice).toHaveCount(0);
    await page.waitForTimeout(1500);
    await expect(notice).not.toContainText("Bem-vindo, Bia!");
    assert.equal(await page.evaluate("window.miaubyRequests.length"), 2, "Dicas e trocas de sessão não consultam o assistente");
    await trigger.click();
    for (let index = 0; index < 12; index++) {
      await chat.getByRole("textbox").fill(`Consulta sintética ${index}`);
      await chat.getByRole("button", { name: "Enviar pergunta", exact: true }).click();
      await page.evaluate("window.miaubyPending.shift()()");
      await expect(chat.getByRole("textbox")).toBeEnabled();
    }
    assert.ok(await chat.getByRole("log").locator("p").count() <= 20, "Conversa tem no máximo 20 mensagens no DOM");
    assert.ok(await page.evaluate("window.miaubyRequests.every(request => JSON.parse(request.body).history.length <= 6)"), "Histórico enviado tem no máximo 6 mensagens");
    // Auth.js cross-tab events must suspend the old UI before session lookup.
    await chat.getByRole("textbox").fill("Privado antes de mudar em outra aba");
    await chat.getByRole("button", { name: "Enviar pergunta", exact: true }).click();
    const otherTab = await context.newPage();
    await otherTab.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Outra aba sintética</title>" }));
    await otherTab.goto("http://127.0.0.1:3213/other-tab");
    await page.evaluate(`window.currentSession={user:{id:"carla-test",name:"Carla Silva"},expires:new Date(Date.now()+60000).toISOString()};`);
    await otherTab.evaluate(`window.authChannel=new BroadcastChannel("next-auth");window.authChannel.postMessage({event:"session",data:{trigger:"getSession"}});`);
    await expect(chat).toHaveCount(0);
    assert.equal(await page.evaluate("window.miaubyRequests.at(-1).signal.aborted"), true);
    await page.evaluate("window.miaubyPending.shift()()");
    await expect(trigger).toBeVisible();
    await expect(notice).toContainText("Bem-vindo, Carla!");
    await trigger.click();
    await expect(chat).not.toContainText("Privado antes de mudar");
    await expect(chat).not.toContainText("Resposta privada antiga");
    await expect(chat.getByRole("textbox")).toHaveValue("");
    // Simulate a hidden tab whose real session expires before returning.
    await chat.getByRole("textbox").fill("Conversa preservada Carla");
    await chat.getByRole("button", { name: "Enviar pergunta", exact: true }).click();
    await page.evaluate("window.miaubyPending.shift()()");
    await expect(chat.getByRole("textbox")).toBeEnabled();
    await chat.getByRole("textbox").fill("Rascunho preservado Carla");
    await page.evaluate(`Object.defineProperty(document,"visibilityState",{configurable:true,value:"hidden"});document.dispatchEvent(new Event("visibilitychange"));`);
    await expect(chat).toHaveCount(0);
    await page.evaluate(`Object.defineProperty(document,"visibilityState",{configurable:true,value:"visible"});document.dispatchEvent(new Event("visibilitychange"));window.dispatchEvent(new Event("focus"));`);
    await expect(chat).toBeVisible();
    await expect(chat.getByRole("textbox")).toHaveValue("Rascunho preservado Carla");
    await expect(chat).toContainText("Conversa preservada Carla");
    await chat.getByRole("textbox").fill("Consulta cancelada ao ocultar");
    await chat.getByRole("button", { name: "Enviar pergunta", exact: true }).click();
    const requestsBeforeReturn = await page.evaluate("window.miaubyRequests.length");
    await page.evaluate(`Object.defineProperty(document,"visibilityState",{configurable:true,value:"hidden"});document.dispatchEvent(new Event("visibilitychange"));`);
    await expect(chat).toHaveCount(0);
    assert.equal(await page.evaluate("window.miaubyRequests.at(-1).signal.aborted"), true);
    await page.evaluate("window.miaubyPending.shift()()");
    await page.evaluate(`Object.defineProperty(document,"visibilityState",{configurable:true,value:"visible"});document.dispatchEvent(new Event("visibilitychange"));`);
    await expect(chat).toBeVisible();
    await expect(chat.getByRole("textbox")).toBeEnabled();
    await expect(chat.getByText("Resposta privada antiga", { exact: true })).toHaveCount(1);
    assert.equal(await page.evaluate("window.miaubyRequests.length"), requestsBeforeReturn, "Consulta cancelada não é retomada automaticamente");
    await chat.getByRole("textbox").fill("Rascunho antes de expirar");
    await page.evaluate(`Object.defineProperty(document,"visibilityState",{configurable:true,value:"hidden"});document.dispatchEvent(new Event("visibilitychange"));window.currentSession={user:{id:"carla-test",name:"Carla"},expires:new Date(Date.now()-1000).toISOString()};`);
    await expect(chat).toHaveCount(0);
    await page.evaluate(`Object.defineProperty(document,"visibilityState",{configurable:true,value:"visible"});document.dispatchEvent(new Event("visibilitychange"));window.dispatchEvent(new Event("focus"));`);
    await expect(trigger).toBeVisible();
    await trigger.click();
    await expect(chat.getByRole("textbox")).toHaveValue("");
    await expect(chat).not.toContainText("Carla");
    // A failed session lookup must never restore the old identity or private text.
    await page.evaluate(`window.currentSession={user:{id:"dora-test",name:"Dora"},expires:new Date(Date.now()+60000).toISOString()};window.dispatchEvent(new Event("focus"));`);
    await expect(notice).toContainText("Bem-vindo, Dora!");
    await trigger.click();
    await chat.getByRole("textbox").fill("Rascunho antes de ficar offline");
    const reads = await page.evaluate<number>("window.sessionReads");
    await page.evaluate(`window.sessionUnavailable=true;window.dispatchEvent(new Event("focus"));`);
    await expect(chat).toHaveCount(0);
    await expect(trigger).toBeVisible();
    await trigger.click();
    await expect(chat.getByRole("textbox")).toHaveValue("");
    assert.equal(await page.evaluate("window.sessionReads"), reads + 1);
    await expect(page.locator("body")).not.toContainText("Dora");
    await page.waitForTimeout(1200);
    assert.equal(await page.evaluate("window.sessionReads"), reads + 1, "Não há polling constante de sessão");
    await otherTab.close();
    for (const [width, protectedArea] of [[320, "controls"], [390, "price"], [1280, "dock"]] as const) {
      const collisionPage = await context.newPage();
      await collisionPage.setViewportSize({ width, height: 800 });
      await collisionPage.goto("http://127.0.0.1:3213/catalogo");
      await expect(collisionPage.getByRole("button", { name: "Conversar com a Miauby", exact: true })).toBeVisible();
      await collisionPage.evaluate(({ width, protectedArea }) => {
        const area = document.createElement("div");
        if (protectedArea === "controls") area.dataset.productControls = "";
        else if (protectedArea === "price") { area.setAttribute("role", "group"); area.setAttribute("aria-label", "Preço do produto"); }
        else area.setAttribute("aria-label", "Compra rapida do produto");
        area.style.cssText = `position:fixed;right:${width >= 640 ? 100 : 12}px;bottom:${width >= 640 ? 145 : 70}px;width:280px;height:100px;background:#fff8e8;z-index:40`;
        const buy = document.createElement("button");
        buy.textContent = "Comprar na área inicial do balão";
        buy.style.cssText = "width:100%;height:100%;background:#0b5369;color:white";
        buy.onclick = () => { buy.dataset.clicked = "true"; };
        area.append(buy);
        document.body.append(area);
      }, { width, protectedArea });
      await collisionPage.waitForTimeout(1_500);
      await expect(collisionPage.getByRole("complementary", { name: "Dica da Miauby", exact: true })).toHaveCount(0);
      const initialBuy = collisionPage.getByRole("button", { name: "Comprar na área inicial do balão", exact: true });
      await initialBuy.click();
      await expect(initialBuy).toHaveAttribute("data-clicked", "true");
      await collisionPage.screenshot({ path: `${evidenceDirectory}/initial-collision-${protectedArea}-${width}.png` });
      await collisionPage.close();
    }
    for (const width of [320, 390, 768, 1280]) {
      const launcherPage = await context.newPage();
      await launcherPage.setViewportSize({ width, height: 800 });
      await launcherPage.goto("http://127.0.0.1:3213/catalogo");
      const launcher = launcherPage.getByRole("button", { name: "Conversar com a Miauby", exact: true });
      await expect(launcher).toBeVisible();
      const fixedBounds = await launcher.boundingBox();
      const fixedWhatsapp = launcherPage.getByRole("link", { name: "Chamar Wimifarma no WhatsApp", exact: true });
      const whatsappBounds = width >= 640 ? await fixedWhatsapp.boundingBox() : null;
      await launcher.hover();
      await launcherPage.mouse.wheel(0, 380);
      await expect.poll(() => launcherPage.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      assert.deepEqual(await launcher.boundingBox(), fixedBounds, "Miauby não muda de posição com a roda e o cursor sobre o ícone");
      if (whatsappBounds) assert.deepEqual(await fixedWhatsapp.boundingBox(), whatsappBounds, "WhatsApp não acompanha a rolagem");
      await launcherPage.evaluate(() => {
        const area = document.createElement("div");
        area.id = "late-card-controls";
        area.dataset.productControls = "";
        area.style.cssText = "position:fixed;right:12px;bottom:12px;width:120px;height:44px;z-index:40";
        const buy = document.createElement("button");
        buy.textContent = "Comprar sem sobreposição";
        buy.style.cssText = "width:100%;height:100%;background:#0b5369;color:white";
        buy.onclick = () => { buy.dataset.clicked = "true"; };
        area.append(buy);
        document.querySelector("main")!.append(area);
      });
      await expect(launcher).toBeVisible();
      const unobstructedBuy = launcherPage.getByRole("button", { name: "Comprar sem sobreposição", exact: true });
      await expect.poll(async () => {
        const launcherBounds = await launcher.boundingBox();
        const buyBounds = await unobstructedBuy.boundingBox();
        return Boolean(launcherBounds && buyBounds && launcherBounds.y + launcherBounds.height <= buyBounds.y);
      }).toBe(true);
      await unobstructedBuy.click({ position: { x: 110, y: 22 } });
      await expect(unobstructedBuy).toHaveAttribute("data-clicked", "true");
      await launcherPage.locator("#late-card-controls").evaluate(element => { element.style.bottom = "300px"; });
      await expect(launcher).toBeVisible();
      await launcher.click();
      const openedChat = launcherPage.getByRole("dialog", { name: "Conversa com a Miauby", exact: true });
      await expect(openedChat).toBeVisible();
      // Local fixture transport only: no POST leaves the browser.
      await launcherPage.evaluate(`window.fetch=(url)=>Promise.resolve(new Response(JSON.stringify(url==="/api/auth/session"?window.currentSession:{message:"Apresentações sintéticas",products:[
        {id:"available",name:"Produto sintético disponível",slug:"available",price:"12.34",promotionalPrice:null,imageUrl:null,requiresPrescription:false,isPopularPharmacy:false,availability:"AVAILABLE",availabilityNotice:""},
        {id:"demand",name:"Produto sintético encomenda",slug:"demand",price:"23.45",promotionalPrice:null,imageUrl:null,requiresPrescription:false,isPopularPharmacy:false,availability:"ON_DEMAND",availabilityNotice:"Reconfirmar disponibilidade, preço e prazo com a equipe antes do atendimento."},
        {id:"unavailable",name:"Produto sintético indisponível",slug:"unavailable",price:"34.56",promotionalPrice:null,imageUrl:null,requiresPrescription:false,isPopularPharmacy:false,availability:"UNAVAILABLE",availabilityNotice:"Indisponível no momento. Consulte a equipe."}
      ]}),{status:200}));`);
      await openedChat.getByRole("textbox").fill("Produto sintético");
      await openedChat.getByRole("textbox").press("Enter");
      await expect(openedChat).toContainText("Disponível na farmácia");
      await expect(openedChat).toContainText("Disponibilidade a confirmar");
      await expect(openedChat).toContainText("Reconfirmar disponibilidade, preço e prazo");
      const unavailableCard = openedChat.getByRole("link", { name: /Produto sintético indisponível/ });
      await unavailableCard.scrollIntoViewIfNeeded();
      await expect(unavailableCard).toContainText("Indisponível no momento");
      assert.equal(await openedChat.evaluate(element => element.scrollWidth <= element.clientWidth), true, "Estados não causam overflow horizontal");
      await launcherPage.locator("#late-card-controls").evaluate(element => { element.style.bottom = "12px"; });
      await expect(openedChat).toBeVisible();
      await openedChat.getByRole("button", { name: "Fechar conversa", exact: true }).click();
      await expect(launcher).toBeVisible();
      await expect(launcher).toBeFocused();
      await launcherPage.locator("#late-card-controls").evaluate(element => element.remove());
      await expect(launcher).toBeVisible();
      await launcherPage.screenshot({ path: `${evidenceDirectory}/launcher-unobstructed-${width}.png` });
      await launcherPage.close();
    }
    for (const width of [320, 390, 1280]) {
      const welcomePage = await context.newPage();
      await welcomePage.setViewportSize({ width, height: 800 });
      await welcomePage.goto(`http://127.0.0.1:3213${width === 390 ? "/catalogo" : "/"}`);
      const welcomeNotice = welcomePage.getByRole("complementary", { name: "Dica da Miauby", exact: true });
      await expect(welcomeNotice).toBeVisible();
      await welcomePage.screenshot({ path: `${evidenceDirectory}/rounded-welcome-${width}.png` });
      if (width === 390) await welcomePage.getByRole("button", { name: "Montar compra fictícia", exact: true }).click();
      else if (width === 1280) await welcomePage.keyboard.press("Tab");
      else await welcomePage.getByRole("button", { name: "Ocultar dica da Miauby", exact: true }).click();
      await expect(welcomeNotice).toHaveCount(0);
      await welcomePage.close();
      const navigatingPage = await context.newPage();
      await navigatingPage.setViewportSize({ width, height: 800 });
      await navigatingPage.goto(`http://127.0.0.1:3213${width === 390 ? "/catalogo" : "/"}`);
      const navigatingTrigger = navigatingPage.getByRole("button", { name: "Conversar com a Miauby", exact: true });
      await expect(navigatingTrigger).toBeVisible();
      await navigatingPage.evaluate(() => window.scrollTo(0, 650));
      await navigatingPage.waitForTimeout(1_500);
      await expect(navigatingPage.getByRole("complementary", { name: "Dica da Miauby", exact: true })).toHaveCount(0);
      await navigatingTrigger.click();
      await expect(navigatingPage.getByRole("dialog", { name: "Conversa com a Miauby", exact: true })).toBeVisible();
      await navigatingPage.keyboard.press("Escape");
      await navigatingPage.waitForTimeout(1_500);
      await expect(navigatingPage.getByRole("complementary", { name: "Dica da Miauby", exact: true })).toHaveCount(0);
      await navigatingPage.close();
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
