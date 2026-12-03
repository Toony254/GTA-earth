import RAPIER from '@dimforge/rapier3d-compat';

export class PhysicsWorld {
  world!: RAPIER.World;
  private cityColliders: RAPIER.Collider[] = [];
  private cityBodies: RAPIER.RigidBody[] = [];

  async init(): Promise<void> {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  }

  clearCityColliders(): void {
    for (const col of this.cityColliders) {
      if (this.world.colliders.contains(col.handle)) {
        this.world.removeCollider(col, false);
      }
    }
    for (const body of this.cityBodies) {
      if (this.world.bodies.contains(body.handle)) {
        this.world.removeRigidBody(body);
      }
    }
    this.cityColliders = [];
    this.cityBodies = [];
  }

  addGroundCollider(halfExtent = 1800): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cuboid(halfExtent, 0.5, halfExtent).setTranslation(0, -0.5, 0);
    desc.setFriction(0.95);
    const col = this.world.createCollider(desc);
    this.cityColliders.push(col);
    return col;
  }

  addStaticTrimesh(vertices: Float32Array, indices: Uint32Array): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices);
    desc.setFriction(0.6);
    const col = this.world.createCollider(desc);
    this.cityColliders.push(col);
    return col;
  }

  addStaticBox(x: number, y: number, z: number, hx: number, hy: number, hz: number): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z);
    const col = this.world.createCollider(desc);
    this.cityColliders.push(col);
    return col;
  }

  createDynamicBox(
    x: number,
    y: number,
    z: number,
    hx: number,
    hy: number,
    hz: number,
    mass: number,
    linearDamping = 0.25,
    angularDamping = 1.6
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const rbDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setLinearDamping(linearDamping)
      .setAngularDamping(angularDamping);
    const body = this.world.createRigidBody(rbDesc);
    const colDesc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setMass(mass)
      .setFriction(0.75)
      .setRestitution(0.08);
    const collider = this.world.createCollider(colDesc, body);
    return { body, collider };
  }

  removeRigidBody(body: RAPIER.RigidBody): void {
    if (this.world.bodies.contains(body.handle)) {
      this.world.removeRigidBody(body);
    }
  }

  step(dt: number): void {
    this.world.timestep = Math.min(dt, 1 / 30);
    this.world.step();
  }
}
