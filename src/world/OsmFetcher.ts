import { GeoProjection } from './GeoProjection';
import { fetchOnlineTerrain } from './OnlineTerrain';
import { readTerrainGrid } from './Terrain';
import type { AreaData, BuildingData, CityData, LatLon, PoiData, PoiKind, RoadData, StreetFeature } from '../types';

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: Array<{ lat: number; lon: number }>;
  nodes?: number[];
  tags?: Record<string, string>;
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

function sidewalkSide(tags: Record<string, string>, reversed: boolean): RoadData['sidewalk'] {
  const side = tags.sidewalk;
  const allowed = (key: string, included: boolean): boolean => {
    const value = tags[key];
    return value === undefined ? included : value === 'yes';
  };
  const both = side === 'both' || side === 'yes' || tags['sidewalk:both'] === 'yes';
  const left = allowed('sidewalk:left', both || side === 'left');
  const right = allowed('sidewalk:right', both || side === 'right');
  if (left && right) return 'both';
  if (left || right) return left !== reversed ? 'left' : 'right';
  return side !== undefined || tags['sidewalk:left'] !== undefined || tags['sidewalk:right'] !== undefined ||
    tags['sidewalk:both'] !== undefined ? 'none' : undefined;
}

function streetFeatureKind(tags: Record<string, string>): StreetFeature['kind'] | undefined {
  if (tags.highway === 'crossing') return 'crossing';
  if (tags.highway === 'traffic_signals') return 'signal';
  if (tags.highway === 'street_lamp') return 'lamp';
  if (tags.natural === 'tree') return 'tree';
  if (tags.amenity === 'bench') return 'bench';
  if (tags.amenity === 'waste_basket') return 'bin';
  if (tags.barrier === 'bollard') return 'bollard';
  return undefined;
}

