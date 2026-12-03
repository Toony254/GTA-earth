import * as THREE from 'three/webgpu';
import { RoadNetwork, RoadNode } from '../world/RoadNetwork';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { Vehicle } from '../vehicles/Vehicle';
import { Projectile } from '../player/PlayerController';
import { CityMaterials } from '../renderer/CityMaterials';

export interface Pedestrian {
  id: string;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  target: RoadNode | null;
  prevNodeId?: number;
  hp: number;
  isCop: boolean;
  panicTimer: number;
  shootTimer: number;
  speed: number;
  alive: boolean;
}

export interface TrafficAgent {
  vehicle: Vehicle;
  target: RoadNode | null;
  prevNodeId?: number;
  isPolice: boolean;
}

const SHIRT_COLORS = [0xe11d48, 0x2563eb, 0xf59e0b, 0x10b981, 0xa855f7, 0xf8fafc, 0xf97316];

export class NpcManager {
  pedestrians: Pedestrian[] = [];
  traffic: TrafficAgent[] = [];
  vehicles: Vehicle[] = [];

  wantedStars = 0;
  evadeTimer = 0;
  private heatScore = 0;
  private policeSpawnTimer = 0;
  private idCounter = 0;

  constructor(private scene: THREE.Scene, private physics: PhysicsWorld) {}

  get isEvading(): boolean {
    return this.wantedStars > 0 && this.evadeTimer > 2.5;
  }

  populate(network: RoadNetwork, playerPos: THREE.Vector3): void {
    this.clear();

    // Spawn 18 ambient traffic cars
    for (let i = 0; i < 18; i++) {
      const node = network.getRandomDrivableNode(playerPos.x, playerPos.z, 25, 380);
      if (!node) continue;
      const next = network.getNextNeighbor(node);
      const yaw = next ? Math.atan2(next.x - node.x, next.z - node.z) : Math.random() * Math.PI * 2;
      const kind = i % 6 === 0 ? 'sports' : 'sedan';
      const v = new Vehicle(`traf-${++this.idCounter}`, kind, node.x, node.y + 0.15, node.z, yaw, this.scene, this.physics);
      v.driver = 'npc';
      this.vehicles.push(v);
      this.traffic.push({ vehicle: v, target: next, prevNodeId: node.id, isPolice: false });
    }

    // Spawn 28 pedestrians
    for (let i = 0; i < 28; i++) {
      const node = network.getRandomPedestrianNode(playerPos.x, playerPos.z, 12, 300);
      if (!node) continue;
      const ped = this.createPedestrian(node.x, node.z, false, node.y);
      ped.target = network.getNextNeighbor(node, undefined, 'pedestrian');
      ped.prevNodeId = node.id;
      this.pedestrians.push(ped);
    }
  }

  spawnVehicleNear(
    kind: Vehicle['kind'],
    x: number,
    z: number,
    yaw = 0, groundY = 0
  ): Vehicle {
    const v = new Vehicle(`spawn-${++this.idCounter}`, kind, x, groundY + 0.25, z, yaw, this.scene, this.physics);
    this.vehicles.push(v);
    return v;
  }

