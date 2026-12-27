import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const production = process.env.VERCEL_ENV === 'production' || process.env.VERCEL_TARGET_ENV === 'production';

const directory = dirname(fileURLToPath(import.meta.url));
const snapshot = join(directory, 'snapshot');
const output = join(directory, '..', '.vercel', 'output');
const release = '/ottoclick-release-seo-20261129';
const pages = '/__hts-pages';
const assets = '(?:assets|products)/.+|(?:cursor|favicon|icons)\\.svg';
const methods = ['GET', 'HEAD'];
const notFound = { status: 404, dest: `${pages}/404.html` };

const legacy = JSON.parse(await readFile(join(directory, 'redirects.json'), 'utf8'));
const html = (await readdir(snapshot, { recursive: true }))
  .map(file => file.split(sep).join('/'))
  .filter(file => file.endsWith('index.html')).sort();
const redirect = (src, destination) => ({ src, methods, status: 301, headers: { Location: destination } });
const routes = [
  ...(!production ? [{ src: '^/.*$', headers: { 'X-Robots-Tag': 'noindex, follow' }, continue: true }] : []),
  { src: '^/api/inquiries/?$', dest: '/api/inquiries' },
  redirect('^/(?:wp-sitemap|sitemap_index)\\.xml$', '/sitemap.xml'),
  { src: `^/(${assets})$`, methods, dest: `${release}/$1`, check: true },
  { src: `^/ottoclick-release-20261129/(${assets})$`, methods, dest: `${release}/$1`, check: true },
  ...Object.entries(legacy).map(([from, to]) => {
    const caseInsensitivePath = from.replace(/[a-z]/g, letter => `[${letter}${letter.toUpperCase()}]`);
    return redirect(`^${caseInsensitivePath}/?$`, to);
  }),
];

for (const file of html) {
  const url = '/' + file.slice(0, -'index.html'.length);
  const path = url.slice(0, -1);
  if (path && !/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(path)) throw new Error(`Invalid archive page ${file}`);
  if (path) routes.push(redirect(`^${path}$`, url));
  if (path.startsWith('/product/') || path.startsWith('/blog/')) {
    const [section, slug] = path.slice(1).split('/');
    if (!Object.hasOwn(legacy, `/${section}s/${slug}`)) {
      routes.push(redirect(`^/${section}s/${slug}/?$`, url));
    }
  }
  routes.push({ src: `^${url}$`, methods, dest: `${pages}/${file}` });
}

routes.push(
  { src: '^/robots\\.txt$', methods, dest: `${pages}/robots.txt` },
  { src: '^/sitemap\\.xml$', methods, dest: `${pages}/sitemap.xml` },
  { src: `^${release}/404\\.html$`, methods, dest: notFound.dest },
  { src: `^${pages}(?:/.*)?$`, ...notFound },
  { handle: 'filesystem' },
  { src: '^/.*$', ...notFound },
);

const staticDirectory = join(output, 'static');
const pageDirectory = join(staticDirectory, pages.slice(1));
const releaseDirectory = join(staticDirectory, release.slice(1));
const assetPaths = ['assets', 'products', 'cursor.svg', 'favicon.svg', 'icons.svg'];
await mkdir(pageDirectory, { recursive: true });
await mkdir(releaseDirectory, { recursive: true });

await cp(snapshot, pageDirectory, {
  recursive: true,
  filter: source => !assetPaths.includes(relative(snapshot, source).split(sep)[0]),
});
for (const assetPath of assetPaths) {
  await cp(join(snapshot, assetPath), join(releaseDirectory, assetPath), { recursive: true });
}

await writeFile(join(output, 'config.json'), JSON.stringify({ version: 3, routes }, null, 2) + '\n');
const inquiryFunction = join(output, 'functions', 'api', 'inquiries.func');
await mkdir(inquiryFunction, { recursive: true });
await cp(join(directory, 'inquiries.cjs'), join(inquiryFunction, 'inquiries.cjs'));
await writeFile(join(inquiryFunction, '.vc-config.json'), JSON.stringify({
  runtime: 'nodejs22.x',
  handler: 'inquiries.cjs',
  launcherType: 'Nodejs',
  shouldAddHelpers: false,
}, null, 2) + '\n');
console.log(`Prepared ${html.length} archived pages and ${routes.length} Vercel routes.`);
