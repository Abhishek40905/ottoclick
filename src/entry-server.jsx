export { getIndexablePaths, getPageSeo, getRenderablePaths, serializeJsonLd } from './lib/seo.js';
export { routeAliases } from './lib/routing.js';
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import App from './App.jsx';
import { SiteContentProvider } from './lib/SiteContentProvider.jsx';
import { resolveRoute } from './lib/routing.js';

export function renderPage(pathname) {
  const page = resolveRoute(pathname);
  const html = renderToString(
    <StrictMode>
      <SiteContentProvider>
        <App path={page.pathname} />
      </SiteContentProvider>
    </StrictMode>,
  );

  return { ...page, html };
}
