import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createOsmApi } from './osm-api.mjs';

const origin = { lat: 43.7410657, lon: 7.429969 };
const timeStep = 1 / 60;
const database = resolve(process.env.OSM_DB || 'osm-data/world.sqlite');
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

async function loadDistrict() {
  const api = createOsmApi(database);
  const server = createServer((req, res) => api.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/osm/district?lat=${origin.lat}&lon=${origin.lon}&radius=580`;
    const response = await fetch(url);
    assert.equal(response.status, 200, `${database} must be a readable local OSM index`);
    return await response.json();
  } finally {
    await new Promise(resolve => server.close(resolve));
    api.close();
  }
}

async function loadSceneCode() {
  const { outputFiles } = await build({
    stdin: {
      contents: `export { Scene } from 'three/webgpu';
export { CityMaterials } from './src/renderer/CityMaterials';
export { PhysicsWorld } from './src/physics/PhysicsWorld';
export { CityBuilder } from './src/world/CityBuilder';
export { buildRoadProfiles } from './src/world/RoadElevation';
export { ROAD_SURFACE_OFFSET } from './src/world/RoadSurfaces';
export { parseOverpassJson } from './src/world/OsmFetcher';
export { DistrictTerrain } from './src/world/Terrain';
export { Vehicle } from './src/vehicles/Vehicle';`,
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}

function nearestPoint(points, x, z) {
  let best;
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay, az] = points[i - 1];
    const [bx, by, bz] = points[i];
    const dx = bx - ax;
    const dz = bz - az;
    const distance = Math.hypot(dx, dz);
    if (distance === 0) continue;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (distance * distance), 0, 1);
    const error = Math.hypot(x - ax - t * dx, z - az - t * dz);
    if (!best || error < best.error) best = { distance: length + t * distance, error, y: ay + t * (by - ay) };
    length += distance;
  }
  return best;
}

function pointAt(points, distance) {
  for (let i = 1; i < points.length; i++) {
    const [ax, ay, az] = points[i - 1];
    const [bx, by, bz] = points[i];
    const length = Math.hypot(bx - ax, bz - az);
    if (length === 0) continue;
    if (distance <= length) {
      const t = distance / length;
      return [ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t];
    }
    distance -= length;
  }
  return points.at(-1);
}

function drive(vehicle, physics, points, gateDistance, finishDistance, steering) {
  for (let i = 0; i < 60; i++) physics.step(timeStep);
  const startY = vehicle.getPosition().y;
  let gateY;
  let progress = 0;
  let maxError = 0;
  for (let i = 0; i < 60 * 40; i++) {
    const { x, y, z } = vehicle.getPosition();
    const position = nearestPoint(points, x, z);
    progress = position.distance;
    maxError = Math.max(maxError, position.error);
    if (gateY === undefined && progress >= gateDistance) gateY = y;
    if (progress >= finishDistance) break;
    const yaw = vehicle.getYaw();
    const velocity = vehicle.body.linvel();
    const speed = velocity.x * Math.sin(yaw) + velocity.z * Math.cos(yaw);
    const [targetX, , targetZ] = pointAt(points, progress + 4.5);
    const yawError = Math.atan2(targetX - x, targetZ - z) - yaw;
    vehicle.updateControl({
      throttle: clamp(0.09 + 0.35 * (5 - speed), -0.8, 0.8),
      steer: steering ? clamp(-1.25 * Math.atan2(Math.sin(yawError), Math.cos(yawError)), -0.8, 0.8) : 0,
      handbrake: false,
      ascend: 0,
      aimYaw: 0,
      aimPitch: 0,
    }, timeStep);
    physics.step(timeStep);
  }
  return { startY, gateY, progress, finishDistance, maxError };
}

async function testDriving(t, useTerrain) {
  if (!existsSync(database)) return t.skip('Local OSM index is absent');
  const { elements, terrain: grid } = await loadDistrict();
  if (useTerrain && !grid) return t.skip('Local Monaco elevation cache is absent');
  if (![92627405, 25103769, 254596487].every(id => elements.some(element => element.type === 'way' && element.id === id))) {
    return t.skip('Local OSM index does not contain the Portier fixture');
  }
  const { Scene, CityMaterials, PhysicsWorld, CityBuilder, buildRoadProfiles, ROAD_SURFACE_OFFSET, parseOverpassJson, DistrictTerrain, Vehicle } = await loadSceneCode();
  const city = parseOverpassJson('Portier', origin, 580, elements);
  const terrain = useTerrain ? new DistrictTerrain(grid, origin) : undefined;
  if (terrain) {
    assert.ok(Math.max(...grid.heights) - Math.min(...grid.heights) > 200);
    city.terrain = grid;
  }
  const profiles = buildRoadProfiles(city.roads, terrain?.height);
  const bridge = city.roads.find(road => road.id === 'road-92627405');
  const lower = city.roads.find(road => road.id === 'road-25103769');
  const feeder = city.roads.find(road => road.id === 'road-254596487');
  assert.ok(bridge?.bridge && lower && !lower.bridge && feeder?.tunnel);
  const bridgeProfile = profiles.get(bridge);
  const lowerProfile = profiles.get(lower);
  assert.equal(bridge.nodeIds[0], 252418705);
  assert.equal(feeder.nodeIds.at(-1), 252418705);
  assert.deepEqual(bridgeProfile[0], profiles.get(feeder).at(-1), 'The feeder and bridge must meet at the same elevation');
  const scene = new Scene();
  const physics = new PhysicsWorld();
  await physics.init();
  const builder = new CityBuilder(scene, new CityMaterials(), physics);
  try {
    builder.build(city, profiles);
    const run = (name, profile, x, z, yaw, finish, steering = false) => {
      const spawn = nearestPoint(profile, x, z);
      const crossing = nearestPoint(profile, 0, 0);
      // The constructor adds the sedan half-height and initial suspension gap.
      const vehicle = new Vehicle(name, 'sedan', x, spawn.y + ROAD_SURFACE_OFFSET, z, yaw, scene, physics, 0xabcdef);
      try {
        const result = drive(vehicle, physics, profile, crossing.distance, spawn.distance + finish, steering);
        t.diagnostic(`${name} ${JSON.stringify(result)}`);
        assert.ok(result.progress >= result.finishDistance, `${name} stalled at ${result.progress.toFixed(2)} m`);
        assert.ok(result.maxError < 1, `${name} left route centerline by ${result.maxError.toFixed(2)} m`);
        assert.ok(Math.abs(result.gateY - crossing.y - ROAD_SURFACE_OFFSET - 0.62) < 0.2, `${name} lacked support at the crossing`);
        return result;
      } finally {
        vehicle.dispose();
      }
    };
    // Start on the level deck and drive south along the bidirectional bridge.
    const above = run('bridge', [...bridgeProfile].reverse(), 0.382, -8.60, 3.097091 - Math.PI, 11.25);
    const below = run('lower street', lowerProfile, -4.3993, 0.8572, 1.762421, 11.079);
    assert.ok(above.gateY - below.gateY > 4.5, 'The vehicle routes must retain their vertical separation');

    if (!useTerrain) {
      const [southX, , southZ] = bridgeProfile[0];
      const south = run('southern climb', bridgeProfile, southX, southZ, 3.0875, 62, true);
      assert.ok(south.gateY - south.startY > 4, 'The vehicle must climb from the shared southern endpoint');
    }
  } finally {
    builder.clear();
    physics.world.free();
  }
}

test('vehicles cross the real Portier bridge and lower street with flat terrain', t => testDriving(t, false));
test('vehicles cross the real Portier bridge and lower street with DEM', t => testDriving(t, true));
