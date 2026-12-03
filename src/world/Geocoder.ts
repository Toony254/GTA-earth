import type { CityPreset } from '../types';

export const CITY_PRESETS: CityPreset[] = [
  {
    id: 'portier',
    name: 'Monaco · Portier',
    country: 'Monaco',
    lat: 43.7410657,
    lon: 7.4299690,
    tagline: 'Boulevard du Larvotto over Avenue des Spélugues',
  },
  {
    id: 'shibuya',
    name: 'Tokyo · Shibuya',
    country: 'Japan',
    lat: 35.6595,
    lon: 139.7004,
    tagline: 'Neon scramble & dense canyons',
  },
  {
    id: 'times-square',
    name: 'New York · Midtown',
    country: 'USA',
    lat: 40.758,
    lon: -73.9855,
    tagline: 'Liberty grid & skyscrapers',
  },
  {
    id: 'lujiazui',
    name: 'Shanghai · Lujiazui',
    country: 'China',
    lat: 31.2397,
    lon: 121.4998,
    tagline: 'Mega towers & Huangpu riverfront',
  },
  {
    id: 'miami',
    name: 'Miami · Ocean Drive',
    country: 'USA',
    lat: 25.7825,
    lon: -80.1304,
    tagline: 'Vice City beaches & boulevards',
  },
  {
    id: 'paris',
    name: 'Paris · Champs-Élysées',
    country: 'France',
    lat: 48.8698,
    lon: 2.3075,
    tagline: 'Haussmann avenues & roundabouts',
  },
  {
    id: 'london',
    name: 'London · Piccadilly',
    country: 'UK',
    lat: 51.5101,
    lon: -0.1342,
    tagline: 'Tight historic lanes & plazas',
  },
  {
    id: 'luxembourg',
    name: 'Luxembourg · Ville Haute',
    country: 'Luxembourg',
    lat: 49.6116,
    lon: 6.1319,
    tagline: 'Bridges & European old town',
  },
];

export interface SearchCandidate {
  displayName: string;
  lat: number;
  lon: number;
}

export function parseCoordinateQuery(query: string): SearchCandidate | null {
  const match = query.trim().match(/^([+-]?\d+(?:\.\d+)?)\s*[,，;；\s]\s*([+-]?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) >= 90 || Math.abs(lon) > 180) {
    return null;
  }
  return {
    displayName: `Custom Coordinates (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
    lat,
    lon,
  };
}

export async function searchLocalPlaces(query: string): Promise<SearchCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const coords = parseCoordinateQuery(trimmed);
  if (coords) return [coords];

  const params = new URLSearchParams({ q: trimmed });
  const res = await fetch(`/api/osm/places?${params}`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Local place search failed (${res.status})`);
  return (await res.json()) as SearchCandidate[];
}
