import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { getIndexablePaths, getPageSeo, getRenderablePaths, renderPage, routeAliases, serializeJsonLd } from '../dist-ssr/entry-server.js';

const out = '.vercel/output';
const statics = join(out, 'static');
const legacy = JSON.parse(await readFile('scripts/live-redirects.json', 'utf8'));
const liveSitemap = await readFile('scripts/live-sitemap.xml', 'utf8');
const robots = await readFile('scripts/live-robots.txt', 'utf8');
const template = await readFile('dist/index.html', 'utf8');
const staging = process.env.OTTOCLICK_RELEASE !== 'production';
const functions = process.env.OTTOCLICK_FUNCTIONS_BASE_URL;
const methods = ['GET', 'HEAD'];
const escapePattern = value => value.replace(/[.*+?^{}\x24()|[\]\\]/g, '\\$&');
const insensitive = value => escapePattern(value).replace(/[a-z]/g, c => '[' + c + c.toUpperCase() + ']');
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);
const redirect = (src, destination) => ({ src, methods, status: 301, headers: { Location: destination } });
const paths = new Set([
  ...getRenderablePaths(), '/admin/', '/account/', '/checkout/ottoclick-fireguard/',
]);
const livePaths = Array.from(liveSitemap.matchAll(/<loc>([^<]+)<\/loc>/g), result => new URL(result[1]).pathname);
const missing = livePaths.filter(path => !paths.has(path));
if (missing.length) throw new Error('React does not render live sitemap URLs: ' + missing.join(', '));

await mkdir(statics, { recursive: true });
await cp('dist', statics, { recursive: true });
const routes = [
  ...(staging ? [{ src: '^/.*$', headers: { 'X-Robots-Tag': 'noindex, follow' }, continue: true }] : []),
  redirect('^/(?:wp-sitemap|sitemap_index)\\.xml$', '/sitemap.xml'),
];

if (functions) {
  const base = new URL(functions);
  if (base.protocol !== 'https:' || base.search || base.hash || base.username || base.password) {
    throw new Error('OTTOCLICK_FUNCTIONS_BASE_URL must be an HTTPS URL.');
  }
  for (const name of ['commerce', 'inquiries']) {
    routes.push({ src: '^/api/' + name + '/?$', dest: base.href.replace(/\/$/, '') + '/' + name });
  }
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
console.log('Rendered ' + paths.size + ' React routes; preserved ' + livePaths.length + ' live sitemap entries.');
