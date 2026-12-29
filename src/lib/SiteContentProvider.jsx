import { productsData, productCategories, blogsData, faqsData } from '../data/catalogue.js';
import { SiteContentContext } from './SiteContentContext.js';

const content = { products: productsData, productCategories, blogs: blogsData, faqs: faqsData };

export function SiteContentProvider({ children }) {
  return <SiteContentContext.Provider value={content}>{children}</SiteContentContext.Provider>;
}
