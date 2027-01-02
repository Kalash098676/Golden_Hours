import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { SERVERS } from '../backend/src/areas/overpassServers.js';
import { SEARCH_ORIGIN } from './src/map/search.js';
import { tilesFrom } from './src/map/tiles.js';

const backend = process.env.BACKEND_URL ?? 'http://127.0.0.1:4000';

// Link previews need full addresses. Vercel gives the address while building;
// SITE_URL can replace it, for example for your own domain.
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const site = process.env.SITE_URL ?? (vercel ? `https://${vercel}` : 'http://localhost:5173');
const siteAddress = { name: 'site-address', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', site.replace(/\/+$/, '')) };

// What the finished pages may load. An injected script from anywhere else does not run.
// It is not used by "npm run dev", because Vite's live updates need more. The
// headers in vercel.json add what only a header can say.
function contentPolicy(env) {
  const urls = [env.VITE_BACKEND_URL, env.VITE_STANDBY_URL].filter((address) => address?.trim()).map((address) => new URL(address.trim()).origin);
  const connect = urls.map((origin) => ` ${origin} ${origin.replace(/^http/, 'ws')}`).join('');
  const roads = SERVERS.map((address) => new URL(address).origin).join(' '); // admins download the roads of new maps
  const policy = [
    "default-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'",
    `img-src 'self' data: ${tilesFrom(env).origin}`, `connect-src 'self' ${SEARCH_ORIGIN} ${roads}${connect}`,
  ].join('; ');
  return {
    name: 'content-policy',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
  };
}

const FIRST_FONTS = /barlow-(latin-400|condensed-latin-700)-normal.*\.woff2$/;

// The home page is a separate download. Without this hint, the browser would find it, and the fonts of its first
// lines, only after it has run the main file.
const homeFirst = {
  name: 'home-first',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      const home = Object.values(bundle).find(({ facadeModuleId }) => facadeModuleId?.endsWith('/src/pages/HomePage.jsx'));
      const files = [home.fileName, ...home.imports].filter((file) => !bundle[file].isEntry);
      const styles = new Set(files.flatMap((file) => [...bundle[file].viteMetadata.importedCss]));
      const fonts = Object.keys(bundle).filter((file) => FIRST_FONTS.test(file));
      return [
        ...fonts.map((file) => ({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: true, href: `/${file}` }, injectTo: 'head' })),
        ...files.map((file) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${file}` }, injectTo: 'head' })),
        ...[...styles].map((file) => ({ tag: 'link', attrs: { rel: 'preload', as: 'style', crossorigin: true, href: `/${file}` }, injectTo: 'head' })),
      ];
    },
  },
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), siteAddress, homeFirst, contentPolicy(loadEnv(mode, import.meta.dirname, 'VITE_'))],
  server: {
    // The public demo shares the engine and the road data. Only these folders
    // can be read, so backend/.env stays out of reach.
    fs: { allow: ['.', '../backend/src', '../backend/data', '../ml/output'] },
    port: 5173,
    strictPort: true, // the backend only accepts sockets from this port
    // The browser talks to one address and Vite forwards to the backend,
    // so we need no CORS setup.
    proxy: {
      '/api': backend,
      '/ws': { target: backend, ws: true },
    },
  },
}));
