import catalogue from '../../public/catalogue.json' with { type: 'json' };
import { fireguardProduct, fireguardCategory } from './fireguard.js';

// The browser and the server render exactly the same release of the catalogue.
export const productsData = [fireguardProduct, ...catalogue.product];
export const productCategories = [fireguardCategory, ...catalogue.product_category];
export const blogsData = catalogue.blog;
export const faqsData = catalogue.faq;
