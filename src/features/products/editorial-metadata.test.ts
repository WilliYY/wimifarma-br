import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import { build } from "esbuild";
import type { Metadata } from "next";
import { resolveProductEditorialMetadata } from "./editorial-metadata";

const fallback = { title: "Produto sintético 200 mL", description: "Descrição pública existente." };

test("preserva os metadados existentes sem overrides editoriais", () => {
  assert.deepEqual(resolveProductEditorialMetadata({}, fallback), fallback);
  assert.deepEqual(resolveProductEditorialMetadata({ seoTitle: null, seoDescription: "  " }, fallback), fallback);
});

test("aplica cada override aprovado independentemente sem alterar o fallback", () => {
  assert.deepEqual(resolveProductEditorialMetadata({ seoTitle: "Título editorial aprovado" }, fallback), {
    ...fallback, title: "Título editorial aprovado",
  });
  assert.deepEqual(resolveProductEditorialMetadata({ seoDescription: "Resumo editorial aprovado." }, fallback), {
    ...fallback, description: "Resumo editorial aprovado.",
  });
  assert.equal(fallback.title, "Produto sintético 200 mL");
});

test("a rota aplica overrides nos três canais e preserva canonical e ausência de produto", async () => {
  const output = await build({ entryPoints: ["src/app/(site)/produto/[slug]/page.tsx"], write: false,
    bundle: false, platform: "node", format: "cjs", jsx: "automatic" });
  const record = { name: fallback.title, description: fallback.description,
    seoTitle: "Título aprovado", seoDescription: "Resumo aprovado." };
  let current: typeof record | null = record;
  const loaded = { exports: {} as { generateMetadata(input: { params: Promise<{ slug: string }> }): Promise<Metadata> } };
  const nodeRequire = createRequire(import.meta.url);
  vm.runInNewContext(output.outputFiles[0].text, { module: loaded, exports: loaded.exports, require: (name: string) => {
    if (name === "@/lib/prisma") return { getPrisma: () => ({ product: { findFirst: async () => current } }) };
    if (name.endsWith("/editorial-metadata")) return { resolveProductEditorialMetadata };
    if (name.endsWith("/medicine-presentation")) return { normalizeVerifiedMedicineProduct: (value: unknown) => value };
    if (name.endsWith("/private-supplier-policy")) return { publicProductImageUrl: () => null };
    if (name.endsWith("/product-description")) return { buildPublicProductDescription: () => fallback.description };
    if (name.endsWith("/product-detail")) return { buildProductMetaDescription: () => fallback.description };
    if (name.startsWith("@/") || name === "next/link" || name === "next/navigation" || name === "lucide-react") return {};
    return nodeRequire(name);
  } });
  const input = { params: Promise.resolve({ slug: "produto-sintetico" }) };
  const metadata = await loaded.exports.generateMetadata(input);
  assert.equal(metadata.title, record.seoTitle);
  assert.equal(metadata.openGraph?.title, record.seoTitle);
  assert.equal(metadata.twitter?.title, record.seoTitle);
  assert.equal(metadata.description, record.seoDescription);
  assert.equal(metadata.openGraph?.description, record.seoDescription);
  assert.equal(metadata.twitter?.description, record.seoDescription);
  assert.equal(metadata.alternates?.canonical, "/produto/produto-sintetico");
  assert.equal(metadata.openGraph?.url, "/produto/produto-sintetico");
  current = { ...record, seoTitle: "", seoDescription: "" };
  assert.equal((await loaded.exports.generateMetadata(input)).title, fallback.title);
  current = null;
  assert.equal(Object.keys(await loaded.exports.generateMetadata(input)).length, 0);
});
