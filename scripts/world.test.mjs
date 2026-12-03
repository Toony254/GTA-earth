import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { loadWorldTools } from './load-world-tools.mjs';

const { fetchCityData, generateProceduralCity, parseOverpassJson, RoadNetwork, buildRoadProfiles, readOfflineDistrict } = await loadWorldTools();
const road = (points, nodeIds, kind = 'residential', oneway = false) => ({ id: String(nodeIds), points, nodeIds, kind, width: 7, oneway });
const origin = { lat: 0, lon: 0 };

test('loads online first, retries OSM upstreams, and retains roads if DEM fails', async (t) => {
  const urls = [];
  const origin = { lat: 47.3769, lon: 8.5417 };
  const elements = [{ type: 'way', id: 7, nodes: [1, 2], tags: { highway: 'residential' },
    geometry: [origin, { lat: 47.377, lon: 8.5418 }] }];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url);
    if (url.startsWith('/api/')) return Response.json({ elements: [] });
    if (url.startsWith('https://overpass-api.de/')) return new Response(null, { status: 503 });
    if (url.startsWith('https://overpass.private.coffee/')) return Response.json({ elements });
    return new Response(null, { status: 404 });
  });
  const city = await fetchCityData('Zurich', origin, 580);
  assert.equal(city.source, 'osm-online');
  assert.deepEqual(city.roads[0].nodeIds, [1, 2]);
  assert.equal(city.terrain, undefined);
  assert.ok(urls[0].startsWith('https://overpass-api.de/'));
  assert.match(new URL(urls[1]).searchParams.get('data'), /around:580,47\.3769,8\.5417/);
  assert.ok(urls.slice(2).some(url => url.includes('/terrarium/')));
  assert.ok(urls.every(url => !url.startsWith('/api/')));
});

test('queries the SQLite endpoint only when explicitly requested', async (t) => {
  const urls = [];
  const origin = { lat: 47.3769, lon: 8.5417 };
  const elements = [{ type: 'way', id: 7, nodes: [1, 2], tags: { highway: 'residential' },
    geometry: [origin, { lat: 47.377, lon: 8.5418 }] }];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url);
    return Response.json({ elements });
  });
  const city = await fetchCityData('Zurich', origin, 580, { source: 'local' });
  assert.equal(city.source, 'osm');
  assert.deepEqual(urls, ['/api/osm/district?lat=47.3769&lon=8.5417&radius=580']);
});

test('imports the published Monaco pack and rejects invalid files', async () => {
  const contents = await readFile(new URL('../public/offline/monaco-portier.json', import.meta.url));
  const city = await readOfflineDistrict(new File([contents], 'monaco-portier.json'));
  assert.equal(city.source, 'cache');
  assert.ok(city.roads.some(road => road.id === 'road-92627405' && road.bridge));
  assert.equal(city.terrain.heights.length, 88 * 88);
  await assert.rejects(readOfflineDistrict(new File(['{"version":0}'], 'bad.json')), /Invalid offline district/);
});

test('joins OSM roads only at shared node IDs, not nearby crossings', () => {
  const graph = new RoadNetwork([
    road([[-10, 0], [0, 0], [10, 0]], [1, 2, 3]),
    road([[0, -10], [0, 0], [0, 10]], [4, 5, 6]),
    road([[0, 0], [2, 12]], [2, 7]),
  ]);
  const crossings = graph.nodes.filter(({ x, z }) => x === 0 && z === 0);
  assert.equal(crossings.length, 2);
  assert.deepEqual(crossings.map(n => n.neighbors.length), [3, 2]);
});

test('separates pedestrian paths and keeps vehicle one-way directions', () => {
  const graph = new RoadNetwork([
    road([[0, 0], [1, 0]], [1, 2], 'residential', true),
    road([[1, 0], [2, 0]], [2, 3], 'footway'),
  ]);
  const [a, b, c] = graph.nodes;
  assert.deepEqual(a.neighbors, [b.id]);
  assert.deepEqual(b.neighbors, []);
  assert.deepEqual(b.pedestrianNeighbors, [a.id, c.id]);
  assert.equal(graph.getRandomDrivableNode(100, 100, 0, 2), null);
});

