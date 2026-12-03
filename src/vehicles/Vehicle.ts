import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import type { VehicleKind } from '../types';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { CityMaterials } from '../renderer/CityMaterials';

export interface VehicleInput {
  throttle: number; // -1..1
  steer: number; // -1..1
  handbrake: boolean;
  ascend: number; // -1..1 (for plane/heli)
  aimYaw: number;
  aimPitch: number;
}

const VEHICLE_SPECS: Record<
  VehicleKind,
  {
    label: string;
    hx: number;
    hy: number;
    hz: number;
    mass: number;
    maxSpeed: number;
    accel: number;
    turnRate: number;
  }
> = {
  sports: { label: 'Viper GT Sports', hx: 1.05, hy: 0.55, hz: 2.25, mass: 1200, maxSpeed: 46, accel: 34, turnRate: 2.6 },
  sedan: { label: 'Metro Sedan', hx: 1.0, hy: 0.62, hz: 2.2, mass: 1400, maxSpeed: 32, accel: 22, turnRate: 2.2 },
  police: { label: 'LSPD Interceptor', hx: 1.02, hy: 0.64, hz: 2.3, mass: 1450, maxSpeed: 40, accel: 30, turnRate: 2.5 },
  tank: { label: 'Rhino Battle Tank', hx: 1.75, hy: 0.95, hz: 2.9, mass: 9500, maxSpeed: 19, accel: 15, turnRate: 1.45 },
  plane: { label: 'Hydra Strike Jet', hx: 2.6, hy: 0.75, hz: 3.1, mass: 2600, maxSpeed: 76, accel: 38, turnRate: 1.85 },
  helicopter: { label: 'Buzzard Chopper', hx: 1.4, hy: 1.05, hz: 2.8, mass: 2200, maxSpeed: 44, accel: 26, turnRate: 2.1 },
};

const SEDAN_PALETTE = [0xd9383a, 0x2563eb, 0xf59e0b, 0x10b981, 0x8b5cf6, 0xe5e7eb, 0xec4899];

export class Vehicle {
  readonly id: string;
  readonly kind: VehicleKind;
  readonly label: string;
  readonly mesh = new THREE.Group();
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;

  hp = 100;
  destroyed = false;
  driver: 'none' | 'player' | 'npc' | 'police' = 'none';
  speed = 0; // m/s signed forward
  fireCooldown = 0;

  private turretMesh: THREE.Group | null = null;
  private barrelMesh: THREE.Group | null = null;
  private rotorMain: THREE.Object3D | null = null;
  private rotorTail: THREE.Object3D | null = null;
  private sirenRed: THREE.Mesh | null = null;
  private sirenBlue: THREE.Mesh | null = null;
  private wheels: THREE.Mesh[] = [];
  private sirenClock = 0;
  private turretYaw = 0;

  constructor(
    id: string,
    kind: VehicleKind,
    x: number,
    y: number,
    z: number,
    yaw: number,
    private scene: THREE.Scene,
    private physics: PhysicsWorld,
    colorHex?: number
  ) {
    this.id = id;
    this.kind = kind;
    const spec = VEHICLE_SPECS[kind];
    this.label = spec.label;
    this.hp = kind === 'tank' ? 350 : kind === 'police' ? 140 : 100;

    const { body, collider } = physics.createDynamicBox(
      x,
      y + spec.hy + 0.15,
      z,
      spec.hx,
      spec.hy,
      spec.hz,
      spec.mass,
      kind === 'plane' || kind === 'helicopter' ? 0.55 : 0.3,
      2.4
    );
    this.body = body;
    this.collider = collider;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);

    if (kind === 'plane' || kind === 'helicopter') {
      this.body.setGravityScale(0.65, true);
    }

