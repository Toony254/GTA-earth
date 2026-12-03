import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import type { WeaponKind } from '../types';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { Vehicle } from '../vehicles/Vehicle';
import { CityMaterials } from '../renderer/CityMaterials';
import { createHumanModel, type HumanGesture } from '../actors/HumanModel';

const PLAYER_HALF_HEIGHT = 0.9;

export interface Projectile {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  damage: number;
  explosiveRadius: number;
  fromPlayer: boolean;
}

export interface ExplosionVfx {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

const WEAPON_META: Record<WeaponKind, { label: string; cooldown: number; damage: number; speed: number; explosive: number }> = {
  fist: { label: 'Fist', cooldown: 0.35, damage: 30, speed: 0, explosive: 0 },
  pistol: { label: '9mm Pistol', cooldown: 0.24, damage: 34, speed: 120, explosive: 0 },
  smg: { label: 'Micro SMG', cooldown: 0.09, damage: 20, speed: 130, explosive: 0 },
  rpg: { label: 'RPG-7 Launcher', cooldown: 0.95, damage: 180, speed: 68, explosive: 11 },
};

export class PlayerController {
  readonly mesh = new THREE.Group();
  readonly body: RAPIER.RigidBody;

  hp = 100;
  armor = 60;
  cash = 1250;
  weapon: WeaponKind = 'pistol';
  ammo: Record<WeaponKind, number> = {
    fist: Infinity,
    pistol: 120,
    smg: 240,
    rpg: 16,
  };

  currentVehicle: Vehicle | null = null;
  cameraYaw = 0;
  cameraPitch = 0.25;
  wasted = false;

  private readonly human = createHumanModel(15, 'player');
  private fireCooldown = 0;
  private gesture?: HumanGesture;

  constructor(private scene: THREE.Scene, private physics: PhysicsWorld) {
    const { body } = physics.createDynamicBox(0, 2, 0, 0.38, PLAYER_HALF_HEIGHT, 0.38, 75, 0.8, 10);
    body.setEnabledRotations(false, false, false, true);
    this.body = body;
    this.human.root.position.y = -PLAYER_HALF_HEIGHT;
    this.mesh.add(this.human.root);
    this.scene.add(this.mesh);
  }

  greetAt(pos: THREE.Vector3): void {
    const player = this.getPosition();
    this.mesh.rotation.y = Math.atan2(pos.x - player.x, pos.z - player.z);
    this.gesture = 'wave';
  }

  get weaponLabel(): string {
    return WEAPON_META[this.weapon].label;
  }

