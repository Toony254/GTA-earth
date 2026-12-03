import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { loadWorldTools } from './load-world-tools.mjs';

const [mode, output, latArg, lonArg, radiusArg, name, input] = process.argv.slice(2);
const origin = { lat: Number(latArg), lon: Number(lonArg) };
const radius = Number(radiusArg);
if (!['osm', 'procedural'].includes(mode) || !output || !name ||
    !Number.isFinite(origin.lat) || Math.abs(origin.lat) >= 90 ||
    !Number.isFinite(origin.lon) || Math.abs(origin.lon) > 180 ||
    !Number.isFinite(radius) || radius <= 0 || (mode === 'osm' && !input)) {
  throw new Error('Usage: node scripts/generate-district.mjs <osm|procedural> <output.json> <lat> <lon> <radius-m> <name> [overpass.json]');
}
const { generateProceduralCity, parseOverpassJson, RoadNetwork } = await loadWorldTools();
const elements = mode === 'osm' ? JSON.parse(await readFile(input, 'utf8')).elements : null;
if (mode === 'osm' && !Array.isArray(elements)) throw new Error('Expected Overpass JSON with an elements array');
const city = mode === 'osm'
  ? parseOverpassJson(name, origin, radius, elements)
  : generateProceduralCity(name, origin, radius);
const graph = new RoadNetwork(city.roads);
if (!graph.drivableNodes.length) throw new Error('District has no drivable road segments; refusing to publish an empty asset');
const provenance = {
  geometry: mode === 'osm' ? 'openstreetmap' : 'procedural',
  attribution: mode === 'osm' ? '© OpenStreetMap contributors' : null,
  verticalGeometry: 'flat-prototype',
  appearance: 'procedural',
};
const district = {
  version: 1,
  coordinateSystem: 'district-local-meters-x-east-z-south',
  provenance,
  spawn: graph.getNearestDrivablePoint(0, 0),
  city,
};
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(district)}
`, { flag: 'wx' });
console.log(`${output}: ${city.roads.length} road ways, ${city.buildings.length} buildings, ${graph.drivableNodes.length} vehicle nodes; ${provenance.geometry}`);