    this.buildVisuals(colorHex);
    this.scene.add(this.mesh);
    this.syncMesh();
  }

  private buildVisuals(customColor?: number): void {
    const paintColor =
      customColor ??
      (this.kind === 'sports'
        ? 0xff2e88
        : this.kind === 'police'
          ? 0x111827
          : this.kind === 'tank'
            ? 0x4b5320
            : this.kind === 'plane'
              ? 0x475569
              : this.kind === 'helicopter'
                ? 0x1e293b
                : SEDAN_PALETTE[Math.floor(Math.random() * SEDAN_PALETTE.length)]);

    const paintMat = new THREE.MeshStandardMaterial({ color: paintColor, roughness: 0.3, metalness: 0.55 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.12, metalness: 0.9 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.8 });
    const headMat = CityMaterials.makeGlowNodeMaterial(0xfff4cc, 2.2);
    const tailMat = CityMaterials.makeGlowNodeMaterial(0xff2244, 2.0);

    if (this.kind === 'sports' || this.kind === 'sedan' || this.kind === 'police') {
      const h = this.kind === 'sports' ? 0.62 : 0.72;
      const bodyGeo = new THREE.BoxGeometry(2.0, h, 4.4);
      const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
      bodyMesh.position.y = -0.1;
      bodyMesh.castShadow = true;
      this.mesh.add(bodyMesh);

      if (this.kind === 'police') {
        const doorGeo = new THREE.BoxGeometry(2.04, h * 0.92, 1.9);
        const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
        const doors = new THREE.Mesh(doorGeo, whiteMat);
        doors.position.y = -0.08;
        this.mesh.add(doors);
      }

      const cabinGeo = new THREE.BoxGeometry(1.7, this.kind === 'sports' ? 0.48 : 0.56, 2.1);
      const cabin = new THREE.Mesh(cabinGeo, glassMat);
      cabin.position.set(0, h * 0.55, -0.15);
      cabin.castShadow = true;
      this.mesh.add(cabin);

      if (this.kind === 'sports') {
        const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.1, 0.4), darkMat);
        spoiler.position.set(0, 0.52, -1.95);
        this.mesh.add(spoiler);
      }

      if (this.kind === 'police') {
        const redMat = CityMaterials.makeGlowNodeMaterial(0xff2030, 2.5);
        const blueMat = CityMaterials.makeGlowNodeMaterial(0x2080ff, 2.5);
        this.sirenRed = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.3), redMat);
        this.sirenRed.position.set(-0.36, 0.82, -0.1);
        this.sirenBlue = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.3), blueMat);
        this.sirenBlue.position.set(0.36, 0.82, -0.1);
        this.mesh.add(this.sirenRed, this.sirenBlue);
      }

      // Headlights & Taillights
      for (const sx of [-0.68, 0.68]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.18, 0.1), headMat);
        hl.position.set(sx, -0.05, 2.2);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.1), tailMat);
        tl.position.set(sx, -0.02, -2.2);
        this.mesh.add(hl, tl);
      }

      // 4 Wheels
      const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 12);
      wheelGeo.rotateZ(Math.PI / 2);
      const offsets: Array<[number, number, number]> = [
        [-1.02, -0.35, 1.38],
        [1.02, -0.35, 1.38],
        [-1.02, -0.35, -1.38],
        [1.02, -0.35, -1.38],
      ];
      for (const [wx, wy, wz] of offsets) {
        const w = new THREE.Mesh(wheelGeo, darkMat);
        w.position.set(wx, wy, wz);
        this.wheels.push(w);
        this.mesh.add(w);
      }
    } else if (this.kind === 'tank') {
      const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.05, 5.6), paintMat);
      hull.position.y = -0.2;
      hull.castShadow = true;
      this.mesh.add(hull);

      for (const sx of [-1.5, 1.5]) {
        const tread = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.85, 5.8), darkMat);
        tread.position.set(sx, -0.45, 0);
        this.mesh.add(tread);
      }

      this.turretMesh = new THREE.Group();
      this.turretMesh.position.set(0, 0.6, -0.1);
      const turretBody = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.72, 2.5), paintMat);
      turretBody.castShadow = true;
      this.turretMesh.add(turretBody);

      this.barrelMesh = new THREE.Group();
      this.barrelMesh.position.set(0, 0.05, 1.25);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 3.6, 10), darkMat);
      tube.rotation.x = Math.PI / 2;
      tube.position.z = 1.75;
      this.barrelMesh.add(tube);
      this.turretMesh.add(this.barrelMesh);
      this.mesh.add(this.turretMesh);
    } else if (this.kind === 'plane') {
      const fuse = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.95, 6.2), paintMat);
      fuse.castShadow = true;
      this.mesh.add(fuse);

      const wings = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.16, 2.1), paintMat);
      wings.position.set(0, -0.08, -0.2);
      wings.castShadow = true;
      this.mesh.add(wings);

      const tail = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 1.0), paintMat);
      tail.position.set(0, 0.1, -2.7);
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.25, 1.1), paintMat);
      fin.position.set(0, 0.7, -2.6);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.55, 2.0), glassMat);
      canopy.position.set(0, 0.62, 1.0);
      const burner = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.42, 0.4, 10), CityMaterials.makeGlowNodeMaterial(0x00e5ff, 2.5));
      burner.rotation.x = Math.PI / 2;
      burner.position.set(0, 0, -3.15);
      this.mesh.add(tail, fin, canopy, burner);
    } else if (this.kind === 'helicopter') {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.35, 3.2), paintMat);
      pod.castShadow = true;
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.95, 1.4), glassMat);
      canopy.position.set(0, 0.1, 1.25);
      const boom = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 3.3), paintMat);
      boom.position.set(0, 0.25, -2.7);
      this.mesh.add(pod, canopy, boom);

      for (const sx of [-0.85, 0.85]) {
        const skid = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 3.4), darkMat);
        skid.position.set(sx, -0.98, 0.2);
        this.mesh.add(skid);
      }

      this.rotorMain = new THREE.Group();
      this.rotorMain.position.set(0, 0.95, 0);
      const blade1 = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.06, 0.26), darkMat);
      const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 7.2), darkMat);
      this.rotorMain.add(blade1, blade2);
      this.mesh.add(this.rotorMain);

      this.rotorTail = new THREE.Group();
      this.rotorTail.position.set(0.32, 0.4, -4.25);
      const tBlade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.4, 0.16), darkMat);
      this.rotorTail.add(tBlade);
      this.mesh.add(this.rotorTail);
    }
  }

  getPosition(): THREE.Vector3 {
    const t = this.body.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  getQuaternion(): THREE.Quaternion {
    const r = this.body.rotation();
    return new THREE.Quaternion(r.x, r.y, r.z, r.w);
  }

  getYaw(): number {
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.getQuaternion());
    return Math.atan2(forward.x, forward.z);
  }

  getTurretWorldDirection(): THREE.Vector3 {
    if (this.barrelMesh) {
      const dir = new THREE.Vector3(0, 0, 1);
      const q = new THREE.Quaternion();
      this.barrelMesh.getWorldQuaternion(q);
      return dir.applyQuaternion(q).normalize();
    }
    return new THREE.Vector3(0, 0, 1).applyQuaternion(this.getQuaternion()).normalize();
  }

  getMuzzlePosition(): THREE.Vector3 {
    if (this.barrelMesh) {
      const pos = new THREE.Vector3(0, 0, 3.7);
      this.barrelMesh.localToWorld(pos);
      return pos;
    }
    const p = this.getPosition();
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.getQuaternion());
    return p.addScaledVector(fwd, 3.8);
  }

  updateControl(input: VehicleInput, dt: number): void {
    if (this.destroyed) {
      this.syncMesh();
      return;
    }
    if (this.fireCooldown > 0) this.fireCooldown -= dt;

    const spec = VEHICLE_SPECS[this.kind];
    const quat = this.getQuaternion();
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat).normalize();
    const vel = this.body.linvel();
    const vVec = new THREE.Vector3(vel.x, vel.y, vel.z);

    this.speed = vVec.dot(fwd);

    if (this.kind === 'plane') {
      const pos = this.body.translation();
      const throttleSpeed = Math.max(0, this.speed + input.throttle * spec.accel * dt);
      const targetSpeed = THREE.MathUtils.clamp(throttleSpeed, 0, spec.maxSpeed);

      // Pitch & Yaw/Roll controls
      const pitchVel = input.ascend * 1.45;
      const yawVel = -input.steer * spec.turnRate * 0.85;
      this.body.setAngvel({ x: 0, y: yawVel, z: 0 }, true);

      // Smooth bank & pitch orientation
      const euler = new THREE.Euler().setFromQuaternion(quat, 'YXZ');
      euler.y += yawVel * dt;
      euler.x = THREE.MathUtils.clamp(euler.x - pitchVel * dt, -0.75, 0.75);
      if (Math.abs(input.ascend) < 0.05) {
        euler.x = THREE.MathUtils.lerp(euler.x, 0, dt * 1.6);
      }
      euler.z = THREE.MathUtils.lerp(euler.z, -input.steer * 0.55, dt * 4);
      const nextQ = new THREE.Quaternion().setFromEuler(euler);
      this.body.setRotation({ x: nextQ.x, y: nextQ.y, z: nextQ.z, w: nextQ.w }, true);

      const newFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(nextQ);
      const lift = targetSpeed > 14 ? 9.5 + input.ascend * 12 : -4;
      const nextVel = newFwd.multiplyScalar(targetSpeed);
      if (pos.y < 1.2 && lift < 0) nextVel.y = Math.max(0, nextVel.y);
      else nextVel.y += lift * 0.15;

      this.body.setLinvel({ x: nextVel.x, y: nextVel.y, z: nextVel.z }, true);
    } else if (this.kind === 'helicopter') {
      const euler = new THREE.Euler().setFromQuaternion(quat, 'YXZ');
      euler.y += -input.steer * spec.turnRate * dt;
      euler.x = THREE.MathUtils.lerp(euler.x, input.throttle * 0.28, dt * 4);
      euler.z = THREE.MathUtils.lerp(euler.z, -input.steer * 0.25, dt * 4);
      const nextQ = new THREE.Quaternion().setFromEuler(euler);
      this.body.setRotation({ x: nextQ.x, y: nextQ.y, z: nextQ.z, w: nextQ.w }, true);
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);

      const flatFwd = new THREE.Vector3(Math.sin(euler.y), 0, Math.cos(euler.y));
      const horizSpeed = THREE.MathUtils.lerp(this.speed, input.throttle * spec.maxSpeed, dt * 2.5);
      const vy = THREE.MathUtils.lerp(vVec.y, input.ascend * 18, dt * 4);
      this.body.setLinvel({ x: flatFwd.x * horizSpeed, y: vy, z: flatFwd.z * horizSpeed }, true);
    } else {
      // Ground Car / Police / Tank
      const lateralSpeed = vVec.dot(right);
      const forwardSpeed = vVec.dot(fwd);

      let nextForward = forwardSpeed + input.throttle * spec.accel * dt;
      if (Math.abs(input.throttle) < 0.05) {
        nextForward *= Math.pow(0.45, dt);
      }
      if (input.handbrake) {
        nextForward *= Math.pow(0.18, dt);
      }
      nextForward = THREE.MathUtils.clamp(nextForward, -spec.maxSpeed * 0.45, spec.maxSpeed);

      // Drift physics: handbrake reduces lateral grip!
      const grip = input.handbrake ? 2.4 : 11.5;
      const nextLateral = THREE.MathUtils.lerp(lateralSpeed, 0, Math.min(1, grip * dt));

      const nextVel = new THREE.Vector3()
        .addScaledVector(fwd, nextForward)
        .addScaledVector(right, nextLateral);
      this.body.setLinvel({ x: nextVel.x, y: vVec.y, z: nextVel.z }, true);

      // Steering
      const speedFactor = this.kind === 'tank' ? 1 : Math.min(1, Math.abs(nextForward) / 5.5);
      const dirSign = nextForward >= -0.3 ? 1 : -1;
      const yawRate = -input.steer * spec.turnRate * speedFactor * dirSign * (input.handbrake ? 1.35 : 1);

      // Keep car upright
      const euler = new THREE.Euler().setFromQuaternion(quat, 'YXZ');
      euler.x = THREE.MathUtils.lerp(euler.x, 0, dt * 8);
      euler.z = THREE.MathUtils.lerp(euler.z, 0, dt * 8);
      const uprightQ = new THREE.Quaternion().setFromEuler(euler);
      this.body.setRotation({ x: uprightQ.x, y: uprightQ.y, z: uprightQ.z, w: uprightQ.w }, true);
      this.body.setAngvel({ x: 0, y: yawRate, z: 0 }, true);
    }

    // Visual animations
    for (const w of this.wheels) {
      w.rotation.x += this.speed * dt * 2.2;
    }
    if (this.rotorMain) this.rotorMain.rotation.y += dt * 28;
    if (this.rotorTail) this.rotorTail.rotation.x += dt * 36;

    if (this.turretMesh) {
      const targetLocalYaw = input.aimYaw - this.getYaw();
      this.turretYaw = THREE.MathUtils.lerp(this.turretYaw, targetLocalYaw, dt * 5);
      this.turretMesh.rotation.y = this.turretYaw;
      if (this.barrelMesh) {
        this.barrelMesh.rotation.x = THREE.MathUtils.clamp(-input.aimPitch, -0.35, 0.15);
      }
    }

    if (this.sirenRed && this.sirenBlue) {
      this.sirenClock += dt * 10;
      const active = this.driver === 'police' || this.driver === 'player';
      const flash = Math.sin(this.sirenClock) > 0;
      this.sirenRed.visible = !active || flash;
      this.sirenBlue.visible = !active || !flash;
    }

    this.syncMesh();
  }

  syncMesh(): void {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.mesh.position.set(t.x, t.y, t.z);
    this.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }

  damage(amount: number): boolean {
    if (this.destroyed) return false;
    this.hp -= amount;
    if (this.hp <= 0) {
      this.hp = 0;
      this.destroyed = true;
      this.mesh.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
          o.material = o.material.clone();
          o.material.color.setHex(0x1f1f1f);
        }
      });
      return true;
    }
    return false;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.physics.removeRigidBody(this.body);
  }
}
