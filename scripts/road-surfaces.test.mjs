import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: {
    contents: `export { Scene } from 'three/webgpu';
export { CityBuilder } from './src/world/CityBuilder';
export { CityMaterials } from './src/renderer/CityMaterials';
export { PhysicsWorld } from './src/physics/PhysicsWorld';`,
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    loader: 'ts',
  },
  bundle: true, format: 'esm', platform: 'node', write: false,
});
const { Scene, CityBuilder, CityMaterials, PhysicsWorld } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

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
      areas: [{ kind: 'park', polygon: [[-79, 4], [79, 4], [79, 79], [-79, 79]] }],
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