test('snaps to the nearest street segment, not the nearest vertex', () => {
  const graph = new RoadNetwork([road([[-100, 5], [100, 5]], [1, 2])]);
  assert.deepEqual(graph.getNearestDrivablePoint(7, 0), { x: 7, y: 0, z: 5 });
});

test('preserves independent crossing decks and joins consecutive bridge ways', () => {
  const a = { ...road([[-60, 0], [0, 0]], [10, 11]), bridge: true };
  const b = { ...road([[0, 0], [60, 0]], [11, 12]), layer: 1 };
  const street = road([[0, -50], [0, 0], [0, 50]], [20, 21, 22]);
  const ramp = road([[60, 0], [100, 0]], [12, 13]);
  const graph = new RoadNetwork([a, b, street, ramp]);
  const [bridgeNode, streetNode] = graph.nodes.filter(n => n.x === 0 && n.z === 0);
  assert.equal(bridgeNode.y, 5);
  assert.equal(streetNode.y, 0);
  assert.ok(!bridgeNode.neighbors.includes(streetNode.id));
  assert.equal(graph.getNearestDrivablePoint(0, 0).y, 0);
  assert.equal(graph.getNearestDrivablePoint(0, 0, 5).y, 5);
  const profiles = buildRoadProfiles([a, b, street, ramp]);
  assert.deepEqual(profiles.get(a).at(-1), profiles.get(b)[0]);
  assert.deepEqual(profiles.get(b).at(-1), profiles.get(ramp)[0]);
  assert.ok(profiles.get(ramp)[0][1] > 0);
  assert.equal(profiles.get(ramp).at(-1)[1], 0);
  for (const p of profiles.values()) {
    for (let i = 1; i < p.length; i++) {
      const [ax, ay, az] = p[i - 1];
      const [bx, by, bz] = p[i];
      assert.ok(Math.abs(by - ay) <= 0.1 * Math.hypot(bx - ax, bz - az) + 1e-9);
    }
  }
});

test('imports reversed one-way IDs and records explicit dimensions', () => {
  const city = parseOverpassJson('fixture', origin, 580, [
    { type: 'way', id: 20, nodes: [2, 8], tags: { highway: 'primary', oneway: '-1', width: '8.5 m', layer: '1', bridge: 'yes' }, geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }] },
    { type: 'way', id: 21, tags: { building: 'yes', height: '260 m' }, geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }, { lat: 0.001, lon: 0 }, { lat: 0, lon: 0 }] },
  ]);
  const [r] = city.roads;
  assert.deepEqual(r.nodeIds, [8, 2]);
  assert.ok(r.points[0][0] > r.points[1][0]);
  assert.equal(r.width, 8.5);
  assert.equal(r.widthSource, 'osm-width');
  assert.equal(r.layer, 1);
  assert.equal(r.bridge, true);
  assert.equal(city.buildings[0].height, 260);
  assert.equal(city.buildings[0].heightSource, 'osm-height');
});

test('projects a road across the date line into the local district', () => {
  const city = parseOverpassJson('date line', { lat: 0, lon: 179.999 }, 580, [
    { type: 'way', id: 1, nodes: [2, 3], tags: { highway: 'residential' }, geometry: [{ lat: 0, lon: 179.999 }, { lat: 0, lon: -179.999 }] },
  ]);
  assert.ok(Math.abs(city.roads[0].points[0][0]) < 1);
  assert.ok(Math.abs(city.roads[0].points[1][0] - 222.64) < 1);
});

test('offline district has a connected intersection grid', () => {
  const graph = new RoadNetwork(generateProceduralCity('fixture', origin, 580).roads);
  assert.equal(graph.nodes.length, 121);
  assert.equal(graph.nodes.find(({ x, z }) => x === 0 && z === 0).neighbors.length, 4);
  const reachable = new Set([0]);
  for (const id of reachable) for (const neighbor of graph.nodes[id].neighbors) reachable.add(neighbor);
  assert.equal(reachable.size, graph.nodes.length);
});
