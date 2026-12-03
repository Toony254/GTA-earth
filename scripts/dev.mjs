import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import esbuild from 'esbuild';
import { createOsmApi } from './osm-api.mjs';

const osmApi = createOsmApi();
const assets = new Set(['/.dev-cache/main.js', '/.dev-cache/main.css']);
const publicAssets = new Set([
  '/offline/monaco-portier.json',
  '/textures/asphalt-color.webp', '/textures/asphalt-normal.webp',
  '/textures/paving-color.webp', '/textures/paving-normal.webp',
]);

const root = process.cwd();
const port = Number(process.env.PORT || 5173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const ctx = await esbuild.context({
  entryPoints: [resolve(root, 'src/main.ts')],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  sourcemap: 'inline',
  outdir: resolve(root, '.dev-cache'),
  loader: { '.css': 'css' },
});

await ctx.rebuild();
await ctx.watch();

const devHtml = readFileSync(resolve(root, 'index.html'), 'utf8')
  .replace('</head>', '  <link rel="stylesheet" href="/.dev-cache/main.css" />\n</head>')
  .replace('<script type="module" src="/src/main.ts"></script>', '<script type="module" src="/.dev-cache/main.js"></script>');

const server = createServer((req, res) => {
  if (osmApi.handle(req, res)) return;
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/' || urlPath === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(devHtml);
    return;
  }

  const isPublicAsset = publicAssets.has(urlPath);
  if (!assets.has(urlPath) && !isPublicAsset) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const filePath = join(root, isPublicAsset ? 'public' : '', urlPath.slice(1));
  if (!existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const ext = extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  res.end(readFileSync(filePath));
});

server.listen(port, '127.0.0.1', () => {
  console.log(`GTA: EARTH dev server running at http://127.0.0.1:${port}`);
});
