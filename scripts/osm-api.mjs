import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createTerrainLookup } from './terrain-data.mjs';

const queryBounds = `
  SELECT DISTINCT feature_id FROM feature_bounds
  WHERE min_lon <= ? AND max_lon >= ? AND min_lat <= ? AND max_lat >= ?
`;
const maxFeatures = 50_000;

function districtParams(params) {
  const raw = ['lat', 'lon', 'radius'].map((key) => params.get(key));
  if (raw.some((value) => value === null || !value.trim())) return null;
  const [lat, lon, radius] = raw.map(Number);
  if (![lat, lon, radius].every(Number.isFinite) || Math.abs(lat) >= 90 || Math.abs(lon) > 180 || radius < 50 || radius > 1500) return null;
  return { lat, lon, radius };
}

function boundsFor({ lat, lon, radius }) {
  const dy = radius / 111320;
  const dx = Math.min(180, dy / Math.cos(lat * Math.PI / 180));
  const north = Math.min(90, lat + dy);
  const south = Math.max(-90, lat - dy);
  const west = lon - dx;
  const east = lon + dx;
  if (dx === 180) return [[180, -180, north, south]];
  if (west < -180) return [[east, -180, north, south], [180, west + 360, north, south]];
  if (east > 180) return [[180, west, north, south], [east - 360, -180, north, south]];
  return [[east, west, north, south]];
}

export function createOsmApi(path = process.env.OSM_DB || 'osm-data/world.sqlite') {
  const dbPath = resolve(path);
  const lookupTerrain = createTerrainLookup();
  let db;
  let boundsQuery;
  let featureQuery;
  let placeQuery;

  function open() {
    if (db) return true;
    let candidate;
    try {
      candidate = new DatabaseSync(dbPath, { readOnly: true });
      if (candidate.prepare('PRAGMA user_version').get().user_version !== 1) throw new Error('Unsupported OSM database schema');
      boundsQuery = candidate.prepare(`${queryBounds} LIMIT ${maxFeatures + 1}`);
      featureQuery = candidate.prepare('SELECT element FROM features WHERE id = ?');
      placeQuery = candidate.prepare(`
        SELECT name AS displayName, lat, lon FROM places
        WHERE name LIKE ? ESCAPE '\\' ORDER BY name LIMIT 8
      `);
      db = candidate;
      return true;
    } catch {
      candidate?.close();
      return false;
    }
  }

  function respond(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }

  function handle(req, res) {
    const url = new URL(req.url || '/', 'http://localhost');
    const district = url.pathname === '/api/osm/district';
    const places = url.pathname === '/api/osm/places';
    if (!district && !places) return false;
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      respond(res, 405, { error: 'GET required' });
      return true;
    }
    const params = district ? districtParams(url.searchParams) : null;
    const name = url.searchParams.get('q')?.trim();
    if ((district && !params) || (places && (!name || name.length > 100))) {
      respond(res, 400, { error: 'Invalid district coordinates, radius or place name' });
      return true;
    }
    if (!open()) {
      respond(res, 503, { error: 'Local OSM index unavailable. Import a snapshot or set OSM_DB.' });
      return true;
    }
    try {
      if (places) {
        respond(res, 200, placeQuery.all(`${name.replace(/[\\%_]/g, '\\$&')}%`));
      } else {
        const ids = new Set();
        const bounds = boundsFor(params);
        for (const bbox of bounds) {
          for (const { feature_id } of boundsQuery.iterate(...bbox)) ids.add(feature_id);
        }
        if (ids.size > maxFeatures) {
          respond(res, 422, { error: 'District exceeds the feature limit. Use a smaller radius.' });
        } else {
          const elements = Array.from(ids, (id) => JSON.parse(featureQuery.get(id).element));
          respond(res, 200, { elements, terrain: lookupTerrain(bounds) });
        }
      }
    } catch (err) {
      console.error('Local OSM query failed:', err.message);
      respond(res, 500, { error: 'Local OSM query failed' });
    }
    return true;
  }

  return { handle, close: () => { db?.close(); db = undefined; } };
}
