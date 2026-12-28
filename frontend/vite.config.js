import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const backend = process.env.BACKEND_URL ?? 'http://127.0.0.1:4000';

export default defineConfig({
  plugins: [react()],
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
});