  private createPedestrian(x: number, z: number, isCop: boolean, y = 0): Pedestrian {
    const g = new THREE.Group();
    const shirtColor = isCop ? 0x1d4ed8 : SHIRT_COLORS[Math.floor(Math.random() * SHIRT_COLORS.length)];
    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.72, 0.32),
      new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.7 })
    );
    torso.position.y = 1.08;
    torso.castShadow = true;

    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.34, 0.34),
      new THREE.MeshStandardMaterial({ color: 0xe6b89c, roughness: 0.7 })
    );
    head.position.y = 1.65;

    const legs = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.72, 0.28),
      new THREE.MeshStandardMaterial({ color: isCop ? 0x0f172a : 0x334155, roughness: 0.8 })
    );
    legs.position.y = 0.36;

    g.add(torso, head, legs);
    if (isCop) {
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.12, 0.4),
        new THREE.MeshStandardMaterial({ color: 0x0f172a })
      );
      cap.position.y = 1.86;
      g.add(cap);
    }

    g.position.set(x, y, z);
    this.scene.add(g);

    return {
      id: `ped-${++this.idCounter}`,
      mesh: g,
      pos: new THREE.Vector3(x, y, z),
      target: null,
      hp: isCop ? 80 : 45,
      isCop,
      panicTimer: 0,
      shootTimer: 0.8 + Math.random() * 0.8,
      speed: isCop ? 6.4 : 3.2,
      alive: true,
    };
  }

  addCrime(heat: number): void {
    this.heatScore = Math.min(500, this.heatScore + heat);
    this.wantedStars = Math.min(5, Math.max(this.wantedStars, Math.ceil(this.heatScore / 85)));
    this.evadeTimer = 0;
  }

  clearWanted(): void {
    this.heatScore = 0;
    this.wantedStars = 0;
    this.evadeTimer = 0;
  }

  triggerPanicNear(pos: THREE.Vector3, radius: number): void {
    for (const p of this.pedestrians) {
      if (!p.alive || p.isCop) continue;
      if (p.pos.distanceTo(pos) < radius) {
        p.panicTimer = 8;
        p.speed = 7.4;
      }
    }
  }

  carjackVehicle(v: Vehicle): void {
    const agent = this.traffic.find((t) => t.vehicle === v);
    if (agent) {
      this.traffic = this.traffic.filter((t) => t.vehicle !== v);
      const vp = v.getPosition();
      const ejected = this.createPedestrian(vp.x + 2.2, vp.z, agent.isPolice, vp.y - 0.6);
      ejected.panicTimer = 10;
      ejected.speed = 7.5;
      this.pedestrians.push(ejected);
      this.addCrime(agent.isPolice ? 90 : 45);
    }
  }

  update(
    dt: number,
    network: RoadNetwork,
    playerPos: THREE.Vector3,
    playerInInterior: boolean,
    projectiles: Projectile[],
    onPlayerHit: (dmg: number) => void,
    onPedKilled: (isCop: boolean, pos: THREE.Vector3) => void
  ): void {
    // 1. Update Traffic & Police Vehicles
    let copNearby = false;
    for (let i = this.traffic.length - 1; i >= 0; i--) {
      const t = this.traffic[i];
      if (t.vehicle.destroyed || t.vehicle.driver === 'player') {
        this.traffic.splice(i, 1);
        continue;
      }

      const vPos = t.vehicle.getPosition();
      const distToPlayer = vPos.distanceTo(playerPos);
      if (t.isPolice && distToPlayer < 62) {
        copNearby = true;
      }

      let targetX = vPos.x;
      let targetZ = vPos.z;
      let desiredThrottle = 0.65;

      if (t.isPolice && this.wantedStars > 0 && !playerInInterior) {
        targetX = playerPos.x;
        targetZ = playerPos.z;
        desiredThrottle = distToPlayer > 14 ? 0.95 : 0.25;

        // Tank / Chopper police attack!
        if (t.vehicle.kind === 'tank' && distToPlayer < 75 && t.vehicle.fireCooldown <= 0) {
          t.vehicle.fireCooldown = 3.5;
          const dir = playerPos.clone().sub(vPos).normalize();
          this.spawnEnemyShot(vPos.clone().add(new THREE.Vector3(0, 1.8, 0)), dir, 75, 22, 5, projectiles);
        } else if (t.vehicle.kind === 'helicopter' && distToPlayer < 95 && t.vehicle.fireCooldown <= 0) {
          t.vehicle.fireCooldown = 0.45;
          const dir = playerPos.clone().sub(vPos).normalize();
          this.spawnEnemyShot(vPos.clone().add(new THREE.Vector3(0, -1, 0)), dir, 85, 7, 0, projectiles);
        }
      } else if (t.target) {
        targetX = t.target.x;
        targetZ = t.target.z;
        if (Math.hypot(targetX - vPos.x, targetZ - vPos.z) < 8 && Math.abs(t.target.y - vPos.y) < 3) {
          const next = network.getNextNeighbor(t.target, t.prevNodeId);
          t.prevNodeId = t.target.id;
          t.target = next;
        }
        if (distToPlayer < 10) desiredThrottle = 0;
      }

      const dx = targetX - vPos.x;
      const dz = targetZ - vPos.z;
      const desiredYaw = Math.atan2(dx, dz);
      const yawDiff = Math.atan2(Math.sin(desiredYaw - t.vehicle.getYaw()), Math.cos(desiredYaw - t.vehicle.getYaw()));

      t.vehicle.updateControl(
        {
          throttle: desiredThrottle,
          steer: THREE.MathUtils.clamp(-yawDiff * 1.8, -1, 1),
          handbrake: false,
          ascend: t.vehicle.kind === 'helicopter' ? (vPos.y < 24 ? 0.6 : -0.1) : 0,
          aimYaw: desiredYaw,
          aimPitch: 0,
        },
        dt
      );
    }

    // Sync parked/player-less vehicles
    for (const v of this.vehicles) {
      if (v.driver === 'none') {
        v.syncMesh();
      }
    }

    // 2. Update Pedestrians & Armed Police Officers
    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const p = this.pedestrians[i];
      if (!p.alive) {
        this.scene.remove(p.mesh);
        this.pedestrians.splice(i, 1);
        continue;
      }

      const dPlayer = p.pos.distanceTo(playerPos);
      if (p.isCop && dPlayer < 58) copNearby = true;

      let moveDir = new THREE.Vector3();
      if (p.isCop && this.wantedStars > 0 && !playerInInterior) {
        moveDir.subVectors(playerPos, p.pos).setY(0);
        if (moveDir.length() > 12) {
          moveDir.normalize();
          p.pos.addScaledVector(moveDir, p.speed * dt);
        } else {
          p.shootTimer -= dt;
          if (p.shootTimer <= 0) {
            p.shootTimer = 0.75 + Math.random() * 0.5;
            const aim = playerPos.clone().sub(p.pos).normalize();
            this.spawnEnemyShot(p.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), aim, 78, 8, 0, projectiles);
          }
        }
      } else if (p.panicTimer > 0) {
        p.panicTimer -= dt;
        moveDir.subVectors(p.pos, playerPos).setY(0).normalize();
        p.pos.addScaledVector(moveDir, p.speed * dt);
        if (p.panicTimer <= 0) p.speed = 3.2;
      } else if (p.target) {
        moveDir.set(p.target.x - p.pos.x, p.target.y - p.pos.y, p.target.z - p.pos.z);
        const dist = moveDir.length();
        if (dist < Math.max(0.1, p.speed * dt)) {
          p.pos.set(p.target.x, p.target.y, p.target.z);
          const next = network.getNextNeighbor(p.target, p.prevNodeId, 'pedestrian');
          p.prevNodeId = p.target.id;
          p.target = next;
        } else {
          moveDir.normalize();
          p.pos.addScaledVector(moveDir, p.speed * dt);
        }
      }

      if (moveDir.lengthSq() > 0.001) {
        p.mesh.rotation.y = Math.atan2(moveDir.x, moveDir.z);
      }
      p.mesh.position.copy(p.pos);

      // Check vehicle ramming pedestrians!
      for (const v of this.vehicles) {
        if (v.destroyed) continue;
        if (Math.abs(v.speed) > 7 && v.getPosition().distanceTo(p.pos) < 2.6) {
          p.hp = 0;
          p.alive = false;
          onPedKilled(p.isCop, p.pos);
          if (v.driver === 'player') {
            this.addCrime(p.isCop ? 110 : 65);
          }
          break;
        }
      }
    }

    // 3. Police Dispatch & Evade Cooldown
    if (this.wantedStars > 0 && !playerInInterior) {
      this.policeSpawnTimer -= dt;
      const desiredUnits = Math.min(6, this.wantedStars + 1);
      const currentCops = this.traffic.filter((t) => t.isPolice).length;

      if (this.policeSpawnTimer <= 0 && currentCops < desiredUnits) {
        this.policeSpawnTimer = 4.2;
        const spawnNode = network.getRandomDrivableNode(playerPos.x, playerPos.z, 55, 130);
        if (spawnNode) {
          let kind: Vehicle['kind'] = 'police';
          if (this.wantedStars >= 5 && !this.traffic.some((t) => t.vehicle.kind === 'tank')) {
            kind = 'tank';
          } else if (this.wantedStars >= 4 && !this.traffic.some((t) => t.vehicle.kind === 'helicopter')) {
            kind = 'helicopter';
          }
          const y = spawnNode.y + (kind === 'helicopter' ? 24 : 0.15);
          const v = new Vehicle(`cop-${++this.idCounter}`, kind, spawnNode.x, y, spawnNode.z, 0, this.scene, this.physics);
          v.driver = 'police';
          this.vehicles.push(v);
          this.traffic.push({ vehicle: v, target: spawnNode, isPolice: true });

          // Also spawn an armed foot officer nearby
          const cop = this.createPedestrian(spawnNode.x + 2, spawnNode.z + 2, true, spawnNode.y);
          this.pedestrians.push(cop);
        }
      }

      if (!copNearby) {
        this.evadeTimer += dt;
        if (this.evadeTimer > 12) {
          this.clearWanted();
        }
      } else {
        this.evadeTimer = 0;
      }
    }
  }

  private spawnEnemyShot(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    speed: number,
    damage: number,
    explosiveRadius: number,
    projectiles: Projectile[]
  ): void {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(explosiveRadius > 0 ? 0.25 : 0.12, 6, 6),
      CityMaterials.makeGlowNodeMaterial(0xff3355, 2.5)
    );
    mesh.position.copy(origin);
    this.scene.add(mesh);
    projectiles.push({
      mesh,
      pos: origin,
      vel: dir.multiplyScalar(speed),
      life: 1.8,
      damage,
      explosiveRadius,
      fromPlayer: false,
    });
  }

  clear(): void {
    for (const p of this.pedestrians) {
      this.scene.remove(p.mesh);
    }
    for (const v of this.vehicles) {
      v.dispose();
    }
    this.pedestrians = [];
    this.traffic = [];
    this.vehicles = [];
    this.clearWanted();
  }
}
