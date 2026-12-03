import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import type { PoiData } from '../types';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { CityMaterials } from '../renderer/CityMaterials';

const INTERIOR_Y = -120;

export class InteriorManager {
  readonly group = new THREE.Group();
  activePoi: PoiData | null = null;
  returnPos = new THREE.Vector3();
  robbedDone = false;
  vaultPos = new THREE.Vector3();
  exitPos = new THREE.Vector3();

  private colliders: RAPIER.Collider[] = [];
  private vaultMesh: THREE.Mesh | null = null;
  private light: THREE.PointLight | null = null;

  constructor(private scene: THREE.Scene, private physics: PhysicsWorld) {
    this.scene.add(this.group);
  }

  get isInside(): boolean {
    return this.activePoi !== null;
  }

  enter(poi: PoiData, streetReturnPos: THREE.Vector3): THREE.Vector3 {
    this.clearRoom();
    this.activePoi = poi;
    this.returnPos.copy(streetReturnPos);
    this.robbedDone = false;

    const w = THREE.MathUtils.clamp(poi.width, 16, 34);
    const d = THREE.MathUtils.clamp(poi.depth, 16, 34);
    const h = 5.5;

    const floorMat = new THREE.MeshStandardMaterial({
      color: poi.kind === 'bank' ? 0x262d3d : poi.kind === 'police' ? 0x1e293b : 0x2b2838,
      roughness: 0.45,
      metalness: 0.2,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: poi.kind === 'bank' ? 0x3b4459 : poi.kind === 'shop' ? 0x2d3a4a : 0x253042,
      roughness: 0.75,
    });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5, d), floorMat);
    floor.position.set(0, INTERIOR_Y - 0.25, 0);
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(w, 0.4, d), wallMat);
    ceiling.position.set(0, INTERIOR_Y + h + 0.2, 0);
    this.group.add(floor, ceiling);

    // Physics floor + 4 walls
    this.addRoomBox(0, INTERIOR_Y - 0.25, 0, w / 2, 0.25, d / 2);
    this.addWall(0, INTERIOR_Y + h / 2, -d / 2, w, h, 0.4, wallMat);
    this.addWall(0, INTERIOR_Y + h / 2, d / 2, w, h, 0.4, wallMat);
    this.addWall(-w / 2, INTERIOR_Y + h / 2, 0, 0.4, h, d, wallMat);
    this.addWall(w / 2, INTERIOR_Y + h / 2, 0, 0.4, h, d, wallMat);

    this.light = new THREE.PointLight(0xfff0d4, 45, 42);
    this.light.position.set(0, INTERIOR_Y + h - 0.8, 0);
    this.group.add(this.light);

    // Interior Props based on real OSM POI type
    if (poi.kind === 'bank') {
      const counter = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, 1.15, 1.2), new THREE.MeshStandardMaterial({ color: 0x6b4f35 }));
      counter.position.set(0, INTERIOR_Y + 0.57, -d * 0.12);
      this.group.add(counter);

      const vaultMat = CityMaterials.makeGlowNodeMaterial(0xffd166, 1.4);
      this.vaultMesh = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 1.8), vaultMat);
      this.vaultMesh.position.set(0, INTERIOR_Y + 1.6, -d / 2 + 1.5);
      this.group.add(this.vaultMesh);
      this.vaultPos.set(0, INTERIOR_Y + 1.0, -d / 2 + 3.2);
    } else if (poi.kind === 'shop') {
      const shelfMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.5 });
      for (const sx of [-w * 0.25, w * 0.25]) {
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.0, d * 0.45), shelfMat);
        shelf.position.set(sx, INTERIOR_Y + 1.0, 0);
        this.group.add(shelf);
      }
      this.vaultMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 1.1, 1.1),
        CityMaterials.makeGlowNodeMaterial(0x38e54d, 1.6)
      );
      this.vaultMesh.position.set(0, INTERIOR_Y + 0.75, -d / 2 + 2.2);
      this.group.add(this.vaultMesh);
      this.vaultPos.set(0, INTERIOR_Y + 1.0, -d / 2 + 3.6);
    } else {
      // Police / Hospital / Generic interior stash
      this.vaultMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 1.3, 1.2),
        CityMaterials.makeGlowNodeMaterial(0x3b82f6, 1.6)
      );
      this.vaultMesh.position.set(0, INTERIOR_Y + 0.75, -d / 2 + 2.2);
      this.group.add(this.vaultMesh);
      this.vaultPos.set(0, INTERIOR_Y + 1.0, -d / 2 + 3.6);
    }

    // Exit door portal
    const exitRingGeo = new THREE.TorusGeometry(1.3, 0.12, 8, 24);
    exitRingGeo.rotateX(Math.PI / 2);
    const exitRing = new THREE.Mesh(exitRingGeo, CityMaterials.makeGlowNodeMaterial(0xff2e88, 2.0));
    exitRing.position.set(0, INTERIOR_Y + 0.18, d / 2 - 2.0);
    this.group.add(exitRing);
    this.exitPos.set(0, INTERIOR_Y + 1.0, d / 2 - 2.0);

    return new THREE.Vector3(0, INTERIOR_Y + 1.4, d / 2 - 3.6);
  }

  tryRobObjective(): { reward: number; wantedGain: number; label: string } | null {
    if (!this.activePoi || this.robbedDone) return null;
    this.robbedDone = true;
    if (this.vaultMesh) {
      this.vaultMesh.scale.set(0.7, 0.7, 0.7);
    }
    if (this.activePoi.kind === 'bank') {
      return { reward: 4500, wantedGain: 3, label: 'BANK VAULT ROBBED! +$4,500' };
    }
    if (this.activePoi.kind === 'police') {
      return { reward: 1800, wantedGain: 3, label: 'ARMORY RAIDED! +$1,800 +AMMO' };
    }
    return { reward: 950, wantedGain: 2, label: 'REGISTER EMPTIED! +$950' };
  }

  exit(): THREE.Vector3 {
    const out = this.returnPos.clone();
    this.clearRoom();
    return out;
  }

  clearRoom(): void {
    this.activePoi = null;
    this.vaultMesh = null;
    for (const c of this.colliders) {
      if (this.physics.world.colliders.contains(c.handle)) {
        this.physics.world.removeCollider(c, false);
      }
    }
    this.colliders = [];
    while (this.group.children.length > 0) {
      const ch = this.group.children[0];
      this.group.remove(ch);
      if (ch instanceof THREE.Mesh) ch.geometry?.dispose();
    }
  }

  private addRoomBox(x: number, y: number, z: number, hx: number, hy: number, hz: number): void {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z);
    this.colliders.push(this.physics.world.createCollider(desc));
  }

  private addWall(x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material): void {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    this.addRoomBox(x, y, z, w / 2, h / 2, d / 2);
  }
}
