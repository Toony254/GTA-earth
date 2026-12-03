import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: {
    contents: `export { Box3, Scene, Vector3 } from 'three/webgpu';
export { PhysicsWorld } from './src/physics/PhysicsWorld';
export { Vehicle } from './src/vehicles/Vehicle';`,
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    loader: 'ts',
  },
  bundle: true, format: 'esm', platform: 'node', write: false,
});
const { Box3, Scene, Vector3, PhysicsWorld, Vehicle } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const controls = { throttle: 0, steer: 0, handbrake: false, ascend: 0, aimYaw: 0, aimPitch: 0 };

async function withVehicles(run) {
  const scene = new Scene();
  const physics = new PhysicsWorld();
  await physics.init();
  const vehicles = new Set();
  const spawn = (kind, color) => {
    const vehicle = new Vehicle(`test-${vehicles.size}`, kind, 0, 0, 0, 0, scene, physics, color);
    vehicles.add(vehicle);
    return vehicle;
  };
  const remove = vehicle => {
    vehicles.delete(vehicle);
    vehicle.dispose();
  };
  try {
    run(spawn, remove);
  } finally {
    vehicles.forEach(remove);
    physics.world.free();
  }
}

test('the road silhouettes follow their chassis dimensions, with +Z front axles', async () => {
  await withVehicles(spawn => {
    const height = {};
    for (const [kind, hx, hy, hz] of [['sports', 1.05, 0.55, 2.25], ['sedan', 1, 0.62, 2.2], ['police', 1.02, 0.64, 2.3]]) {
      const vehicle = spawn(kind);
      const bounds = new Box3().setFromObject(vehicle.mesh, true);
      bounds.translate(vehicle.mesh.position.clone().negate());
      assert.ok(Math.abs(bounds.min.y + hy) < 0.02, `${kind} tires line up with the collider floor`);
      assert.ok(Math.abs(bounds.max.x - hx) < 0.10);
      assert.ok(Math.abs(bounds.max.z - hz) < 0.15);
      assert.ok(Math.abs(bounds.min.z + hz) < 0.10);
      assert.ok(vehicle.mesh.getObjectByName('front-left-steering').position.z > 0);
      assert.ok(vehicle.mesh.getObjectByName('rear-left-steering').position.z < 0);
      height[kind] = bounds.max.y + hy;
    }
    assert.ok(height.sports < height.sedan && height.sedan < height.police);
  });
});

test('wheel travel and steering are independent, with stable distance transitions', async () => {
  await withVehicles(spawn => {
    const car = spawn('sedan');
    const front = car.mesh.getObjectByName('front-left-steering');
    const rear = car.mesh.getObjectByName('rear-right-steering');
    const detail = car.mesh.getObjectByName('body-details');
    car.body.setLinvel({ x: 0, y: 0, z: 8 }, true);
    car.updateControl({ ...controls, steer: 1 }, 1 / 60);
    assert.ok(front.rotation.y < 0);
    assert.equal(rear.rotation.y, 0);
    const forwardRoll = front.children[0].rotation.x;
    assert.ok(forwardRoll > 0);
    assert.equal(rear.children[0].rotation.x, forwardRoll);
    car.body.setLinvel({ x: 0, y: 0, z: -9 }, true);
    car.updateControl(controls, 1 / 60);
    assert.ok(front.children[0].rotation.x < 0);
    car.setVisualDistance(100);
    assert.equal(detail.visible, false);
    car.setVisualDistance(82);
    assert.equal(detail.visible, false);
    car.setVisualDistance(74);
    assert.equal(detail.visible, true);
  });
});

test('road geometry and paint are released with the last user and wreck damage stays local', async () => {
  await withVehicles((spawn, remove) => {
    const a = spawn('sedan', 0x982341);
    const b = spawn('sedan', 0x982341);
    const first = a.mesh.getObjectByName('body-paint');
    const second = b.mesh.getObjectByName('body-paint');
    const { geometry, material } = first;
    assert.equal(second.geometry, geometry);
    assert.equal(second.material, material);
    let disposed = 0;
    geometry.addEventListener('dispose', () => disposed++);
    material.addEventListener('dispose', () => disposed++);
    assert.equal(a.damage(100), true);
    assert.notEqual(first.material, material);
    assert.equal(second.material, material);
    remove(a);
    assert.equal(disposed, 0);
    remove(b);
    assert.equal(disposed, 2);
  });
});

test('police flashing and special vehicles retain their existing animation and aiming pivots', async () => {
  await withVehicles(spawn => {
    const police = spawn('police');
    const red = police.mesh.getObjectByName('red-siren');
    const blue = police.mesh.getObjectByName('blue-siren');
    police.driver = 'police';
    police.updateControl(controls, 1 / 60);
    assert.equal(red.visible, true);
    assert.equal(blue.visible, false);

    const tank = spawn('tank');
    assert.ok(tank.getTurretWorldDirection().distanceTo(new Vector3(0, 0, 1)) < 1e-7);
    const muzzle = tank.getMuzzlePosition().sub(tank.getPosition());
    assert.ok(muzzle.distanceTo(new Vector3(0, 0.65, 4.85)) < 1e-7);
    tank.updateControl({ ...controls, aimYaw: Math.PI / 2, aimPitch: 0.2 }, 1 / 60);
    assert.ok(tank.getTurretWorldDirection().x > 0);
    assert.ok(tank.getTurretWorldDirection().y > 0);

    const plane = spawn('plane');
    const bounds = new Box3().setFromObject(plane.mesh, true);
    assert.ok(Math.abs(bounds.max.x - 2.6) < 0.08);
    const heli = spawn('helicopter');
    const main = heli.mesh.getObjectByName('main-rotor').parent;
    const tail = heli.mesh.getObjectByName('tail-rotor').parent;
    heli.updateControl(controls, 1 / 60);
    assert.ok(main.rotation.y > 0 && tail.rotation.x > 0);
  });
});
