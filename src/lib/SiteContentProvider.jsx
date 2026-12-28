import { useCallback, useEffect, useMemo, useState } from 'react';
import { blogsData as defaultBlogs } from '../data/blogsData.js';
import { faqsData as defaultFaqs } from '../data/faqsData.js';
import { FIREGUARD_SLUG, fireguardCategory, fireguardProduct } from '../data/fireguard.js';
import { productCategories as defaultProductCategories, productsData as defaultProducts } from '../data/productsData.js';
import { readSiteContent } from './firebaseContent.js';
import { SiteContentContext } from './SiteContentContext.js';

const localContent = {
  products: defaultProducts,
  productCategories: defaultProductCategories,
  blogs: defaultBlogs,
  faqs: defaultFaqs,
  source: 'local',
};

function applyRows(rows, setContent) {
  const initialized = rows.some(row => row.content_type === 'config' && row.content_key === 'initialized');
  if (!initialized) return;
  const recordsOf = type => rows.filter(row => row.content_type === type).map(row => row.data);
  setContent({
    products: [fireguardProduct, ...recordsOf('product').filter(product => product.slug !== FIREGUARD_SLUG)],
    productCategories: [fireguardCategory, ...recordsOf('product_category').filter(category => category.id !== fireguardCategory.id)],
    blogs: recordsOf('blog'),
    faqs: recordsOf('faq'),
    source: 'firestore',
  });
}

export function SiteContentProvider({ children }) {
  const [content, setContent] = useState(localContent);

  const refreshSiteContent = useCallback(async () => {
    const rows = await readSiteContent();
    applyRows(rows, setContent);
  }, []);

  useEffect(() => {
    let cancelled = false;
    readSiteContent().then(rows => {
      if (!cancelled) applyRows(rows, setContent);
    }).catch(error => console.warn('Could not load site content.', error.code));
    return () => { cancelled = true; };
  }, []);

  const value = useMemo(() => ({ ...content, refreshSiteContent }), [content, refreshSiteContent]);
  return <SiteContentContext.Provider value={value}>{children}</SiteContentContext.Provider>;
}
