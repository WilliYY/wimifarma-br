import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fork, spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';

const repo = process.cwd();
const requireRepo = createRequire(path.join(repo, 'package.json'));
const { transform } = requireRepo('esbuild');
const modules = path.join(repo, 'node_modules');
// Run manually: this starts a local Next fixture, never the production app.
const nextPackage = requireRepo('next/package.json');
if (process.platform === 'win32') {
  const compiler = Object.keys(nextPackage.optionalDependencies ?? {}).find(name => name.includes('swc-win32-' + process.arch));
  assert.ok(compiler, 'The installed Next package must declare its local Windows compiler');
  requireRepo.resolve(compiler);
}
const oldRoute = 'src/app/(site)/catalogo/item/[ean]/page.tsx';
const isolatedRoute = 'src/app/(site)/(catalog-item)/catalogo/item/[ean]/page.tsx';
const sourceRoute = [oldRoute, isolatedRoute].filter(file => existsSync(path.join(repo, file)));
assert.equal(sourceRoute.length, 1, 'Exactly one consultation item page must exist');
const sourceMode = sourceRoute[0] === isolatedRoute ? 'isolated' : 'inherited';
const PUBLIC_EAN = '7891234567895';
const report = { startedAt: new Date().toISOString(), nextVersion: nextPackage.version, sourceRoute: sourceRoute[0], sourceMode, modes: [] };

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  if (child.connected) child.send('stop');
  let timer;
  const clean = await Promise.race([exited.then(() => true), new Promise(resolve => { timer = setTimeout(() => resolve(false), 15000); })]);
  clearTimeout(timer);
  if (!clean && child.exitCode === null && child.signalCode === null) {
    // The still-live ChildProcess handle proves this PID belongs to this fixture.
    if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
    else child.kill('SIGKILL');
    await exited;
  }
}

async function probe(mode, source) {
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'wimifarma-item-http-'));
  let child;
  let logs = '';
  try {
    const put = async (file, text) => { const target = path.join(fixture, file); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, text); };
    await put('package.json', JSON.stringify({ name: 'wimifarma-item-http-fixture', private: true }));
    await put('next.config.mjs', `export default {devIndicators:false,webpack(config){config.resolve.modules=[${JSON.stringify(modules)},...(config.resolve.modules||[])];const entry=config.entry;const fix=value=>typeof value===\"string\"?value.replace(/^\\.\\/([a-z]:[\\/])/i,\"$1\"):Array.isArray(value)?value.map(fix):value&&typeof value===\"object\"?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,fix(v)])):value;config.entry=async()=>fix(await(typeof entry===\"function\"?entry():entry));return config}};`);
    await put('app/layout.jsx', `export const metadata={title:'HTTP fixture',metadataBase:new URL('https://fixture.invalid'),robots:{index:true,follow:true}};export default function Layout({children}){return <html lang="pt-BR"><body>{children}</body></html>}`);
    await put('app/(site)/layout.jsx', `export default async function Layout({children}){await new Promise(r=>setTimeout(r,20));return <div data-site-layout><header data-site-header>Cabeçalho compartilhado</header><main>{children}</main><footer data-site-footer>Rodapé compartilhado</footer></div>}`);
    const routeDirectory = (mode === 'isolated' ? isolatedRoute : oldRoute).replace('src/app/', '').split('/').slice(0, -1);
    const ancestors = routeDirectory.map((_, index) => routeDirectory.slice(0, index + 1).join('/'));
    // Retain the catalog index's loader, plus every loader inherited by this item route.
    for (const relative of ['loading.tsx', '(site)/catalogo/loading.tsx', ...ancestors.map(directory => directory + '/loading.tsx')]) {
      if (existsSync(path.join(repo, 'src/app', relative))) await put('app/' + relative.replace('.tsx', '.jsx'), `export default function Loading(){return <p data-catalog-loading>Carregando catálogo</p>}`);
    }
    await put('app/(site)/catalogo/page.jsx', `export const dynamic='force-dynamic';export default async function Page(){await new Promise(r=>setTimeout(r,150));return <article data-catalog-index>Catálogo principal</article>}`);
    await put('app/(site)/produto/[slug]/page.jsx', `import{notFound}from'next/navigation';export const dynamic='force-dynamic';export default async function Page(){await new Promise(r=>setTimeout(r,150));notFound()}`);
    const segment = mode === 'isolated' ? 'app/(site)/(catalog-item)/catalogo/item/[ean]' : 'app/(site)/catalogo/item/[ean]';
    await put(segment + '/page.jsx', (await transform(source, { loader: 'tsx', jsx: 'automatic', target: 'es2022' })).code);
    await put(segment + '/_fixture-components.jsx', `export function ProductImagePlaceholder(){return <span data-placeholder/>}export function MessageCircle(){return null}export function ChristmasProductBadge(){return null}`);
    await put(segment + '/_fixture-whatsapp.js', `export const buildWhatsAppUrl=(message)=> 'https://example.invalid/consultar?text='+encodeURIComponent(message);`);
    await put(segment + '/_fixture-site.js', `export const pharmacyLegalDetails={openingHours:'Todos os dias, das 7h30 às 18h30, inclusive domingos e feriados.'};`);
    await put(segment + '/_fixture-public.js', `export async function getPublicCatalogIdentityByGtin(ean){await new Promise(r=>setTimeout(r,150));return ean===${JSON.stringify(PUBLIC_EAN)}?{kind:'CONSULTATION',id:'catalog:07891234567895',gtinCanonical:'07891234567895',ean:${JSON.stringify(PUBLIC_EAN)},name:'Produto público sintético',categoryName:'Higiene',href:'/catalogo/item/${PUBLIC_EAN}'}:null}`);
    await put('server.cjs', `const http=require('node:http');const{createRequire}=require('node:module');const requireRepo=createRequire(${JSON.stringify(path.join(repo, 'package.json'))});const next=requireRepo('next');let handler;const server=http.createServer((req,res)=>handler?handler(req,res):res.end('starting'));server.listen(0,'127.0.0.1',async()=>{try{const app=next({dev:true,dir:__dirname,hostname:'127.0.0.1',port:server.address().port});await app.prepare();handler=app.getRequestHandler();process.on('message',async message=>{if(message==='stop'){server.closeIdleConnections();await new Promise(r=>server.close(r));await app.close();process.exit(0)}});process.send({ready:true,port:server.address().port})}catch(error){console.error(error);process.exit(1)}});`);
    child = fork(path.join(fixture, 'server.cjs'), [], { cwd: fixture, execArgv: [], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1', NODE_PATH: modules } });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { if (logs.length < 25000) logs += chunk.toString(); });
    const ready = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Fixture startup timeout')), 120000);
      child.on('message', message => { if (message.ready) { clearTimeout(timer); resolve(message); } });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error('Fixture exited before ready: ' + code)); });
    });
    const origin = 'http://127.0.0.1:' + ready.port;
    const samples = [];
    for (const pathname of ['/catalogo/item/' + PUBLIC_EAN, '/catalogo/item/0000000000017', '/produto/ausente', '/catalogo']) {
      console.log(mode + ' GET ' + pathname);
      const response = await fetch(origin + pathname, { headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(240000) });
      const html = await response.text();
      if(response.status >= 500) throw new Error('Framework fixture HTTP ' + response.status + ': ' + html.replace(/<[^>]*>/g, ' ').slice(-4000));
      samples.push({ pathname, status: response.status, noindex: /<meta\b[^>]*name="robots"[^>]*content="noindex"/i.test(html), notFoundMarker: html.includes('NEXT_HTTP_ERROR_FALLBACK;404'), canonical: /<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/i.exec(html)?.[1] ?? null,
        pickupMessage: /<a\b[^>]*href="(https:\/\/example\.invalid\/consultar\?text=[^"]+)"[^>]*>Consultar retirada pelo WhatsApp<\/a>/.exec(html)?.[1] ?? null,
        pickupHours: html.includes('Todos os dias, das 7h30 às 18h30'),
        publicArticle: html.includes('Produto público sintético'), header: html.includes('data-site-header'), footer: html.includes('data-site-footer'), catalogIndex: html.includes('data-catalog-index'), catalogLoading: html.includes('data-catalog-loading'), buys: />(Comprar|Adicionar)</.test(html) });
    }
    console.log(JSON.stringify({ mode, samples }));
    return { mode, samples };
  } catch (error) { throw new Error(mode + ': ' + error.message + '\n' + logs.slice(-12000)); }
  finally {
    if (child) await stop(child);
    const resolved = await fs.realpath(fixture);
    const temporaryRoot = await fs.realpath(os.tmpdir());
    assert.ok(resolved.startsWith(temporaryRoot + path.sep), 'Fixture cleanup must stay within the owned temporary root');
    await fs.rm(fixture, { recursive: true, force: true });
  }
}

