import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CityData, PoiData, PoiKind } from '../types';
import { CityMaterials } from '../renderer/CityMaterials';
import { PhysicsWorld } from '../physics/PhysicsWorld';

export interface PortalVisual {
  poi: PoiData;
  ring: THREE.Mesh;
  beacon: THREE.Mesh;
}

const POI_COLORS: Record<PoiKind, number> = {
  bank: 0xffd166,
  shop: 0x00e5ff,
  police: 0x3b82f6,
  garage: 0xff2e88,
  hospital: 0x38e54d,
  aeroway: 0xa855f7,
};

function makeRibbonGeometry(points: Array<[number, number]>, width: number, yOffset: number): THREE.BufferGeometry | null {
  if (points.length < 2) return null;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const half = width * 0.5;
  let vertOffset = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const [x1, z1] = points[i];
    const [x2, z2] = points[i + 1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) continue;
    const nx = (-dz / len) * half;
    const nz = (dx / len) * half;

    positions.push(
      x1 - nx, yOffset, z1 - nz,
      x1 + nx, yOffset, z1 + nz,
      x2 + nx, yOffset, z2 + nz,
      x2 - nx, yOffset, z2 - nz
    );
    for (let k = 0; k < 4; k++) normals.push(0, 1, 0);
    indices.push(vertOffset, vertOffset + 1, vertOffset + 2, vertOffset, vertOffset + 2, vertOffset + 3);
    vertOffset += 4;
  }

  if (positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

function makeFlatPolygon(pts: Array<[number, number]>, yOffset: number): THREE.BufferGeometry | null {
  if (pts.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], -pts[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, yOffset, 0);
  return geo;
}

function normalizeForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (!nonIndexed.getAttribute('normal')) {
    nonIndexed.computeVertexNormals();
  }
  // Keep only position + normal so mergeGeometries never mismatches UV attributes
  const clean = new THREE.BufferGeometry();
  clean.setAttribute('position', nonIndexed.getAttribute('position'));
  clean.setAttribute('normal', nonIndexed.getAttribute('normal'));
  return clean;
}

export class CityBuilder {
  readonly root = new THREE.Group();
  portals: PortalVisual[] = [];

  constructor(private scene: THREE.Scene, private materials: CityMaterials, private physics: PhysicsWorld) {
    this.scene.add(this.root);
  }

