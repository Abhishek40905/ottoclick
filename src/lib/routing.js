import { blogsData } from '../data/blogsData.js';
import { productsData } from '../data/productsData.js';
import { FIREGUARD_SLUG } from '../data/fireguard.js';

const pages = [
  ['home', '/'],
  ['about', '/about-us/', '/about/'],
  ['solutions', '/industries/', '/solutions/'],
  ['privacy', '/privacy-policy/', '/privacy/'],
  ['contact', '/contact-us/', '/contact/', '/any-problem/'],
  ['products', '/product/', '/products/'],
  ['blogs', '/blog/', '/blogs/'],
  ['case-studies', '/category/case-studies/'],
  ['faqs', '/faqs/', '/faq/'],
  ['solution-home', '/home-automation/'],
  ['solution-hotel', '/hotel-automation/'],
  ['solution-institutional', '/institutional-automation/'],
  ['solution-industrial', '/industrial-automation/'],
];

export const staticPagePaths = pages.map(([, canonicalPath]) => canonicalPath);

const staticRoutes = new Map(pages.flatMap(([route, canonicalPath, ...aliases]) => {
  const paths = [canonicalPath, ...aliases];
  if (route.startsWith('solution-')) {
    paths.push(`/solution${canonicalPath}`, `/solutions${canonicalPath}`);
  }
  return paths.map(path => [path, { route, canonicalPath }]);
}));

const legacyProductSlugs = new Map(Object.entries({
  'smart-switches': 'luxe-series-2-gang-switch',
  'smart-touch-switches': 'luxe-series-2-gang-switch',
  'smart-controllers': 'infinity-6-smart-wifi-touch-control-panel',
  'infinity-6-smart-touch-control-panel': 'infinity-6-smart-wifi-touch-control-panel',
  'control-panels': 'homesync-pro-4-smart-wifi-touch-panel',
  'homesync-pro-4-smart-touch-panel': 'homesync-pro-4-smart-wifi-touch-panel',
  'lighting-controllers': 'zigbee-cob-driver-dimming-cct-adjustable-7-13-5w',
  'zigbee-cob-driver-7w-13-5w': 'zigbee-cob-driver-dimming-cct-adjustable-7-13-5w',
  'curtain-controllers': 'zigbee-wifi-curtain-motor-2-5nm',
  'curtain-motor-2-5nm': 'zigbee-wifi-curtain-motor-2-5nm',
  'hvac-controllers': 'wifi-ir-rf-blaster-oc-ir-w',
  'climate-controller': 'wifi-ir-rf-blaster-oc-ir-w',
  'wifi-ir-rf-blaster': 'wifi-ir-rf-blaster-oc-ir-w',
  'sensors': 'ceiling-360-degree-sensor-oc-m3',
  'multi-sensor-pro': 'ceiling-360-degree-sensor-oc-m3',
  'ceiling-360-degree-microwave-motion-sensor': 'ceiling-360-degree-sensor-oc-m3',
  'access-control': 'series-1-smart-door-lock',
  'biometric-smart-lock': 'series-1-smart-door-lock',
  'security-systems': 'series-3-smart-door-lock',
  'series-3-pro-smart-door-lock': 'series-3-smart-door-lock',
  'gate-automation': 'automated-door-motor',
  'shutter-automation': 'garage-shutter-motor',
  'energy-management': 'wifi-circuit-breaker-63a-oc-w-pcm',
  'wifi-circuit-breaker-63a': 'wifi-circuit-breaker-63a-oc-w-pcm',
}));

export const routeAliases = [
  ...[...staticRoutes].filter(([path, page]) => path !== page.canonicalPath)
    .map(([path, page]) => [path, page.canonicalPath]),
  ...[...legacyProductSlugs].map(([slug, canonicalSlug]) => [`/product/${slug}/`, `/product/${canonicalSlug}/`]),
];

const modelSlug = value => value.toLowerCase().replace(/[/\s_-]+/g, '-');

function findProduct(products, slug) {
  const exact = products.find(product => product.slug?.toLowerCase() === slug);
  if (exact) return exact;

  const alias = legacyProductSlugs.get(slug);
  if (alias) {
    const matchedAlias = products.find(product => product.slug?.toLowerCase() === alias);
    if (matchedAlias) return matchedAlias;
  }

  const model = modelSlug(slug);
  return products.find(product => product.slug && (
    product.id?.toLowerCase() === slug ||
    (product.model && modelSlug(product.model) === model) ||
    product.title?.toLowerCase().replace(/[/\s_:+-]+/g, '-') === slug
  ));
}

export function resolveRoute(input = '/', { products = productsData, blogs = blogsData } = {}) {
  const pathname = input.split(/[?#]/, 1)[0] || '/';
  const path = (pathname.replace(/\/+$/, '') + '/').toLowerCase();
  const missing = { route: 'not-found', pathname, canonicalPath: null, slug: null, status: 404 };

  const page = staticRoutes.get(path);
  if (page) return { ...page, pathname, slug: null, status: 200 };

  if (path.startsWith('/admin/')) {
    return { route: 'admin', pathname, canonicalPath: '/admin/', slug: null, status: 200 };
  }

  if (path === '/account/') {
    return { route: 'account', pathname, canonicalPath: '/account/', slug: null, status: 200 };
  }

  const faqAlias = /^\/faqs?\/(?:home|home-automation|hotel-automation|institutional-automation|industrial-automation)\/$/;
  if (faqAlias.test(path)) {
    return { route: 'faqs', pathname, canonicalPath: '/faqs/', slug: null, status: 200 };
  }

  const detail = /^\/(products?|blogs?|checkout)\/([^/]+)\/?$/i.exec(pathname);
  if (!detail) return missing;

  let slug;
  try {
    slug = decodeURIComponent(detail[2]).trim().toLowerCase();
  } catch {
    return missing;
  }
  if (!slug || slug.includes('/')) return missing;

  const sectionName = detail[1].toLowerCase();
  if (sectionName === 'checkout') {
    if (slug !== FIREGUARD_SLUG) return missing;
    return { route: 'checkout', pathname, canonicalPath: `/checkout/${encodeURIComponent(slug)}/`, slug, status: 200 };
  }
  const isProduct = sectionName.startsWith('product');
  const item = isProduct
    ? findProduct(products, slug)
    : blogs.find(article => article.slug?.toLowerCase() === slug);
  if (!item?.slug) return missing;

  const section = isProduct ? 'product' : 'blog';
  return {
    route: isProduct ? 'product-detail' : 'blog-post',
    pathname,
    canonicalPath: `/${section}/${encodeURIComponent(item.slug)}/`,
    slug: item.slug,
    status: 200,
  };
}
