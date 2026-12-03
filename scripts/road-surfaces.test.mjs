import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: {
    contents: `export { Raycaster, Scene, Vector3 } from 'three/webgpu';
export { CityBuilder } from './src/world/CityBuilder';
export { CityMaterials } from './src/renderer/CityMaterials';
export { PhysicsWorld } from './src/physics/PhysicsWorld';`,
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    loader: 'ts',
  },
  bundle: true, format: 'esm', platform: 'node', write: false,
});
const { Raycaster, Scene, Vector3, CityBuilder, CityMaterials, PhysicsWorld } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

const road = (id, points, nodeIds, grade) => ({ id, points, nodeIds, kind: 'residential', width: 8, oneway: false, ...grade });
const city = (roads) => ({ cityName: 'Synthetic', origin: { lat: 0, lon: 0 }, radiusMeters: 580, source: 'osm', roads, buildings: [], areas: [], pois: [] });

test('Rapier has independent bridge, street, tunnel and approach surfaces', async () => {
  const physics = new PhysicsWorld();
  await physics.init();
  try {
    const builder = new CityBuilder(new Scene(), new CityMaterials(), physics);
    const street = road('street', [[-80, 0], [80, 0]], [1, 2]);
    const bridge = road('bridge', [[0, -60], [0, 60]], [3, 4], { bridge: true });
    const tunnel = road('tunnel', [[0, -110], [0, 110]], [5, 6], { tunnel: true });
    const approach = road('approach', [[0, 110], [0, 180]], [6, 7]);
    builder.build(city([street, bridge, tunnel, approach]));
    physics.step(1 / 60);
    function hitHeight(x, z, fromY) {
      const d = physics.castStaticRay({ x, y: fromY, z }, { x: 0, y: -1, z: 0 }, 20);
      return d === undefined ? undefined : fromY - d;
    }
    const close = (value, expected) => assert.ok(Math.abs(value - expected) < 0.01, `${value} ≈ ${expected}`);
    close(hitHeight(0, 0, 9), 5.07);
    close(hitHeight(0, 0, 2), 0);
    close(hitHeight(0, 0, -2), -4.93);
    close(hitHeight(0, 110, 3), -2.43);
    close(hitHeight(6, 110, 3), 0);
    close(hitHeight(0, 170, 3), 0);
    builder.build(city([street]));
    physics.step(1 / 60);
    close(hitHeight(0, 0, 9), 0);
    assert.equal(hitHeight(0, 0, -2), undefined);
  } finally {
    physics.world.free();
  }
});

test('the terrain collider follows the elevation grid beside a cut road', async () => {
  const physics = new PhysicsWorld();
  await physics.init();
  try {
    const builder = new CityBuilder(new Scene(), new CityMaterials(), physics);
    const unit = 80 / 111320;
    const district = {
      ...city([road('street', [[-70, 0], [70, 0]], [1, 2])]),
      radiusMeters: 80,
      terrain: { cols: 3, rows: 3, west: -unit, north: unit, lonStep: unit, latStep: unit,
        heights: [12, 16, 20, 16, 20, 24, 20, 24, 28], source: 'Synthetic slope' },
      areas: [{ id: 'park-test', kind: 'park', polygon: [[-79, 4], [79, 4], [79, 79], [-79, 79]] }],
    };
    builder.build(district);
    physics.step(1 / 60);
    for (const [x, z, expected] of [[-40, 40, 20], [40, 40, 24], [40, 0, 22.07]]) {
      const hit = physics.castStaticRay({ x, y: 40, z }, { x: 0, y: -1, z: 0 }, 40);
      assert.ok(Math.abs(40 - hit - expected) < 0.015, `(${x}, ${z}): ${40 - hit} ≈ ${expected}`);
    }
    assert.ok(builder.root.children.some(mesh => mesh.geometry?.groups.some(g => g.materialIndex === 1 && g.count > 0)));
  } finally {
    physics.world.free();
  }
});