  getPosition(): THREE.Vector3 {
    if (this.currentVehicle) {
      return this.currentVehicle.getPosition();
    }
    const t = this.body.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  teleport(x: number, y: number, z: number): void {
    if (this.currentVehicle) {
      this.exitVehicle();
    }
    this.body.setTranslation({ x, y, z }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.mesh.position.set(x, y, z);
  }

  enterVehicle(v: Vehicle): void {
    this.currentVehicle = v;
    v.driver = 'player';
    this.mesh.visible = false;
    this.body.setEnabled(false);
  }

  exitVehicle(): void {
    if (!this.currentVehicle) return;
    const v = this.currentVehicle;
    const pos = v.getPosition();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(v.getQuaternion());
    const side = pos.clone().addScaledVector(right, -2.5);
    const floorDistance = this.physics.castStaticRay({ x: side.x, y: pos.y + 0.8, z: side.z }, { x: 0, y: -1, z: 0 }, 2.5);
    const exitPos = floorDistance === undefined ? pos : side;
    const exitY = floorDistance === undefined ? pos.y + 0.45 : pos.y + 1.75 - floorDistance;
    v.driver = 'none';
    this.currentVehicle = null;
    this.body.setEnabled(true);
    this.body.setTranslation({ x: exitPos.x, y: exitY, z: exitPos.z }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.mesh.visible = true;
  }

  updateOnFoot(
    keys: Set<string>,
    dt: number
  ): void {
    if (this.wasted || this.currentVehicle) return;
    if (this.fireCooldown > 0) this.fireCooldown -= dt;

    let moveX = 0;
    let moveZ = 0;
    if (keys.has('KeyW')) moveZ -= 1;
    if (keys.has('KeyS')) moveZ += 1;
    if (keys.has('KeyA')) moveX -= 1;
    if (keys.has('KeyD')) moveX += 1;

    const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const speed = sprint ? 6.4 : 3.0;

    const vel = this.body.linvel();
    if (moveX !== 0 || moveZ !== 0) {
      const camFwd = new THREE.Vector3(-Math.sin(this.cameraYaw), 0, -Math.cos(this.cameraYaw));
      const camRight = new THREE.Vector3(Math.cos(this.cameraYaw), 0, -Math.sin(this.cameraYaw));
      const dir = new THREE.Vector3()
        .addScaledVector(camFwd, -moveZ)
        .addScaledVector(camRight, moveX)
        .normalize();

      this.body.setLinvel({ x: dir.x * speed, y: vel.y, z: dir.z * speed }, true);
      this.mesh.rotation.y = Math.atan2(dir.x, dir.z);

    } else {
      this.body.setLinvel({ x: vel.x * 0.75, y: vel.y, z: vel.z * 0.75 }, true);

    }

    const t = this.body.translation();
    if (keys.has('Space') && Math.abs(vel.y) < 0.25 &&
        this.physics.castStaticRay(t, { x: 0, y: -1, z: 0 }, 1.15) !== undefined) {
      this.body.setLinvel({ x: vel.x, y: 8.5, z: vel.z }, true);
    }

    this.mesh.position.set(t.x, t.y, t.z);
    this.human.update(dt, Math.hypot(vel.x, vel.z), 0, this.gesture);
    this.gesture = undefined;
  }

  tryFireOnFoot(projectiles: Projectile[], onShot: (kind: WeaponKind) => void): boolean {
    if (this.wasted || this.currentVehicle || this.fireCooldown > 0) return false;
    const meta = WEAPON_META[this.weapon];
    if (this.weapon !== 'fist' && this.ammo[this.weapon] <= 0) return false;

    this.fireCooldown = meta.cooldown;
    if (this.weapon !== 'fist') {
      this.ammo[this.weapon]--;
    }

    const aimDir = new THREE.Vector3(
      -Math.sin(this.cameraYaw) * Math.cos(this.cameraPitch),
      -Math.sin(this.cameraPitch) * 0.65 + 0.03,
      -Math.cos(this.cameraYaw) * Math.cos(this.cameraPitch)
    ).normalize();

    this.mesh.rotation.y = Math.atan2(aimDir.x, aimDir.z);
    onShot(this.weapon);

    if (this.weapon === 'fist') {
      this.gesture = 'punch';
      return true;
    }

    const origin = this.getPosition().add(new THREE.Vector3(0, 0.55, 0)).addScaledVector(aimDir, 0.8);
    const bulletGeo =
      this.weapon === 'rpg'
        ? new THREE.CylinderGeometry(0.12, 0.12, 0.75, 8)
        : new THREE.SphereGeometry(0.11, 6, 6);
    const bulletMat = CityMaterials.makeGlowNodeMaterial(this.weapon === 'rpg' ? 0xff6b2c : 0xffe066, 2.5);
    const bulletMesh = new THREE.Mesh(bulletGeo, bulletMat);
    bulletMesh.position.copy(origin);
    this.scene.add(bulletMesh);

    projectiles.push({
      mesh: bulletMesh,
      pos: origin,
      vel: aimDir.multiplyScalar(meta.speed),
      life: this.weapon === 'rpg' ? 3.2 : 1.3,
      damage: meta.damage,
      explosiveRadius: meta.explosive,
      fromPlayer: true,
    });
    return true;
  }

  updateCamera(camera: THREE.PerspectiveCamera, dt: number): void {
    const target = this.getPosition();
    let dist = 6.2;
    let heightOffset = 2.0;

    if (this.currentVehicle) {
      const k = this.currentVehicle.kind;
      dist = k === 'plane' ? 14.5 : k === 'helicopter' ? 13 : k === 'tank' ? 11.5 : 8.5;
      heightOffset = k === 'plane' ? 3.5 : k === 'tank' ? 3.2 : 2.3;
    }

    const focus = target.clone().add(new THREE.Vector3(0, this.currentVehicle ? 0.9 : 0.55, 0));
    const desiredPos = new THREE.Vector3(
      target.x + Math.sin(this.cameraYaw) * Math.cos(this.cameraPitch) * dist,
      target.y + heightOffset + Math.sin(this.cameraPitch) * dist,
      target.z + Math.cos(this.cameraYaw) * Math.cos(this.cameraPitch) * dist
    );
    const direction = desiredPos.clone().sub(focus);
    const distance = direction.length();
    direction.normalize();
    const hit = this.physics.castStaticRay(focus, direction, distance);
    if (hit === undefined) camera.position.lerp(desiredPos, Math.min(1, dt * 11));
    else camera.position.copy(focus).addScaledVector(direction, Math.max(0.12, hit - 0.2));
    camera.lookAt(focus);
  }

  takeDamage(amount: number): boolean {
    if (this.wasted) return false;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, amount * 0.65);
      this.armor -= absorbed;
      amount -= absorbed;
    }
    this.hp = Math.max(0, this.hp - amount);
    if (this.hp <= 0) {
      this.wasted = true;
      return true;
    }
    return false;
  }

  respawn(x: number, y: number, z: number): void {
    this.wasted = false;
    this.hp = 100;
    this.armor = 50;
    this.cash = Math.max(0, this.cash - 150);
    this.teleport(x, y, z);
  }
}
