import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { chromium, expect, type Page } from "@playwright/test";

async function fixture(component: string, run: (page: Page) => Promise<void>, setup?: (page: Page) => Promise<void>) {
  const bundle = await build({
    stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; ${component}; createRoot(document.getElementById('root')).render(<Fixture/>);`, loader: "tsx", resolveDir: process.cwd() },
    bundle: true, write: false, jsx: "automatic", platform: "browser", format: "iife",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "next-link-fixture", setup(builder) {
      builder.onResolve({ filter: /^next\/link$/ }, () => ({ path: "link", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "import React from 'react'; export default function Link(props){return React.createElement('a',props)}", resolveDir: process.cwd() }));
    } }],
  });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route("http://users.test/", route => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }));
    await page.goto("http://users.test/");
    await setup?.(page);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await run(page);
  } finally { await browser.close(); }
}

test("staff creation keeps its role filter and links to the complete directory", async () => {
  let role = "";
  await fixture(`import {AdminUsersPanel} from './src/components/admin/admin-users-panel'; function Fixture(){return <AdminUsersPanel title="Novo administrador" description="Criar acesso" createButtonLabel="Criar ADM" roleOptions={[{value:'ADMIN',label:'Administrador',description:'Acesso total'}]}/>}`, async page => {
    await expect(page.getByRole("link", { name: "Ver todos os usuários" })).toHaveAttribute("href", "/admin/usuarios");
    await expect(page.getByRole("button", { name: "Criar ADM" })).toBeVisible();
    await expect.poll(() => role).toBe("ADMIN");
  }, async page => {
    await page.route("**/api/admin/usuarios?*", route => {
      role = new URL(route.request().url()).searchParams.get("roles") ?? "";
      return route.fulfill({ json: { data: [] } });
    });
  });
});

test("complete directory starts with all roles/statuses and keeps clients without login and pagination accessible", async () => {
  const requests: URL[] = [];
  const person = (id: string, role: string, active = true) => ({ id, kind: role === "CUSTOMER" ? "customer" : "staff", staffId: role === "CUSTOMER" ? null : id, name: id, email: null, role, isActive: active, google: false, lastLoginAt: null, createdAt: "2026-12-01T00:00:00Z", version: "2026-12-01T00:00:00Z", orderCount: 0, spentCents: 0 });
  await fixture(`import {UserDirectory} from './src/components/admin/user-directory'; function Fixture(){return <UserDirectory actorId="owner"/>}`, async page => {
    await page.route("**/api/admin/pessoas?*", route => {
      const url = new URL(route.request().url()); requests.push(url);
      return route.fulfill({ json: { data: url.searchParams.get("page") === "2" ? [person("Cliente seguinte", "CUSTOMER")] : [person("Administrador exemplo", "ADMIN"), person("Cliente sem login", "CUSTOMER"), person("Cliente bloqueado", "CUSTOMER", false)], total: 21, pageSize: 20, stats: { total: 21, admins: 1, staff: 0, customers: 20, buyers: 0 } } });
    });
    await expect(page.getByText("Cliente sem login", { exact: true })).toBeVisible();
    await expect(page.getByText("Cliente bloqueado", { exact: true })).toBeVisible();
    assert.equal(requests[0].searchParams.get("role"), "ALL");
    assert.equal(requests[0].searchParams.get("status"), "ALL");
    await expect(page.getByText("Clientes, administradores, gerentes e colaboradores, incluindo bloqueados e cadastros que ainda não entraram.")).toBeVisible();
    await page.getByRole("button", { name: "Proxima pagina" }).click();
    await expect(page.getByText("Cliente seguinte", { exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "Filtrar perfil" }).selectOption("CUSTOMER");
    await expect(page.getByText("Cliente sem login", { exact: true })).toBeVisible();
    assert.equal(requests.at(-1)!.searchParams.get("page"), "1");
    assert.equal(requests.at(-1)!.searchParams.get("role"), "CUSTOMER");
  });
});