test('terrain retaining faces hide a recessed road seam without adding a collider', async () => {
  const physics = new PhysicsWorld();
  await physics.init();
  try {
    const builder = new CityBuilder(new Scene(), new CityMaterials(), physics);
    const street = road('recessed street', [[-40, 0], [40, 0]], [1, 2]);
    const unit = 80 / 111320;
    const terrain = { cols: 3, rows: 3, west: -unit, north: unit, lonStep: unit, latStep: unit,
      heights: Array(9).fill(3), source: 'Synthetic plateau' };
    const profiles = new Map([[street, [[-40, 0, 0], [40, 0, 0]]]]);
    builder.build({ ...city([street]), radiusMeters: 80, terrain }, profiles);
    physics.step(1 / 60);
    const wall = builder.root.getObjectByName('Terrain retaining faces');
    assert.ok(wall);
    for (const direction of [-1, 1]) {
      const normal = new Vector3(0, 0, direction);
      const [hit] = new Raycaster(new Vector3(1.25, 1.5, 0), normal, 0, 6).intersectObject(wall);
      assert.ok(hit && Math.abs(hit.distance - 4) < 0.01);
      assert.equal(physics.castStaticRay({ x: 1.25, y: 1.5, z: 0 }, normal, 6), undefined);
    }
  } finally {
    physics.world.free();
  }
});

test('a crossing footway cannot cover the vehicle deck, but an elevated walkway remains visible', async () => {
  const physics = new PhysicsWorld();
  await physics.init();
  try {
    const builder = new CityBuilder(new Scene(), new CityMaterials(), physics);
    const street = road('street', [[-20, 0], [20, 0]], [1, 2]);
    const path = road('path', [[0, -20], [0, 20]], [3, 4], { kind: 'footway', width: 3 });
    const buildCrossing = elevated => {
      const walkway = { ...path, bridge: elevated };
      const profiles = new Map([[street, [[-20, 0, 0], [20, 0, 0]]],
        [walkway, [[0, elevated ? 5 : 0.2, -20], [0, elevated ? 5 : 0.2, 20]]]]);
      builder.build(city([street, walkway]), profiles);
      return builder.root.getObjectByName('Paved roads and paths');
    };
    const down = z => new Raycaster(new Vector3(0, 9, z), new Vector3(0, -1, 0), 0, 10);
    const atGrade = buildCrossing(false);
    assert.ok(atGrade);
    assert.equal(down(0).intersectObject(atGrade).length, 0);
    assert.ok(down(10).intersectObject(atGrade).length > 0);
    const elevated = buildCrossing(true);
    assert.ok(elevated);
    const [hit] = down(0).intersectObject(elevated);
    assert.ok(hit && Math.abs(hit.point.y - 5.07) < 0.01);
  } finally {
    physics.world.free();
  }
});

test('both tunnel walls are front-facing from the road, with or without elevation data', async () => {
  const physics = new PhysicsWorld();
  await physics.init();
  try {
    const builder = new CityBuilder(new Scene(), new CityMaterials(), physics);
    const tunnel = road('tunnel', [[-60, 0], [60, 0]], [1, 2], { tunnel: true });
    const unit = 80 / 111320;
    const dem = { cols: 3, rows: 3, west: -unit, north: unit, lonStep: unit, latStep: unit,
      heights: Array(9).fill(0), source: 'Synthetic flat DEM' };
    for (const terrain of [undefined, dem]) {
      builder.build({ ...city([tunnel]), radiusMeters: 80, terrain });
      const structure = builder.root.getObjectByName('Bridge decks and tunnels');
      assert.ok(structure);
      for (const direction of [-1, 1]) {
        const ray = new Raycaster(new Vector3(0, -2.5, 0), new Vector3(0, 0, direction), 0, 6);
        const [hit] = ray.intersectObject(structure);
        assert.ok(hit && Math.abs(hit.distance - 4) < 0.01, `wall at z=${direction * 4}`);
      }
    }
  } finally {
    physics.world.free();
  }
});
