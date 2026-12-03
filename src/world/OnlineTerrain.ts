import type { LatLon, TerrainGrid } from '../types';

const tileSize = 256;
const mercatorLimit = 85.05112878;

export async function fetchOnlineTerrain(origin: LatLon, radius: number, signal: AbortSignal): Promise<TerrainGrid | undefined> {
  const latStep = 25 / 111320;
  const cosLat = Math.cos(origin.lat * Math.PI / 180);
  const lonStep = latStep / cosLat;
  const halfSteps = Math.ceil(radius / 25);
  const count = 2 * halfSteps + 1;
  const north = origin.lat + halfSteps * latStep;
  const west = origin.lon - halfSteps * lonStep;
  if (Math.abs(origin.lat) + halfSteps * latStep >= mercatorLimit) return undefined;

  const zoom = Math.floor(15 + Math.log2(cosLat));
  const tileCount = 2 ** zoom;
  const worldSize = tileSize * tileCount;
  // Pixel centres are offset by half a pixel. Keep longitude unwrapped across ±180°.
  const xs = Array.from({ length: count }, (_, i) => (west + i * lonStep + 180) / 360 * worldSize - 0.5);
  const ys = Array.from({ length: count }, (_, i) => {
    const lat = (north - i * latStep) * Math.PI / 180;
    return Math.max(0, Math.min(worldSize - 1, (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2 * worldSize - 0.5));
  });
  const tileIndex = (pixel: number) => Math.floor(pixel / tileSize);
  const tiles = new Map<string, Uint8ClampedArray>();
  const requests: Promise<void>[] = [];
  for (let y = tileIndex(ys[0]); y <= tileIndex(Math.min(worldSize - 1, Math.floor(ys[count - 1]) + 1)); y++) {
    for (let x = tileIndex(xs[0]); x <= tileIndex(Math.floor(xs[count - 1]) + 1); x++) {
      const wrappedX = ((x % tileCount) + tileCount) % tileCount;
      requests.push((async () => {
        const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${wrappedX}/${y}.png`;
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error(`Elevation tile returned ${response.status}`);
        const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
        try {
          const ctx = new OffscreenCanvas(tileSize, tileSize).getContext('2d');
          if (!ctx || bitmap.width !== tileSize || bitmap.height !== tileSize) throw new Error('Invalid Terrarium tile');
          ctx.drawImage(bitmap, 0, 0);
          tiles.set(`${x}/${y}`, ctx.getImageData(0, 0, tileSize, tileSize).data);
        } finally {
          bitmap.close();
        }
      })());
    }
  }
  await Promise.all(requests);

  function height(x: number, y: number): number {
    const col = tileIndex(x), row = tileIndex(y);
    const data = tiles.get(`${col}/${row}`)!;
    const i = ((y - row * tileSize) * tileSize + x - col * tileSize) * 4;
    return data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
  }
  const heights = ys.flatMap(y => xs.map(x => {
    const left = Math.floor(x), top = Math.floor(y);
    const bottom = Math.min(top + 1, worldSize - 1);
    const u = x - left, v = y - top;
    const a = height(left, top) * (1 - u) + height(left + 1, top) * u;
    const b = height(left, bottom) * (1 - u) + height(left + 1, bottom) * u;
    return Math.round((a * (1 - v) + b * v) * 100) / 100;
  }));
  return { cols: count, rows: count, west, north, lonStep, latStep, heights, source: `Mapzen Terrain Tiles (AWS Terrarium z${zoom})` };
}
