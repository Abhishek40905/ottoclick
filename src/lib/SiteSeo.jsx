import { useEffect } from 'react';
import { getPageSeo, serializeJsonLd } from './seo.js';
import { useSiteContent } from './useSiteContent.js';

function setHeadElement(tag, key, name, value) {
  let element = document.head.querySelector(`${tag}[${key}="${name}"]`);
  if (value === null) {
    element?.remove();
    return null;
  }
  if (!element) {
    element = document.createElement(tag);
    element.setAttribute(key, name);
    document.head.append(element);
  }
  return element;
}

function setMeta(key, name, value) {
  setHeadElement('meta', key, name, value)?.setAttribute('content', value);
}

export default function SiteSeo({ path }) {
  const { products, blogs } = useSiteContent();

  useEffect(() => {
    const seo = getPageSeo(path, { products, blogs });
    document.title = seo.title;
    setMeta('name', 'description', seo.description);
    setMeta('name', 'robots', seo.robots);
    setMeta('property', 'og:title', seo.title);
    setMeta('property', 'og:description', seo.description);
    setMeta('property', 'og:type', seo.openGraphType);
    setMeta('property', 'og:url', seo.canonical);
    setMeta('property', 'og:image', seo.image);
    setMeta('name', 'twitter:card', 'summary_large_image');
    setHeadElement('link', 'rel', 'canonical', seo.canonical)?.setAttribute('href', seo.canonical);

    const schema = setHeadElement('script', 'id', 'ottoclick-page-schema', seo.structuredData);
    if (schema) {
      schema.type = 'application/ld+json';
      schema.textContent = serializeJsonLd(seo.structuredData);
    }
  }, [path, products, blogs]);

  return null;
}
