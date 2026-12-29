import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Stamp the same local URLs in the browser bundle, static HTML and SEO metadata.
function versionPublicFiles() {
  const versions = new Map();
  function version(url) {
    if (!versions.has(url)) {
      const file = 'public' + url;
      if (!existsSync(file)) return url;
      versions.set(url, createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16));
    }
    return url + '?v=' + versions.get(url);
  }
  const stamp = source => source.replace(/(?<=["'`(])(\/(?:assets\/|products\/)?[\w./% -]+\.(?:jpe?g|svg|webp|png|gif|mp4|woff2?))(?=["'`)])/gi, version);
  return {
    name: 'public-asset-versions',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (/\/src\/.*\.(?:js|jsx|css)$/.test(id) || id.endsWith('/public/catalogue.json')) {
        return { code: stamp(code), map: null };
      }
    },
    transformIndexHtml: { order: 'pre', handler: stamp },
  };
}

export default defineConfig({
  plugins: [versionPublicFiles(), react()],
  define: {
    'import.meta.env.OTTOCLICK_LIVE_CHECKOUT': JSON.stringify(process.env.OTTOCLICK_RELEASE === 'production'),
  },
});
