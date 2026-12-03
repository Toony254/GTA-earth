import { defineConfig } from 'vite';
import { createOsmApi } from './scripts/osm-api.mjs';

export default defineConfig({
  plugins: [{
    name: 'local-osm',
    configureServer(server) {
      const api = createOsmApi();
      server.middlewares.use((req, res, next) => { if (!api.handle(req, res)) next(); });
      server.httpServer?.once('close', api.close);
    },
    configurePreviewServer(server) {
      const api = createOsmApi();
      server.middlewares.use((req, res, next) => { if (!api.handle(req, res)) next(); });
      server.httpServer.once('close', api.close);
    },
  }],
  base: './',
  server: {
    port: 5173,
    open: false,
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/osm-data/**', '**/*.osm.pbf', '**/*.sqlite*'],
    },
  },
  build: {
    target: 'esnext',
  },
  optimizeDeps: {
    exclude: ['@dimforge/rapier3d-compat'],
  },
});
