import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { createOsmApi } from './osm-api.mjs';

const osmApi = createOsmApi();

const distDir = resolve(process.cwd(), 'dist');
const port = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
};

const server = createServer((req, res) => {
  if (osmApi.handle(req, res)) return;
  const urlPath = (req.url || '/').split('?')[0];
  let filePath = join(distDir, urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, ''));
  const fromDist = relative(distDir, filePath);
  if (isAbsolute(fromDist) || fromDist.split(/[\\/]/)[0] === '..') {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(distDir, 'index.html');
  }
  const ext = extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  res.end(readFileSync(filePath));
});

server.listen(port, '127.0.0.1', () => {
  console.log(`GTA: EARTH preview server running at http://127.0.0.1:${port}`);
});
