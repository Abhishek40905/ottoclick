import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { nodeFileTrace } from '@vercel/nft';
import { build } from 'esbuild';
import { getIndexablePaths, getPageSeo, getRenderablePaths, renderPage, routeAliases, serializeJsonLd } from '../dist-ssr/entry-server.js';

const out = '.vercel/output';
const statics = join(out, 'static');
const legacy = JSON.parse(await readFile('scripts/live-redirects.json', 'utf8'));
const liveSitemap = await readFile('scripts/live-sitemap.xml', 'utf8');
const robots = await readFile('scripts/live-robots.txt', 'utf8');
const template = await readFile('dist/index.html', 'utf8');
const staging = process.env.OTTOCLICK_RELEASE !== 'production';
const functionsBase = process.env.OTTOCLICK_FUNCTIONS_BASE_URL;
const commerceEndpoint = process.env.OTTOCLICK_COMMERCE_FUNCTION_URL;
const methods = ['GET', 'HEAD'];
const escapePattern = value => value.replace(/[.*+?^{}\x24()|[\]\\]/g, '\\$&');
const insensitive = value => escapePattern(value).replace(/[a-z]/g, c => '[' + c + c.toUpperCase() + ']');
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);
const redirect = (src, destination) => ({ src, methods, status: 301, headers: { Location: destination } });
const paths = new Set([
  ...getRenderablePaths(), '/admin/', '/checkout/ottoclick-fireguard/',
]);
const livePaths = Array.from(liveSitemap.matchAll(/<loc>([^<]+)<\/loc>/g), result => new URL(result[1]).pathname);
const missing = livePaths.filter(path => !paths.has(path));
if (missing.length) throw new Error('React does not render live sitemap URLs: ' + missing.join(', '));

await rm(out, { recursive: true, force: true });
await mkdir(statics, { recursive: true });
await cp('dist', statics, { recursive: true });
const routes = [
  ...(staging ? [{ src: '^/.*$', headers: { 'X-Robots-Tag': 'noindex, follow' }, continue: true }] : []),
  redirect('^/(?:wp-sitemap|sitemap_index)\\.xml$', '/sitemap.xml'),
  redirect('^/account/?$', '/product/ottoclick-fireguard/'),
];

function httpsEndpoint(value, variable) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.search || url.hash || url.username || url.password) {
    throw new Error(variable + ' must be an HTTPS URL without credentials, a query or a fragment.');
  }
  return url.href.replace(/\/$/, '');
}

const firebaseBase = functionsBase && httpsEndpoint(functionsBase, 'OTTOCLICK_FUNCTIONS_BASE_URL');
if (process.env.OTTOCLICK_RELEASE === 'live-check' && (
  process.env.VERCEL_ENV !== 'preview' || process.env.VERCEL_GIT_COMMIT_REF !== 'preview/fireguard-live' ||
  firebaseBase || commerceEndpoint || process.env.VITE_FIREBASE_FUNCTIONS_URL
)) {
  throw new Error('Live checkout preview requires the dedicated branch and local Vercel payment function.');
}
if (!staging) {
  const project = process.env.VITE_FIREBASE_PROJECT_ID;
  if (project !== 'ottoclick-staging' || process.env.VERCEL_ENV !== 'production' ||
      (firebaseBase && firebaseBase !== `https://asia-south1-${project}.cloudfunctions.net`) ||
      commerceEndpoint || process.env.VITE_FIREBASE_FUNCTIONS_URL) {
    throw new Error('Production requires matching Firebase web and Functions projects with no endpoint overrides.');
  }
}
const commerce = commerceEndpoint ? httpsEndpoint(commerceEndpoint, 'OTTOCLICK_COMMERCE_FUNCTION_URL')
  : firebaseBase && firebaseBase + '/commerce';
if (commerce) routes.push({ src: '^/api/commerce/?$', dest: commerce });
else routes.push({ src: '^/api/commerce/?$', dest: '/api/commerce' });
if (firebaseBase) {
  routes.push({ src: '^/api/inquiries/?$', dest: firebaseBase + '/inquiries' });
} else {
  const target = join(out, 'functions', 'api', 'inquiries.func');
  await mkdir(target, { recursive: true });
  await copyFile('scripts/inquiries.cjs', join(target, 'inquiries.cjs'));
  await writeFile(join(target, '.vc-config.json'), JSON.stringify({
    runtime: 'nodejs22.x', handler: 'inquiries.cjs', launcherType: 'Nodejs', shouldAddHelpers: false,
  }));
  routes.push({ src: '^/api/inquiries/?$', dest: '/api/inquiries' });
}

