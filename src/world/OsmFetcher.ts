import { GeoProjection } from './GeoProjection';
import type { AreaData, BuildingData, CityData, LatLon, PoiData, PoiKind, RoadData } from '../types';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const DB_NAME = 'gta-earth-city-cache';
const STORE_NAME = 'cities';

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: Array<{ lat: number; lon: number }>;
  tags?: Record<string, string>;
}

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readCityCache(key: string): Promise<CityData | null> {
  try {
    const db = await openCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as CityData | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeCityCache(key: string, data: CityData): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ ...data, source: 'cache' }, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore storage quota failures
  }
}

function classifyPoi(tags?: Record<string, string>): PoiKind | undefined {
  if (!tags) return undefined;
  if (tags.amenity === 'bank' || tags.amenity === 'atm') return 'bank';
  if (tags.amenity === 'police') return 'police';
  if (tags.amenity === 'hospital' || tags.amenity === 'clinic') return 'hospital';
  if (tags.amenity === 'fuel' || tags.shop === 'car_repair' || tags.shop === 'car') return 'garage';
  if (tags.aeroway === 'aerodrome' || tags.aeroway === 'helipad' || tags.aeroway === 'runway') return 'aeroway';
  if (tags.shop) return 'shop';
  return undefined;
}

function roadWidthFromKind(kind: RoadData['kind']): number {
  switch (kind) {
    case 'motorway':
      return 14;
    case 'primary':
      return 11.5;
    case 'secondary':
      return 9;
    case 'residential':
      return 7;
    case 'footway':
      return 3.2;
  }
}

function mapRoadKind(highway: string): RoadData['kind'] | null {
  if (['motorway', 'trunk', 'motorway_link', 'trunk_link'].includes(highway)) return 'motorway';
  if (['primary', 'primary_link'].includes(highway)) return 'primary';
  if (['secondary', 'tertiary', 'secondary_link', 'tertiary_link'].includes(highway)) return 'secondary';
  if (['residential', 'unclassified', 'service', 'living_street'].includes(highway)) return 'residential';
  if (['pedestrian', 'footway', 'path', 'cycleway'].includes(highway)) return 'footway';
  return null;
}

