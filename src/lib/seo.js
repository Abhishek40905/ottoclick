import { blogsData } from '../data/blogsData.js';
import { productsData } from '../data/productsData.js';
import { resolveRoute } from './routing.js';

export const SITE_ORIGIN = 'https://ottoclick.in';
export const defaultSeoContent = { products: productsData, blogs: blogsData };

const sitePages = {
  home: ['/', 'OTTOCLICK – Your Comfort, Our Priority', 'Ottoclick designs and installs smart home, hotel, institutional and industrial automation in Kanpur, Uttar Pradesh and across India.'],
  about: ['/about-us/', 'About Us | Ottoclick', 'Meet the Kanpur team behind Ottoclick’s smart lighting, security, climate and building automation solutions.'],
  solutions: ['/industries/', 'Automation Solutions by Industry | Ottoclick', 'Explore Ottoclick automation for homes, hotels, educational and healthcare institutions, commercial buildings and industry.'],
  privacy: ['/privacy-policy/', 'Privacy Policy | Ottoclick', 'Learn how Ottoclick handles information submitted through its website and enquiry forms.'],
  contact: ['/contact-us/', 'Contact Us for Automation in Kanpur | Ottoclick', 'Talk to the Ottoclick team about an automation project, request a consultation, or get support for an existing installation.'],
  products: ['/product/', 'Smart Automation Products & Catalogue | Ottoclick', 'Browse Ottoclick smart touch switches, digital door locks, curtain motors, lighting controls, sensors and other automation products.'],
  blogs: ['/blog/', 'Smart Home & Building Automation Blog | Ottoclick', 'Read Ottoclick guides and insights on smart homes, lighting, digital locks, energy efficiency and building automation.'],
  'case-studies': ['/category/case-studies/', 'Automation Project Case Studies | Ottoclick', 'Explore Ottoclick automation projects, including solutions for Kanpur University and industrial wireless data transmission.'],
  'solution-home': ['/home-automation/', 'Smart Home Automation in Kanpur | Ottoclick', 'Automate lighting, climate control, curtains and home security with Ottoclick smart home solutions in Kanpur and across India.'],
  'solution-hotel': ['/hotel-automation/', 'Hotel Room Automation & Guest Room Controls | Ottoclick', 'Improve guest comfort and streamline operations with hotel lighting, room controls, access management and energy automation.'],
  'solution-institutional': ['/institutional-automation/', 'Institutional & Building Automation | Ottoclick', 'Manage lighting, energy and access across campuses, hospitals, offices and public buildings with Ottoclick automation.'],
  'solution-industrial': ['/industrial-automation/', 'Industrial Automation in Kanpur & Uttar Pradesh | Ottoclick', 'Improve plant monitoring, efficiency and safety with Ottoclick industrial automation, IoT integration and controls.'],
  faqs: ['/faqs/', 'Automation FAQs for Kanpur & Uttar Pradesh | Ottoclick', 'Find answers to common questions about Ottoclick smart home, hotel, industrial and institutional automation services, installation and warranties.'],
  account: ['/account/', 'My Account | Ottoclick', 'Sign in to your Ottoclick customer account and view your orders.'],
  checkout: ['/checkout/', 'Checkout | Ottoclick', 'Review and pay for your Ottoclick order.'],
};

const fallbackImage = '/assets/slideshow/slide-1-living.jpg';
const organization = {
  '@type': 'Organization',
  '@id': `${SITE_ORIGIN}/#organization`,
  name: 'Ottoclick',
  url: `${SITE_ORIGIN}/`,
  email: 'support@ottoclick.in',
  address: { '@type': 'PostalAddress', streetAddress: 'CSJMIF Shopping Complex, Kalyanpur', addressLocality: 'Kanpur', addressRegion: 'Uttar Pradesh', postalCode: '208024', addressCountry: 'IN' },
};

function publicImage(value) {
  try {
    const image = new URL(value || fallbackImage, SITE_ORIGIN);
    return image.protocol === 'https:' ? image.href : new URL(fallbackImage, SITE_ORIGIN).href;
  } catch {
    return new URL(fallbackImage, SITE_ORIGIN).href;
  }
}