function parseMeters(value?: string): number | undefined {
  const m = value?.trim().match(/^(\d+(?:\.\d+)?)\s*(m|ft)?$/i);
  if (!m) return undefined;
  const meters = Number(m[1]) * (m[2]?.toLowerCase() === 'ft' ? 0.3048 : 1);
  return Number.isFinite(meters) && meters > 0 ? meters : undefined;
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

export function parseOverpassJson(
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
  const streetFeatures: StreetFeature[] = [];

  for (const el of elements) {
    const tags = el.tags;
    if (!tags) continue;

    if (el.type === 'way' && el.geometry && el.geometry.length >= 2) {
      const pts = el.geometry.map((g) => proj.toLocal(g.lat, g.lon));

      if (tags.highway) {
        const kind = mapRoadKind(tags.highway);
        if (kind) {
          const reversed = tags.oneway === '-1';
          const width = parseMeters(tags.width);
          const ids = el.nodes?.length === pts.length ? el.nodes : undefined;
          const layer = Number(tags.layer);
          const lanes = Number(tags.lanes);
          roads.push({
            id: `road-${el.id}`,
            points: reversed ? [...pts].reverse() : pts,
            nodeIds: reversed && ids ? [...ids].reverse() : ids,
            width: width ?? roadWidthFromKind(kind),
            widthSource: width !== undefined ? 'osm-width' : 'class-estimate',
            kind,
            oneway: reversed || ['yes', '1', 'true'].includes(tags.oneway) ||
              (tags.oneway === undefined && (tags.junction === 'roundabout' || tags.highway === 'motorway')),
            layer: tags.layer !== undefined && Number.isInteger(layer) ? layer : undefined,
            bridge: Boolean(tags.bridge && tags.bridge !== 'no'),
            tunnel: Boolean(tags.tunnel && tags.tunnel !== 'no'),
            name: tags.name,
            highway: tags.highway,
            surface: tags.surface,
            lanes: Number.isInteger(lanes) && lanes >= 1 && lanes <= 12 ? lanes : undefined,
            laneMarkings: tags.lane_markings === 'no' ? false : tags.lane_markings === 'yes' ? true : undefined,
            lit: tags.lit === 'no' ? false : tags.lit === 'yes' ? true : undefined,
            sidewalk: sidewalkSide(tags, reversed),
            footAccess: ['no', 'private'].includes(tags.foot ?? tags.access) ? false :
              ['yes', 'designated', 'permissive'].includes(tags.foot) ? true : undefined,
            junction: tags.junction,
          });
        }
        continue;
      }

      if (tags.building && pts.length >= 3) {
        const metrics = computePolygonMetrics(pts);
        const seed = hashSeed(el.id);
        let levels = Number(tags['building:levels']);
        const hasLevels = Number.isFinite(levels) && levels > 0;
        if (!hasLevels) {
          const distCenter = Math.hypot(metrics.center[0], metrics.center[1]);
          const centerFactor = Math.max(0.25, 1 - distCenter / (radiusMeters * 1.1));
          levels = Math.round(2 + seed * 10 * centerFactor + Math.min(8, metrics.area / 900));
        }
        const taggedHeight = parseMeters(tags.height);
        const height = taggedHeight ?? levels * 3.5;

        const poiKind = classifyPoi(tags);
        buildings.push({
          id: `bldg-${el.id}`,
          polygon: pts,
          center: metrics.center,
          width: metrics.width,
          depth: metrics.depth,
          height,
          heightSource: taggedHeight !== undefined ? 'osm-height' : hasLevels ? 'osm-levels-estimate' : 'procedural',
          levels,
          colorSeed: seed,
          name: tags.name,
          amenity: tags.amenity,
          shop: tags.shop,
          poiKind,
          buildingType: tags.building,
          facadeMaterial: tags['building:material'],
          roofShape: tags['roof:shape'],
          roofMaterial: tags['roof:material'],
          facadeColor: tags['building:colour'],
          roofColor: tags['roof:colour'],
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
      if (el.type === 'node') {
        const kind = streetFeatureKind(tags);
        if (kind && Number.isFinite(el.lat) && Number.isFinite(el.lon)) {
          const [x, z] = proj.toLocal(el.lat!, el.lon!);
          const markings = tags['crossing:markings'];
          const marked = kind !== 'crossing' ? undefined : markings !== undefined ? markings !== 'no' :
            tags.crossing === 'unmarked' ? false : ['marked', 'zebra'].includes(tags.crossing) ? true : undefined;
          streetFeatures.push({ id: el.id, kind, x, z, marked });
        }
      }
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
    streetFeatures,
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
      points: Array.from({ length: gridRange * 2 + 1 }, (_, j): [number, number] => [(j - gridRange) * blockSize, coord]),
      width: roadWidthFromKind(kind),
      kind,
      oneway: false,
      name: i === 0 ? 'Vice Boulevard' : `Street ${i + gridRange + 1}`,
    });
    roads.push({
      id: `proc-road-v-${i}`,
      points: Array.from({ length: gridRange * 2 + 1 }, (_, j): [number, number] => [coord, (j - gridRange) * blockSize]),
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

const overpassServers = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const onlineFeatureLimit = 15_000;

async function fetchOnlineElements(origin: LatLon, radius: number, signal: AbortSignal): Promise<OverpassElement[]> {
  const area = `(around:${radius},${origin.lat},${origin.lon})`;
  const query = `[out:json][timeout:10];(
    way[highway]${area};way[building]${area};way[natural=water]${area};
    way[waterway=riverbank]${area};way[leisure=park]${area};way[landuse=grass]${area};
    node[amenity~"^(bank|atm|police|hospital|clinic|fuel)$"]${area};node[shop]${area};
    node[aeroway~"^(aerodrome|helipad)$"]${area};node[natural=tree]${area};
    node[highway~"^(crossing|traffic_signals|street_lamp)$"]${area};
    node[amenity~"^(bench|waste_basket)$"]${area};node[barrier=bollard]${area};
  );out geom ${onlineFeatureLimit + 1};`;
  for (const server of overpassServers) {
    const url = `${server}?${new URLSearchParams({ data: query })}`;
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
    const res = await fetch(url, { signal: requestSignal }).catch(() => undefined);
    signal.throwIfAborted();
    if (res?.status === 429) throw new Error('OSM provider is rate limited');
    if (!res?.ok) continue;

    const payload = await res.json().catch(() => undefined);
    signal.throwIfAborted();
    if (!Array.isArray(payload?.elements) || payload.remark) continue;
    if (payload.elements.length > onlineFeatureLimit) throw new Error('Online OSM district exceeds the feature limit');
    return payload.elements;
  }
  throw new Error('Online OSM lookup unavailable');
}

export async function fetchCityData(
  cityName: string,
  origin: LatLon,
  radiusMeters = 620,
  { signal = new AbortController().signal, source = 'online' }: { signal?: AbortSignal; source?: 'online' | 'local' } = {}
): Promise<CityData> {
  if (!Number.isFinite(origin.lat) || !Number.isFinite(origin.lon) || Math.abs(origin.lat) >= 90 ||
      Math.abs(origin.lon) > 180 || !Number.isFinite(radiusMeters) || radiusMeters < 50 || radiusMeters > 1500) {
    throw new Error('Invalid district coordinates or radius');
  }
  let elements: OverpassElement[];
  let terrain: unknown;
  if (source === 'local') {
    const params = new URLSearchParams({ lat: String(origin.lat), lon: String(origin.lon), radius: String(radiusMeters) });
    const res = await fetch(`/api/osm/district?${params}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]) });
    if (!res.ok) throw new Error('Local OSM lookup unavailable');
    ({ elements, terrain } = await res.json());
  } else {
    elements = await fetchOnlineElements(origin, radiusMeters, signal);
  }

  const city = parseOverpassJson(cityName, origin, radiusMeters, elements);
  if (city.roads.length === 0 && city.buildings.length === 0 && city.areas.length === 0 &&
      !city.pois.some(poi => !poi.id.startsWith('synthetic-poi-'))) {
    throw new Error('No supported OSM features at this location');
  }
  city.terrain = readTerrainGrid(terrain);
  if (source === 'online') {
    city.source = 'osm-online';
    try {
      city.terrain = await fetchOnlineTerrain(origin, radiusMeters, AbortSignal.any([signal, AbortSignal.timeout(6500)]));
    } catch {
      signal.throwIfAborted();
    }
  }
  return city;
}