const redirects = new Map([...routeAliases, ...Object.entries(legacy)].map(([from, to]) => [from.replace(/\/$/, ''), to]));
for (const [from, to] of Object.entries(legacy)) redirects.set(from.replace(/\/$/, ''), to);
for (const [from, to] of redirects) {
  if (from && from + '/' !== to) routes.push(redirect('^' + insensitive(from) + '/?$', to));
}
routes.push({
  src: '^/ottoclick-release(?:-seo)?-20261129/((?:assets|products)/.+|(?:cursor|favicon|icons)\\.svg)$',
  methods, dest: '/$1', check: true,
});

function pageHtml(pathname) {
  const page = renderPage(pathname);
  const seo = getPageSeo(pathname);
  const tags = [
    '<title>' + escapeHtml(seo.title) + '</title>',
    '<meta name="description" content="' + escapeHtml(seo.description) + '">',
    '<meta name="robots" content="' + (staging ? 'noindex, follow' : seo.robots) + '">',
    ...(seo.canonical ? ['<link rel="canonical" href="' + escapeHtml(seo.canonical) + '">'] : []),
    '<meta property="og:title" content="' + escapeHtml(seo.title) + '">',
    '<meta property="og:description" content="' + escapeHtml(seo.description) + '">',
    '<meta property="og:type" content="' + escapeHtml(seo.openGraphType) + '">',
    ...(seo.canonical ? ['<meta property="og:url" content="' + escapeHtml(seo.canonical) + '">'] : []),
    '<meta property="og:image" content="' + escapeHtml(seo.image) + '">',
    ...(seo.structuredData ? ['<script id="ottoclick-page-schema" type="application/ld+json">' + serializeJsonLd(seo.structuredData) + '</script>'] : []),
  ].join('\n');
  return template.replace(/<title>[^<]*<\/title>/, '')
    .replace(/<meta (?:name="description"|property="og:[^"]+")[^>]*>/g, '')
    .replace('</head>', () => tags + '\n</head>')
    .replace('<div id="root"></div>', () => '<div id="root">' + page.html + '</div>');
}

for (const pathname of paths) {
  const file = join(statics, pathname.slice(1), 'index.html');
  const canonicalNoSlash = pathname.slice(0, -1);
  const destination = pathname + 'index.html';
  if (canonicalNoSlash) routes.push(redirect('^' + escapePattern(canonicalNoSlash) + '$', pathname));
  if (/^\/(blog|product)\/[^/]+\/$/.test(pathname)) {
    const [section, slug] = pathname.slice(1).split('/');
    routes.push(redirect('^/' + section + 's/' + escapePattern(slug) + '/?$', pathname));
  }
  routes.push({ src: '^' + escapePattern(pathname) + '$', methods, dest: destination });
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, pageHtml(pathname));
}

const additional = getIndexablePaths().filter(path => path.includes('fireguard') && !livePaths.includes(path));
const sitemap = liveSitemap.replace('</urlset>', () => additional.map(path =>
  '  <url><loc>https://ottoclick.in' + escapeHtml(path) + '</loc></url>\n').join('') + '</urlset>');
await writeFile(join(statics, 'sitemap.xml'), sitemap);
await writeFile(join(statics, 'robots.txt'), robots);
await writeFile(join(statics, '404.html'), pageHtml('/__ottoclick_missing__'));
routes.push({ handle: 'filesystem' }, { src: '^/.*$', status: 404, dest: '/404.html' });
await writeFile(join(out, 'config.json'), JSON.stringify({ version: 3, routes }, null, 2));
if (!commerce) {
  const entry = 'scripts/vercel-commerce.mjs';
  const target = join(out, 'functions', 'api', 'commerce.func');
  const { fileList } = await nodeFileTrace([entry]);
  // Vercel's Node launcher cannot require the ESM-only jose package from jwks-rsa.
  const jose = [...fileList].find(file => file.replaceAll('\\', '/').endsWith('jose/dist/webapi/index.js'));
  if (!jose) throw new Error('Missing Firebase Auth dependency jose');
  for (const source of fileList) {
    const destination = join(target, source);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(source, destination);
  }
  await build({ entryPoints: [jose], outfile: join(target, jose), bundle: true, platform: 'node', format: 'cjs' });
  await writeFile(join(target, dirname(jose), 'package.json'), '{"type":"commonjs"}');
  await writeFile(join(target, '.vc-config.json'), JSON.stringify({
    runtime: 'nodejs24.x',
    handler: entry,
    launcherType: 'Nodejs',
    shouldAddHelpers: false,
  }, null, 2));
}
console.log('Rendered ' + paths.size + ' React routes; preserved ' + livePaths.length + ' live sitemap entries.');
