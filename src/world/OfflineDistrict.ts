import type { CityData, LatLon } from '../types';
import { parseOverpassJson } from './OsmFetcher';
import { readTerrainGrid } from './Terrain';

export const monacoPackUrl = 'offline/monaco-portier.json';
const maxPackBytes = 8 * 1024 * 1024;

export async function loadDemo(): Promise<CityData> {
  const { default: asset } = await import('../../world-assets/offline-district.json');
  return asset.city as CityData;
}

export async function readOfflineDistrict(file: File): Promise<CityData> {
  if (file.size > maxPackBytes) throw new Error('Offline district exceeds 8 MiB');
  const pack = JSON.parse(await file.text());
  const { name, origin, radius, elements } = pack ?? {};
  if (pack?.version !== 1 || typeof name !== 'string' || !name.trim() || name.length > 120 ||
      !Number.isFinite(origin?.lat) || Math.abs(origin.lat) >= 90 ||
      !Number.isFinite(origin?.lon) || Math.abs(origin.lon) > 180 ||
      !Number.isFinite(radius) || radius < 50 || radius > 1500 ||
      !Array.isArray(elements) || elements.length > 15_000) {
    throw new Error('Invalid offline district');
  }
  const validCoordinate = (point: LatLon | undefined) => !!point && Number.isFinite(point.lat) &&
    Math.abs(point.lat) <= 90 && Number.isFinite(point.lon) && Math.abs(point.lon) <= 180;
  for (const el of elements) {
    if (!el || !['node', 'way', 'relation'].includes(el.type) || !Number.isSafeInteger(el.id) ||
        typeof el.tags !== 'object' || el.tags === null || !Object.values(el.tags).every(tag => typeof tag === 'string') ||
        (el.geometry !== undefined && (!Array.isArray(el.geometry) || !el.geometry.every(validCoordinate))) ||
        (el.nodes !== undefined && (!Array.isArray(el.nodes) || !el.nodes.every(Number.isSafeInteger))) ||
        (el.type === 'node' && !validCoordinate(el)) ||
        (el.center !== undefined && !validCoordinate(el.center))) throw new Error('Invalid offline OSM geometry');
  }
  const terrain = readTerrainGrid(pack.terrain);
  if (pack.terrain !== undefined && (!terrain || terrain.heights.length > 60_000)) throw new Error('Invalid offline elevation grid');
  const city = parseOverpassJson(name, origin, radius, elements);
  if (!city.roads.length && !city.buildings.length && !city.areas.length) throw new Error('Empty offline district');
  city.source = 'cache';
  city.terrain = terrain;
  return city;
}
