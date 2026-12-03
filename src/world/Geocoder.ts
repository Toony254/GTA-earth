import type { CityPreset } from '../types';

export const CITY_PRESETS: CityPreset[] = [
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
  const match = query.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (Number.isNaN(lat) || Number.isNaN(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }
  return {
    displayName: `Custom Coordinates (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
    lat,
    lon,
  };
}

export async function searchCityNominatim(query: string): Promise<SearchCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const coords = parseCoordinateQuery(trimmed);
  if (coords) return [coords];

  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(trimmed)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Geocoder error: ${res.status}`);
  }
  const rows = (await res.json()) as Array<{ display_name: string; lat: string; lon: string }>;
  return rows.map((r) => ({
    displayName: r.display_name,
    lat: Number(r.lat),
    lon: Number(r.lon),
  }));
}