(async () => {
  let source = await fs.readFile(path.join(repo, sourceRoute[0]), 'utf8');
  source = source.replace('"lucide-react"', '"./_fixture-components.jsx"').replace('"@/components/site/product-image-placeholder"', '"./_fixture-components.jsx"').replace('"@/components/site/christmas-campaign"', '"./_fixture-components.jsx"').replace('"@/features/catalog-identities/public-query"', '"./_fixture-public.js"').replace('"@/lib/whatsapp"', '"./_fixture-whatsapp.js"').replace('"@/lib/site"', '"./_fixture-site.js"');
  const modes = process.argv.includes('--compare-baseline') ? ['inherited', 'isolated'] : [sourceMode];
  for (const mode of modes) report.modes.push(await probe(mode, source));
  for (const mode of report.modes) {
    const [publicItem, missingItem, missingProduct, catalog] = mode.samples;
    assert.equal(publicItem.status, 200); assert.equal(publicItem.noindex, false); assert.equal(publicItem.publicArticle, true); assert.equal(publicItem.header && publicItem.footer, true); assert.equal(publicItem.buys, false);
    assert.equal(publicItem.pickupHours, true);
    assert.equal(new URL(publicItem.pickupMessage).searchParams.get('text'),
      'Olá! Gostaria de confirmar o preço e a disponibilidade para retirada em Ivaté de Produto público sintético, EAN ' + PUBLIC_EAN + '.');
    assert.equal(missingItem.pickupMessage, null);
    assert.equal(new URL(publicItem.canonical).pathname, '/catalogo/item/' + PUBLIC_EAN);
    assert.equal(missingItem.status, mode.mode === 'inherited' ? 200 : 404); assert.equal(missingItem.noindex, true); assert.equal(missingItem.notFoundMarker, true); assert.equal(missingItem.publicArticle, false); assert.equal(missingItem.canonical, null);
    assert.equal(missingProduct.status, 404); assert.equal(missingProduct.noindex, true);
    assert.equal(catalog.status, 200); assert.equal(catalog.catalogIndex, true); assert.equal(catalog.catalogLoading, true); assert.equal(catalog.header && catalog.footer, true);
  }
  const actual = report.modes.find(mode => mode.mode === sourceMode);
  assert.equal(actual.samples[1].status, 404, 'The actual item route must reject missing items before inherited streaming commits HTTP 200');
})().catch(error => { report.failure = error.message; console.error(error.message); process.exitCode = 1; }).finally(async () => {
  report.finishedAt = new Date().toISOString();
  console.log(JSON.stringify(report, null, 2));
});
