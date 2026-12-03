import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CityData, PoiData, PoiKind } from '../types';
import { CityMaterials } from '../renderer/CityMaterials';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { buildRoadProfiles, inferRoadLevel } from './RoadElevation';
import { addRoadStructures, addTerrainRoadStructures, groundWithRoadOpenings, RoadMesh, roadSections, ROAD_SURFACE_OFFSET } from './RoadSurfaces';
import { DistrictTerrain } from './Terrain';
import type { Path64 } from 'clipper2-ts';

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
  private readonly footwayMaterial = new THREE.MeshStandardMaterial({ color: 0x696962, roughness: 0.92 });
  portals: PortalVisual[] = [];

  constructor(private scene: THREE.Scene, private materials: CityMaterials, private physics: PhysicsWorld) {
    this.scene.add(this.root);
  }

  build(city: CityData, profiles?: ReturnType<typeof buildRoadProfiles>,
    terrain = city.terrain ? new DistrictTerrain(city.terrain, city.origin) : undefined): void {
    this.clear();
    profiles ??= buildRoadProfiles(city.roads, terrain?.height);

    // 2. Water & Parks
    const waterGeos: THREE.BufferGeometry[] = [];
    const parkGeos: THREE.BufferGeometry[] = [];
    const parks: Array<Array<[number, number]>> = [];
    for (const area of city.areas) {
      if (terrain && area.kind !== 'water') {
        if (area.polygon.length >= 3) parks.push(area.polygon);
        continue;
      }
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

    const roads = new RoadMesh();
    const footways = new RoadMesh();
    const lines = new RoadMesh();
    const gradedRoads = new RoadMesh();
    const structures = new RoadMesh();
    const openings: Path64[] = [];
    const lampPositions: Array<{ x: number; y: number; z: number }> = [];

    for (const road of city.roads) {
      const points = profiles.get(road);
      if (!points || points.length < 2) continue;
      const footway = road.kind === 'footway';
      const level = inferRoadLevel(road);
      const sections = roadSections(points, road.width, ROAD_SURFACE_OFFSET);
      (footway ? footways : roads).surface(sections);
      for (let i = 1; i < sections.length; i++) {
        if (terrain || sections[i - 1][0][1] !== ROAD_SURFACE_OFFSET || sections[i][0][1] !== ROAD_SURFACE_OFFSET) {
          gradedRoads.surface([sections[i - 1], sections[i]]);
        }
      }
      const bridge = Boolean(road.bridge || level > 0);
      const tunnel = Boolean(road.tunnel || level < 0);
      if (terrain) addTerrainRoadStructures(sections, bridge, tunnel, terrain.height, structures, openings);
      else addRoadStructures(sections, bridge, tunnel, structures, openings);

      if (road.kind === 'motorway' || road.kind === 'primary' || road.kind === 'secondary') {
        if (!road.oneway) lines.surface(roadSections(points, 0.24, ROAD_SURFACE_OFFSET + 0.015));
        if (road.tunnel || level < 0) continue;
        let distance = 0;
        for (let i = 1; i < sections.length && lampPositions.length < 220; i++) {
          const [x, y, z] = sections[i][1];
          const prev = sections[i - 1][1];
          distance += Math.hypot(x - prev[0], z - prev[2]);
          if (distance >= 28 && y >= 0) {
            distance = 0;
            lampPositions.push({ x, y, z });
          }
        }
      }
    }

    const addCollider = (geometry: THREE.BufferGeometry, gradedRoad = false): void => {
      const vertices = geometry.getAttribute('position').array;
      const indices = geometry.getIndex()!.array;
      this.physics.addStaticTrimesh(new Float32Array(vertices), new Uint32Array(indices), gradedRoad);
    };
    const groundGeometry = terrain ? terrain.geometry(city.radiusMeters, openings, parks) : groundWithRoadOpenings(1800, openings);
    const ground = new THREE.Mesh(groundGeometry, terrain && parks.length ? [this.materials.ground, this.materials.park] : this.materials.ground);
    ground.receiveShadow = true;
    this.root.add(ground);
    if (terrain || openings.length) addCollider(groundGeometry);
    else this.physics.addGroundCollider(1800);

    for (const [data, material] of [
      [roads, this.materials.road], [footways, this.footwayMaterial],
      [lines, this.materials.roadLine], [structures, this.materials.roadStructure],
    ] as const) {
      if (!data.indices.length) continue;
      const geometry = data.geometry();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      mesh.castShadow = data === structures;
      this.root.add(mesh);
      if (data === structures) addCollider(geometry);
    }
    if (gradedRoads.indices.length) {
      const geometry = gradedRoads.geometry();
      addCollider(geometry, true);
      geometry.dispose();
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
        const samples = terrain ? b.polygon.map(([x, z]) => terrain.height(x, z)) : [0];
        const base = Math.min(...samples) - (terrain ? 0.25 : 0);
        const roof = Math.max(...samples) + b.height;
        const ext = new THREE.ExtrudeGeometry(shape, {
          depth: roof - base,
          bevelEnabled: false,
          steps: 1,
        });
        ext.rotateX(-Math.PI / 2);
        ext.translate(0, base, 0);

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
        dummy.position.set(p.x, p.y + 2.6, p.z);
        dummy.updateMatrix();
        poles.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(p.x, p.y + 5.25, p.z);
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
      const elevation = terrain?.height(poi.x, poi.z) ?? 0;
      ring.position.set(poi.x, elevation + 0.25, poi.z);

      const beaconGeo = new THREE.OctahedronGeometry(0.95, 0);
      const beacon = new THREE.Mesh(beaconGeo, mat);
      beacon.position.set(poi.x, elevation + 3.8, poi.z);

      this.root.add(ring, beacon);
      this.portals.push({ poi, ring, beacon });
    }
  }

  animatePortals(elapsed: number): void {
    for (const p of this.portals) {
      p.beacon.rotation.y = elapsed * 1.8;
      p.beacon.position.y = p.ring.position.y + 3.25 + Math.sin(elapsed * 2.6) * 0.45;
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