function hashSeed(id: number): number {
  const x = Math.sin(id * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function computePolygonMetrics(pts: Array<[number, number]>): {
  center: [number, number];
  width: number;
  depth: number;
  area: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let sx = 0;
  let sz = 0;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    sx += x;
    sz += z;
  }
  const n = Math.max(1, pts.length);
  const width = Math.max(4, maxX - minX);
  const depth = Math.max(4, maxZ - minZ);
  return {
    center: [sx / n, sz / n],
    width,
    depth,
    area: width * depth,
  };
}

function parseOverpassJson(
  cityName: string,
  origin: LatLon,
  radiusMeters: number,
  elements: OverpassElement[]
): CityData {
  const proj = new GeoProjection(origin);
  const buildings: BuildingData[] = [];
  const roads: RoadData[] = [];
  const areas: AreaData[] = [];
  const pois: PoiData[] = [];

  for (const el of elements) {
    const tags = el.tags;
    if (!tags) continue;

    if (el.type === 'way' && el.geometry && el.geometry.length >= 2) {
      const pts = el.geometry.map((g) => proj.toLocal(g.lat, g.lon));

      if (tags.highway) {
        const kind = mapRoadKind(tags.highway);
        if (kind) {
          roads.push({
            id: `road-${el.id}`,
            points: pts,
            width: roadWidthFromKind(kind),
            kind,
            oneway: tags.oneway === 'yes',
            name: tags.name,
          });
        }
        continue;
      }

      if (tags.building && pts.length >= 3) {
        const metrics = computePolygonMetrics(pts);
        const seed = hashSeed(el.id);
        let levels = Number(tags['building:levels']);
        if (!Number.isFinite(levels) || levels <= 0) {
          const distCenter = Math.hypot(metrics.center[0], metrics.center[1]);
          const centerFactor = Math.max(0.25, 1 - distCenter / (radiusMeters * 1.1));
          levels = Math.round(2 + seed * 10 * centerFactor + Math.min(8, metrics.area / 900));
        }
        let height = Number(tags.height?.replace(/[^\d.]/g, ''));
        if (!Number.isFinite(height) || height <= 0) {
          height = levels * 3.5;
        }
        height = Math.max(4, Math.min(180, height));

        const poiKind = classifyPoi(tags);
        buildings.push({
          id: `bldg-${el.id}`,
          polygon: pts,
          center: metrics.center,
          width: metrics.width,
          depth: metrics.depth,
          height,
          levels,
          colorSeed: seed,
          name: tags.name,
          amenity: tags.amenity,
          shop: tags.shop,
          poiKind,
        });

        if (poiKind) {
          const ll = proj.toLatLon(metrics.center[0], metrics.center[1]);
          pois.push({
            id: `poi-${el.id}`,
            kind: poiKind,
            name: tags.name || poiKind.toUpperCase(),
            x: metrics.center[0],
            z: metrics.center[1],
            width: metrics.width,
            depth: metrics.depth,
            lat: ll.lat,
            lon: ll.lon,
            enterable: poiKind !== 'aeroway',
          });
        }
        continue;
      }

      if (
        (tags.natural === 'water' || tags.waterway === 'riverbank' || tags.leisure === 'park' || tags.landuse === 'grass') &&
        pts.length >= 3
      ) {
        areas.push({
          id: `area-${el.id}`,
          polygon: pts,
          kind: tags.natural === 'water' || tags.waterway ? 'water' : 'park',
        });
      }
    } else if (tags && (el.lat !== undefined || el.center !== undefined)) {
      const poiKind = classifyPoi(tags);
      if (poiKind) {
        const lat = el.lat ?? el.center!.lat;
        const lon = el.lon ?? el.center!.lon;
        const [x, z] = proj.toLocal(lat, lon);
        pois.push({
          id: `poi-node-${el.id}`,
          kind: poiKind,
          name: tags.name || poiKind.toUpperCase(),
          x,
          z,
          width: 18,
          depth: 16,
          lat,
          lon,
          enterable: poiKind !== 'aeroway',
        });
      }
    }
  }

  ensureCorePois(pois, origin, proj);
  const filteredPois = declusterPois(pois);

  return {
    cityName,
    origin,
    radiusMeters,
    source: 'osm',
    buildings,
    roads,
    areas,
    pois: filteredPois,
  };
}

function declusterPois(pois: PoiData[]): PoiData[] {
  const kept: PoiData[] = [];
  for (const p of pois) {
    // Always keep key landmarks; decluster dense shops in downtown cores (like Shibuya)
    if (p.kind === 'shop') {
      const tooClose = kept.some((k) => k.kind === 'shop' && Math.hypot(k.x - p.x, k.z - p.z) < 65);
      if (tooClose) continue;
    }
    kept.push(p);
  }
  return kept;
}

function ensureCorePois(pois: PoiData[], origin: LatLon, proj: GeoProjection): void {
  const required: Array<{ kind: PoiKind; name: string; offset: [number, number]; enterable: boolean }> = [
    { kind: 'bank', name: 'Metro Reserve Bank', offset: [65, -45], enterable: true },
    { kind: 'shop', name: '24/7 Neon Mart', offset: [-55, 42], enterable: true },
    { kind: 'police', name: 'Central Precinct', offset: [110, 95], enterable: true },
    { kind: 'garage', name: 'Pay & Spray Custom', offset: [-95, -75], enterable: true },
  ];

  for (const req of required) {
    if (!pois.some((p) => p.kind === req.kind)) {
      const [x, z] = req.offset;
      const ll = proj.toLatLon(x, z);
      pois.push({
        id: `synthetic-poi-${req.kind}`,
        kind: req.kind,
        name: req.name,
        x,
        z,
        width: 20,
        depth: 16,
        lat: ll.lat ?? origin.lat,
        lon: ll.lon ?? origin.lon,
        enterable: req.enterable,
      });
    }
  }
}

export function generateProceduralCity(cityName: string, origin: LatLon, radiusMeters: number): CityData {
  const proj = new GeoProjection(origin);
  const roads: RoadData[] = [];
  const buildings: BuildingData[] = [];
  const areas: AreaData[] = [];
  const pois: PoiData[] = [];

  const gridRange = 5;
  const blockSize = 90;
  const halfSpan = gridRange * blockSize;

  for (let i = -gridRange; i <= gridRange; i++) {
    const coord = i * blockSize;
    const kind: RoadData['kind'] = i === 0 ? 'motorway' : Math.abs(i) % 2 === 0 ? 'primary' : 'secondary';
    roads.push({
      id: `proc-road-h-${i}`,
      points: [
        [-halfSpan, coord],
        [halfSpan, coord],
      ],
      width: roadWidthFromKind(kind),
      kind,
      oneway: false,
      name: i === 0 ? 'Vice Boulevard' : `Street ${i + gridRange + 1}`,
    });
    roads.push({
      id: `proc-road-v-${i}`,
      points: [
        [coord, -halfSpan],
        [coord, halfSpan],
      ],
      width: roadWidthFromKind(kind),
      kind,
      oneway: false,
      name: i === 0 ? 'Central Avenue' : `Avenue ${i + gridRange + 1}`,
    });
  }

  // Park in one block
  areas.push({
    id: 'proc-park-1',
    kind: 'park',
    polygon: [
      [-blockSize + 12, -blockSize + 12],
      [-12, -blockSize + 12],
      [-12, -12],
      [-blockSize + 12, -12],
    ],
  });

  // Water canal along south edge
  areas.push({
    id: 'proc-water-1',
    kind: 'water',
    polygon: [
      [-halfSpan, halfSpan + 16],
      [halfSpan, halfSpan + 16],
      [halfSpan, halfSpan + 160],
      [-halfSpan, halfSpan + 160],
    ],
  });

  let idx = 0;
  for (let gx = -gridRange; gx < gridRange; gx++) {
    for (let gz = -gridRange; gz < gridRange; gz++) {
      if (gx === -1 && gz === -1) continue; // park block
      if (gx === 0 && gz === 0) continue; // central spawn plaza

      const x0 = gx * blockSize + 13;
      const z0 = gz * blockSize + 13;
      const span = blockSize - 26;

      // Split block into 2x2 parcels
      for (let px = 0; px < 2; px++) {
        for (let pz = 0; pz < 2; pz++) {
          idx++;
          const seed = hashSeed(idx * 31 + Math.round(origin.lat * 100));
          const pw = span * 0.44;
          const pd = span * 0.44;
          const bx = x0 + px * (span * 0.52) + pw * 0.5;
          const bz = z0 + pz * (span * 0.52) + pd * 0.5;
          const dist = Math.hypot(bx, bz);
          const height = Math.max(8, Math.round((14 + seed * 72) * Math.max(0.35, 1 - dist / (halfSpan * 1.3))));

          const polygon: Array<[number, number]> = [
            [bx - pw / 2, bz - pd / 2],
            [bx + pw / 2, bz - pd / 2],
            [bx + pw / 2, bz + pd / 2],
            [bx - pw / 2, bz + pd / 2],
          ];

          let poiKind: PoiKind | undefined;
          let poiName: string | undefined;
          if (gx === 0 && gz === -1 && px === 1 && pz === 1) {
            poiKind = 'bank';
            poiName = 'Downtown Reserve Bank';
          } else if (gx === -1 && gz === 0 && px === 0 && pz === 1) {
            poiKind = 'shop';
            poiName = 'Neon Corner Store';
          } else if (gx === 1 && gz === 0 && px === 0 && pz === 0) {
            poiKind = 'police';
            poiName = 'Metro Police HQ';
          } else if (gx === 0 && gz === 1 && px === 0 && pz === 0) {
            poiKind = 'garage';
            poiName = 'Vice Customs Garage';
          }

          buildings.push({
            id: `proc-bldg-${idx}`,
            polygon,
            center: [bx, bz],
            width: pw,
            depth: pd,
            height,
            levels: Math.max(2, Math.round(height / 3.5)),
            colorSeed: seed,
            name: poiName,
            poiKind,
          });

          if (poiKind) {
            const ll = proj.toLatLon(bx, bz);
            pois.push({
              id: `proc-poi-${poiKind}`,
              kind: poiKind,
              name: poiName!,
              x: bx,
              z: bz,
              width: pw,
              depth: pd,
              lat: ll.lat,
              lon: ll.lon,
              enterable: true,
            });
          }
        }
      }
    }
  }

  ensureCorePois(pois, origin, proj);

  return {
    cityName: `${cityName} (Procedural Fallback)`,
    origin,
    radiusMeters,
    source: 'procedural',
    buildings,
    roads,
    areas,
    pois,
  };
}

export async function fetchCityData(
  cityName: string,
  origin: LatLon,
  radiusMeters = 620,
  onStatus?: (msg: string) => void
): Promise<CityData> {
  const cacheKey = `${origin.lat.toFixed(3)}_${origin.lon.toFixed(3)}_${radiusMeters}`;
  onStatus?.(`Checking local IndexedDB cache for ${cityName}...`);
  const cached = await readCityCache(cacheKey);
  if (cached && cached.roads.length > 0) {
    onStatus?.(`Loaded ${cityName} from local cache (${cached.buildings.length} buildings)`);
    return { ...cached, cityName };
  }

  const query = `
[out:json][timeout:18];
(
  way["highway"](around:${radiusMeters},${origin.lat},${origin.lon});
  way["building"](around:${radiusMeters},${origin.lat},${origin.lon});
  way["natural"="water"](around:${radiusMeters},${origin.lat},${origin.lon});
  way["leisure"="park"](around:${radiusMeters},${origin.lat},${origin.lon});
  node["amenity"~"bank|police|hospital|fuel"](around:${radiusMeters},${origin.lat},${origin.lon});
  node["shop"](around:${radiusMeters},${origin.lat},${origin.lon});
);
out geom;
`.trim();

  for (let i = 0; i < OVERPASS_ENDPOINTS.length; i++) {
    const endpoint = OVERPASS_ENDPOINTS[i];
    try {
      onStatus?.(`Streaming OpenStreetMap vectors (${i + 1}/${OVERPASS_ENDPOINTS.length})...`);
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 14000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      window.clearTimeout(timer);

      if (!res.ok) continue;
      const json = (await res.json()) as { elements?: OverpassElement[] };
      if (!json.elements || json.elements.length === 0) continue;

      const parsed = parseOverpassJson(cityName, origin, radiusMeters, json.elements);
      if (parsed.roads.length > 0 || parsed.buildings.length > 0) {
        await writeCityCache(cacheKey, parsed);
        onStatus?.(`Built ${cityName}: ${parsed.buildings.length} real buildings, ${parsed.roads.length} roads`);
        return parsed;
      }
    } catch {
      // try next mirror
    }
  }

  onStatus?.(`OSM mirrors busy/offline — generating procedural ${cityName} district...`);
  return generateProceduralCity(cityName, origin, radiusMeters);
}
