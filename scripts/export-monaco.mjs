import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createOsmApi } from './osm-api.mjs';

const name = 'Monaco · Portier';
const origin = { lat: 43.7410657, lon: 7.429969 };
const radius = 580;
const output = process.argv[2] ? pathToFileURL(resolve(process.argv[2])) : new URL('../public/offline/monaco-portier.json', import.meta.url);
const api = createOsmApi();
const server = createServer((req, res) => {
  if (!api.handle(req, res)) res.writeHead(404).end();
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
try {
  const params = new URLSearchParams({ ...origin, radius });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/osm/district?${params}`);
  if (!response.ok) throw new Error(`Monaco index unavailable (HTTP ${response.status})`);
  const { elements, terrain } = await response.json();
  if (!elements.some(element => element.type === 'way' && element.id === 92627405) || !terrain) {
    throw new Error('The Portier bridge or elevation cache is missing. Index the Monaco extract and run npm run import:terrain.');
  }
  await mkdir(new URL('.', output), { recursive: true });
  const attribution = {
    map: '© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)',
    elevation: 'Mapzen Terrain Tiles (https://registry.opendata.aws/terrain-tiles/)',
  };
  await writeFile(output, `${JSON.stringify({ version: 1, name, origin, radius, attribution, elements, terrain })}\n`, { flag: 'wx' });
  console.log(`${elements.length} features and ${terrain.cols} × ${terrain.rows} DEM samples written to ${output.pathname}`);
} finally {
  await new Promise(resolve => server.close(resolve));
  api.close();
}