function description(value, fallback) {
  const text = String(value || fallback).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (text.length <= 160) return text;
  const boundary = text.lastIndexOf(' ', 157);
  return `${text.slice(0, boundary > 110 ? boundary : 157).trimEnd()}…`;
}

function breadcrumbs(parent, canonical, title) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/` },
      { '@type': 'ListItem', position: 2, name: parent[0], item: `${SITE_ORIGIN}${parent[1]}` },
      { '@type': 'ListItem', position: 3, name: title, item: canonical },
    ],
  };
}

export function getRenderablePaths(content = defaultSeoContent) {
  const candidates = [
    ...Object.values(sitePages).map(([pathname]) => pathname),
    ...content.products.map(({ slug }) => `/product/${slug}/`),
    ...content.blogs.map(({ slug }) => `/blog/${slug}/`),
  ];
  return [...new Set(candidates)].filter(pathname => {
    const result = resolveRoute(pathname, content);
    return result.status === 200 && result.canonicalPath === pathname;
  });
}

export function getIndexablePaths(content = defaultSeoContent) {
  return getRenderablePaths(content).filter(pathname => getPageSeo(pathname, content).canonical === SITE_ORIGIN + pathname);
}

function normalizeModel(model) {
  return String(model || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function getPageSeo(pathname, content = defaultSeoContent) {
  const { route, canonicalPath, slug, status } = resolveRoute(pathname, content);
  const page = sitePages[route];
  const product = route === 'product-detail' && content.products.find(item => item.slug === slug);
  const article = route === 'blog-post' && content.blogs.find(item => item.slug === slug);
  const record = product || article;
  const admin = route === 'admin';
  const matchingTitles = product ? content.products.filter(item => item.title === product.title) : [];
  const model = product && normalizeModel(product.model);
  const preferredProduct = model && matchingTitles.find(item => normalizeModel(item.model) === model);
  const indexPath = preferredProduct ? `/product/${encodeURIComponent(preferredProduct.slug)}/` : canonicalPath;
  const canonical = indexPath && `${SITE_ORIGIN}${indexPath}`;
  const image = publicImage(record?.image);
  const modelLabel = product && matchingTitles.length > 1 && product.model ? ` (${product.model})` : '';
  const title = record ? `${record.title}${modelLabel} | Ottoclick` : page?.[1] || (admin ? 'Content Admin | Ottoclick' : 'Page Not Found | Ottoclick');
  const summary = description(record?.summary || record?.description, page?.[2] || (admin ? 'Manage Ottoclick website content.' : 'The requested page could not be found. Explore Ottoclick automation solutions and products.'));
  const graph = [];

  if (route === 'home') {
    graph.push(organization, { '@type': 'WebSite', '@id': `${SITE_ORIGIN}/#website`, url: `${SITE_ORIGIN}/`, name: 'Ottoclick', publisher: { '@id': organization['@id'] } });
  } else if (product) {
    graph.push(breadcrumbs(['Products', '/product/'], canonical, record.title));
  } else if (article) {
    const published = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(record.date) ? record.date : `${record.date} UTC`);
    graph.push(
      { '@type': 'BlogPosting', headline: record.title, description: summary, image, mainEntityOfPage: canonical, ...(Number.isFinite(published) && { datePublished: new Date(published).toISOString().slice(0, 10) }), author: { '@type': 'Organization', name: record.author || 'Ottoclick' }, publisher: organization },
      breadcrumbs(['Blog', '/blog/'], canonical, record.title),
    );
  }

  return {
    title, description: summary, canonical, image, status,
    robots: admin || route === 'account' || route === 'checkout' || status === 404 ? 'noindex, follow' : 'index, follow',
    openGraphType: article ? 'article' : 'website',
    structuredData: graph.length ? { '@context': 'https://schema.org', '@graph': graph } : null,
  };
}

export function serializeJsonLd(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
