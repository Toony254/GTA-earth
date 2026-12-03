import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { PNG } from 'pngjs';
import { terrainCachePath } from './terrain-data.mjs';

// Covers Monaco and the 1.5 km maximum district radius around it.
const west = 7.385;
const east = 7.465;
const north = 43.772;
const south = 43.703;
const zoom = 15;
const tileSize = 256;
const worldSize = tileSize * 2 ** zoom;
const latStep = 13.5 / 111320;
const lonStep = latStep / Math.cos((north + south) / 2 * Math.PI / 180);
const cols = Math.ceil((east - west) / lonStep) + 1;
const rows = Math.ceil((north - south) / latStep) + 1;
const source = `Mapzen Terrain Tiles (AWS Terrarium z${zoom})`;

// Tile values are at pixel centres. Shift projected coordinates so pixel (0, 0)
// is centred at the origin and we can interpolate across tile boundaries.
const pixelX = (lon) => (lon + 180) / 360 * worldSize - 0.5;
const pixelY = (lat) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * worldSize - 0.5;
const tileIndex = (pixel) => Math.floor(pixel / tileSize);
const tiles = new Map();

async function loadTile(x, y) {
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${x}/${y}.png`;
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Terrarium tile returned HTTP ${response.status}: ${url}`);
  const { data, width, height } = PNG.sync.read(Buffer.from(await response.arrayBuffer()));
  if (width !== tileSize || height !== tileSize) throw new Error(`Unexpected Terrarium tile dimensions: ${url}`);
  tiles.set(`${x}/${y}`, data);
}

function heightAtPixel(x, y) {
  const data = tiles.get(`${tileIndex(x)}/${tileIndex(y)}`);
  const i = ((y % tileSize) * tileSize + (x % tileSize)) * 4;
  return data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
}

function interpolate(x, y) {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const tx = x - left;
  const ty = y - top;
  const upper = heightAtPixel(left, top) * (1 - tx) + heightAtPixel(left + 1, top) * tx;
  const lower = heightAtPixel(left, top + 1) * (1 - tx) + heightAtPixel(left + 1, top + 1) * tx;
  return Math.round((upper * (1 - ty) + lower * ty) * 100) / 100;
}

const xs = Array.from({ length: cols }, (_, col) => pixelX(west + col * lonStep));
const ys = Array.from({ length: rows }, (_, row) => pixelY(north - row * latStep));
for (let y = tileIndex(ys[0]); y <= tileIndex(Math.floor(ys.at(-1)) + 1); y++) {
  const requests = [];
  for (let x = tileIndex(xs[0]); x <= tileIndex(Math.floor(xs.at(-1)) + 1); x++) {
    requests.push(loadTile(x, y));
  }
  await Promise.all(requests);
}

const heights = ys.flatMap(y => xs.map(x => interpolate(x, y)));
if (!heights.every(Number.isFinite)) throw new Error('Terrain grid has invalid heights');

await mkdir(dirname(terrainCachePath), { recursive: true });
const tempPath = `${terrainCachePath}.${randomUUID()}.tmp`;
try {
  await writeFile(tempPath, JSON.stringify({ cols, rows, west, north, lonStep, latStep, heights, source }));
  await rename(tempPath, terrainCachePath);
} finally {
  await rm(tempPath, { force: true });
}
console.log(`Prepared ${cols} × ${rows} Monaco elevation samples from ${tiles.size} tiles in ${terrainCachePath}`);
