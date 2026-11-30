import assert from "node:assert/strict";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";
import { build } from "esbuild";
import type { Metadata } from "next";

async function route(file: string, empty = false) {
  const bundle = await build({ entryPoints: [file], bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", packages: "external", plugins: [{ name: "catalog-route-data", setup(builder) {
    builder.onResolve({ filter: /products\/storefront$|site\/catalog-page$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path.endsWith("catalog-page") ? "export const CatalogPage=()=>null;" : `export const catalogPageNumber=v=>Number(v)||1;export const getPublicCategories=async()=>${empty ? "[]" : "[{slug:'medicamentos',name:'Medicamentos',names:['Medicamentos']},{slug:'infantil',name:'Infantil',names:['Infantil']},{slug:'perfumaria',name:'Perfumaria',names:['Perfumaria']}]"};` }));
  } }] });
  type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> };
  const loaded = { exports: {} as { generateMetadata(props: Props): Promise<Metadata>; default(props: Props): Promise<{ props: Record<string, unknown> }> } };
  vm.runInNewContext(bundle.outputFiles[0].text, { module: loaded, exports: loaded.exports, require: createRequire(import.meta.url), URL, URLSearchParams });
  return loaded.exports;
}

test("Medicamentos consolida canonical e OG sem filtros nas duas rotas e preserva a navegação", async () => {
  const filtered = await route("src/app/(site)/catalogo/page.tsx");
  const category = await route("src/app/(site)/categorias/[slug]/page.tsx");
  const cases: Record<string, string>[] = [{}, { pagina: "2" }];
  for (const assunto of ["diabetes", "heartburn", "pain"]) {
    const gsc = Object.fromEntries(new URLSearchParams(`assunto=${assunto}&marca=Ach%C3%A9&ordem=preco-asc`));
    for (const pagina of [undefined, "1", "3", "0", "invalid"]) {
      cases.push({ ...gsc, ...(pagina ? { pagina } : {}) });
    }
  }
  cases.push({ assunto: "pain", marca: "EMS", q: "dipirona", ofertas: "1", ordem: "preco-desc", pagina: "2" });
  for (const refinements of cases) {
    const expectedPage = ["2", "3"].includes(refinements.pagina) ? Number(refinements.pagina) : 1;
    const canonical = `/categorias/medicamentos${expectedPage > 1 ? `?pagina=${expectedPage}` : ""}`;
    for (const [entry, params] of [
      [category, refinements],
      [filtered, { ...refinements, grupo: "medicines" }],
      ...(refinements.assunto ? [[filtered, refinements] as const] : []),
    ] as const) {
      const searchParams = Object.freeze({ ...params });
      const props = { params: Promise.resolve({ slug: "medicamentos" }), searchParams: Promise.resolve(searchParams) };
      const metadata = await entry.generateMetadata(props);
      assert.equal(metadata.title, `Medicamentos em Ivaté-PR${expectedPage > 1 ? ` - Página ${expectedPage}` : ""}`);
      assert.equal(metadata.alternates?.canonical, canonical);
      assert.equal(metadata.openGraph?.url, canonical);
      const page = await entry.default(props);
      assert.equal(page.props.group, "medicines");
      assert.equal(page.props.categoryNames, undefined, "o departamento usa o mesmo conjunto semântico nas duas rotas");
      assert.equal(page.props.section, refinements.assunto);
      assert.equal(page.props.brand, refinements.marca);
      assert.equal(page.props.query, refinements.q);
      assert.equal(page.props.offers, refinements.ofertas === "1");
      assert.equal(page.props.sort, refinements.ordem ?? "relevantes");
      assert.equal(page.props.page, expectedPage);
      const navigation = new URL(String(page.props.path), "https://example.test");
      assert.equal(navigation.pathname, "/categorias/medicamentos");
      for (const key of ["assunto", "marca", "q", "ofertas", "ordem"]) {
        assert.equal(navigation.searchParams.get(key), refinements[key] ?? null, `navegação preserva ${key}`);
      }
      assert.deepEqual(searchParams, params, "metadados e página preservam os parâmetros recebidos");
    }
  }
});

test("categoria Infantil usa o mesmo público do grupo e as demais categorias permanecem exatas", async () => {
  const category = await route("src/app/(site)/categorias/[slug]/page.tsx");
  const baby = await category.default({ params: Promise.resolve({ slug: "infantil" }), searchParams: Promise.resolve({ marca: "Bepantol" }) });
  assert.equal(baby.props.group, "baby");
  assert.equal(baby.props.categoryNames, undefined);
  const beauty = await category.default({ params: Promise.resolve({ slug: "perfumaria" }), searchParams: Promise.resolve({}) });
  assert.equal(beauty.props.group, undefined);
  assert.deepEqual(Array.from(beauty.props.categoryNames as string[]), ["Perfumaria"]);
});

test("departamentos vazios continuam acessíveis sem inventar subcategorias", async () => {
  const category = await route("src/app/(site)/categorias/[slug]/page.tsx", true);
  for (const [slug, group] of [["medicamentos", "medicines"], ["infantil", "baby"]]) {
    const section = group === "medicines" ? "pain" : "baby-care";
    const props = { params: Promise.resolve({ slug }), searchParams: Promise.resolve({ assunto: section }) };
    const page = await category.default(props);
    assert.equal(page.props.group, group);
    assert.equal(page.props.categoryNames, undefined);
    assert.equal(page.props.section, section);
    assert.match(String((await category.generateMetadata(props)).alternates?.canonical), new RegExp(`^/categorias/${slug}`));
  }
  await assert.rejects(() => category.default({ params: Promise.resolve({ slug: "perfumaria" }), searchParams: Promise.resolve({}) }));
});