  build(city: CityData): void {
    this.clear();
    this.physics.addGroundCollider(1800);

    // 1. Ground Base
    const groundGeo = new THREE.PlaneGeometry(3200, 3200);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMesh = new THREE.Mesh(groundGeo, this.materials.ground);
    groundMesh.receiveShadow = true;
    this.root.add(groundMesh);

    // 2. Water & Parks
    const waterGeos: THREE.BufferGeometry[] = [];
    const parkGeos: THREE.BufferGeometry[] = [];
    for (const area of city.areas) {
      const geo = makeFlatPolygon(area.polygon, area.kind === 'water' ? 0.03 : 0.04);
      if (!geo) continue;
      if (area.kind === 'water') waterGeos.push(normalizeForMerge(geo));
      else parkGeos.push(normalizeForMerge(geo));
    }
    if (waterGeos.length > 0) {
      const merged = mergeGeometries(waterGeos, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.materials.water);
        mesh.receiveShadow = true;
        this.root.add(mesh);
      }
    }
    if (parkGeos.length > 0) {
      const merged = mergeGeometries(parkGeos, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.materials.park);
        mesh.receiveShadow = true;
        this.root.add(mesh);
      }
    }

    // 3. Roads & Centerlines
    const roadGeos: THREE.BufferGeometry[] = [];
    const lineGeos: THREE.BufferGeometry[] = [];
    const lampPositions: Array<{ x: number; z: number }> = [];

    for (const road of city.roads) {
      const rGeo = makeRibbonGeometry(road.points, road.width, road.kind === 'footway' ? 0.05 : 0.07);
      if (rGeo) roadGeos.push(normalizeForMerge(rGeo));

      if (road.kind === 'motorway' || road.kind === 'primary' || road.kind === 'secondary') {
        const lGeo = makeRibbonGeometry(road.points, 0.24, 0.085);
        if (lGeo) lineGeos.push(normalizeForMerge(lGeo));

        for (let i = 0; i < road.points.length; i += 2) {
          if (lampPositions.length < 220) {
            const [lx, lz] = road.points[i];
            lampPositions.push({ x: lx + road.width * 0.55, z: lz });
          }
        }
      }
    }

    if (roadGeos.length > 0) {
      const mergedRoads = mergeGeometries(roadGeos, false);
      if (mergedRoads) {
        const roadMesh = new THREE.Mesh(mergedRoads, this.materials.road);
        roadMesh.receiveShadow = true;
        this.root.add(roadMesh);
      }
    }
    if (lineGeos.length > 0) {
      const mergedLines = mergeGeometries(lineGeos, false);
      if (mergedLines) {
        const lineMesh = new THREE.Mesh(mergedLines, this.materials.roadLine);
        this.root.add(lineMesh);
      }
    }

    // 4. Buildings (Merged 1 draw call + Rapier trimesh collider)
    const buildingGeos: THREE.BufferGeometry[] = [];
    const trimeshPositions: number[] = [];
    const trimeshIndices: number[] = [];
    let triVertOffset = 0;

    for (const b of city.buildings) {
      if (b.polygon.length < 3) continue;
      // Keep spawn area near (0,0) clear if building overlaps spawn plaza
      if (Math.hypot(b.center[0], b.center[1]) < 14) continue;

      const shape = new THREE.Shape();
      shape.moveTo(b.polygon[0][0], -b.polygon[0][1]);
      for (let i = 1; i < b.polygon.length; i++) {
        shape.lineTo(b.polygon[i][0], -b.polygon[i][1]);
      }
      shape.closePath();

      try {
        const ext = new THREE.ExtrudeGeometry(shape, {
          depth: b.height,
          bevelEnabled: false,
          steps: 1,
        });
        ext.rotateX(-Math.PI / 2);

        const nonIdx = normalizeForMerge(ext);
        buildingGeos.push(nonIdx);

        // Append to physics trimesh
        const posAttr = nonIdx.getAttribute('position');
        for (let i = 0; i < posAttr.count; i++) {
          trimeshPositions.push(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
          trimeshIndices.push(triVertOffset + i);
        }
        triVertOffset += posAttr.count;
      } catch {
        // skip degenerate polygon
      }
    }

    if (buildingGeos.length > 0) {
      const mergedBuildings = mergeGeometries(buildingGeos, false);
      if (mergedBuildings) {
        const buildingMesh = new THREE.Mesh(mergedBuildings, this.materials.building);
        buildingMesh.castShadow = true;
        buildingMesh.receiveShadow = true;
        this.root.add(buildingMesh);
      }
      if (trimeshPositions.length >= 9) {
        this.physics.addStaticTrimesh(new Float32Array(trimeshPositions), new Uint32Array(trimeshIndices));
      }
    }

    // 5. Instanced Street Lamps
    if (lampPositions.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.1, 0.14, 5.2, 6);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a404d, metalness: 0.7, roughness: 0.4 });
      const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);

      const bulbGeo = new THREE.SphereGeometry(0.28, 6, 6);
      const bulbMat = CityMaterials.makeGlowNodeMaterial(0xffd78a, 2.2);
      const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPositions.length);

      const dummy = new THREE.Object3D();
      lampPositions.forEach((p, idx) => {
        dummy.position.set(p.x, 2.6, p.z);
        dummy.updateMatrix();
        poles.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(p.x, 5.25, p.z);
        dummy.updateMatrix();
        bulbs.setMatrixAt(idx, dummy.matrix);
      });
      this.root.add(poles, bulbs);
    }

    // 6. Enterable Building Portals & Landmarks
    for (const poi of city.pois) {
      const colorHex = POI_COLORS[poi.kind] ?? 0x00e5ff;
      const mat = CityMaterials.makeGlowNodeMaterial(colorHex, 1.8);

      const ringGeo = new THREE.TorusGeometry(2.1, 0.16, 10, 28);
      ringGeo.rotateX(Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.position.set(poi.x, 0.25, poi.z);

      const beaconGeo = new THREE.OctahedronGeometry(0.95, 0);
      const beacon = new THREE.Mesh(beaconGeo, mat);
      beacon.position.set(poi.x, 3.8, poi.z);

      this.root.add(ring, beacon);
      this.portals.push({ poi, ring, beacon });
    }
  }

  animatePortals(elapsed: number): void {
    for (const p of this.portals) {
      p.beacon.rotation.y = elapsed * 1.8;
      p.beacon.position.y = 3.5 + Math.sin(elapsed * 2.6) * 0.45;
      const s = 1 + Math.sin(elapsed * 3.2) * 0.08;
      p.ring.scale.set(s, s, s);
    }
  }

  clear(): void {
    this.physics.clearCityColliders();
    this.portals = [];
    while (this.root.children.length > 0) {
      const child = this.root.children[0];
      this.root.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry?.dispose();
        }
      });
    }
  }
}
