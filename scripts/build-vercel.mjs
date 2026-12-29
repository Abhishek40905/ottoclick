import { nodeFileTrace } from '@vercel/nft';
import { build } from 'esbuild';
import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { getIndexablePaths, getPageSeo, getRenderablePaths, renderPage, routeAliases, serializeJsonLd } from '../dist-ssr/entry-server.js';

const out = '.vercel/output';
const statics = join(out, 'static');
const legacy = JSON.parse(await readFile('scripts/live-redirects.json', 'utf8'));
const liveSitemap = await readFile('scripts/live-sitemap.xml', 'utf8');
const robots = await readFile('scripts/live-robots.txt', 'utf8');
const template = await readFile('dist/index.html', 'utf8');
const staging = process.env.OTTOCLICK_RELEASE !== 'production';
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
const cacheRoute = (src, maxAge) => ({
  src, methods, headers: { 'Cache-Control': 'public, max-age=' + maxAge + ', immutable' }, continue: true,
});
const routes = [
  cacheRoute('^/assets/[^/]+-[A-Za-z0-9_-]{8,}[.](?:js|css|woff2?|png|webp|jpe?g)$', 31536000),
  cacheRoute('^/(?:assets/|products/).+[.](?:woff2?|ttf|otf)$', 31536000),
  cacheRoute('^/(?:(?:assets/|products/).+[.](?:webp|jpe?g|png|gif|svg|mp4)|(?:favicon|icons|cursor)[.]svg)$', 2592000),
  ...(staging ? [{ src: '^/.*$', headers: { 'X-Robots-Tag': 'noindex, follow' }, continue: true }] : []),
  redirect('^/(?:wp-sitemap|sitemap_index)\\.xml$', '/sitemap.xml'),
  redirect('^/account/?$', '/product/ottoclick-fireguard/'),
];

if (!staging) {
  if (process.env.VITE_FIREBASE_PROJECT_ID !== 'ottoclick-staging' || process.env.VERCEL_ENV !== 'production' ||
      process.env.VITE_FIREBASE_FUNCTIONS_URL || process.env.VITE_FIREBASE_EMULATORS === 'true') {
    throw new Error('Production requires the Ottoclick Firebase project and same-origin API routes.');
  }
  routes.push({ src: '^/api/inquiries/?$', dest: 'https://asia-south1-ottoclick-staging.cloudfunctions.net/inquiries' });
  routes.push({ src: '^/api/otp-check/?$', dest: '/api/otp-check' });
  routes.push({ src: '^/api/commerce/?$', dest: '/api/commerce' });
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
if (!staging) {
  const otpTarget = join(out, 'functions', 'api', 'otp-check.func');
  const otpEntry = 'scripts/vercel-otp-check.mjs';
  const { fileList } = await nodeFileTrace([otpEntry]);
  for (const source of fileList) {
    const destination = join(otpTarget, source);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(source, destination);
  }
  const jose = [...fileList].find(file => file.replaceAll('\\', '/').endsWith('jose/dist/webapi/index.js'));
  if (jose) {
    await build({ entryPoints: [jose], outfile: join(otpTarget, jose), bundle: true, platform: 'node', format: 'cjs' });
    await writeFile(join(otpTarget, dirname(jose), 'package.json'), '{"type":"commonjs"}');
  }
  await writeFile(join(otpTarget, '.vc-config.json'), JSON.stringify({
    runtime: 'nodejs24.x', handler: otpEntry, launcherType: 'Nodejs', shouldAddHelpers: false,
  }));
  const entry = 'scripts/vercel-commerce.mjs';
  const target = join(out, 'functions', 'api', 'commerce.func');
  await mkdir(join(target, dirname(entry)), { recursive: true });
  await copyFile(entry, join(target, entry));
  await writeFile(join(target, '.vc-config.json'), JSON.stringify({
    runtime: 'nodejs24.x',
    handler: entry,
    launcherType: 'Nodejs',
    shouldAddHelpers: false,
  }, null, 2));
}
console.log('Rendered ' + paths.size + ' React routes; preserved ' + livePaths.length + ' live sitemap entries.');
