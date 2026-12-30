import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const backend = process.env.BACKEND_URL ?? 'http://127.0.0.1:4000';

// Link previews need full addresses. Vercel gives the address while building;
// SITE_URL can replace it, for example for your own domain.
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const site = process.env.SITE_URL ?? (vercel ? `https://${vercel}` : 'http://localhost:5173');
const siteAddress = { name: 'site-address', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', site.replace(/\/+$/, '')) };

// What the finished pages may load. An injected script from anywhere else does not run.
// It is not used by "npm run dev", because Vite's live updates need more. The
// headers in vercel.json add what only a header can say.
function contentPolicy(server) {
  const url = server.trim() ? new URL(server.trim()) : null;
  const connect = url ? ` ${url.origin} ${url.origin.replace(/^http/, 'ws')}` : '';
  const policy = [
    "default-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'",
    "img-src 'self' data: https://tile.openstreetmap.org", `connect-src 'self'${connect}`,
  ].join('; ');
  return {
    name: 'content-policy',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), siteAddress, contentPolicy(loadEnv(mode, import.meta.dirname, 'VITE_').VITE_BACKEND_URL ?? '')],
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
