import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CityData, PoiData, PoiKind, RoadData } from '../types';
import { CityMaterials } from '../renderer/CityMaterials';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { BuildingVisuals } from './BuildingVisuals';
import { FootwaySurface } from './FootwaySurface';
import { buildRoadProfiles, inferRoadLevel } from './RoadElevation';
import { addRoadStructures, addTerrainRoadStructures, groundWithRoadOpenings, RoadMesh, roadSections, ROAD_SURFACE_OFFSET, type RoadSection } from './RoadSurfaces';
import { makeStreetDetails } from './StreetDetails';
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
  private readonly buildingVisuals: BuildingVisuals;
  portals: PortalVisual[] = [];

  constructor(scene: THREE.Scene, private materials: CityMaterials, private physics: PhysicsWorld) {
    this.buildingVisuals = new BuildingVisuals(materials.nightUniform, materials.wetnessUniform);
    scene.add(this.root);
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
    const paving = new RoadMesh();
    const unpaved = new RoadMesh();
    const gradedRoads = new RoadMesh();
    const structures = new RoadMesh();
    const retaining = new RoadMesh();
    const openings: Path64[] = [];
    const sectionsByRoad = new Map<RoadData, RoadSection[]>();

    for (const road of city.roads) {
      const points = profiles.get(road);
      if (!points || points.length < 2) continue;
      sectionsByRoad.set(road, roadSections(points, road.width, ROAD_SURFACE_OFFSET));
    }
    const footways = new FootwaySurface(sectionsByRoad);
    for (const [road, sections] of sectionsByRoad) {
      const level = inferRoadLevel(road);
      const surface = road.surface;
      let batch = roads;
      if (surface && /^(unpaved|gravel|fine_gravel|compacted|ground|dirt|earth|grass|sand|woodchips|mud)$/.test(surface)) {
        batch = unpaved;
      } else if ((!surface && road.kind === 'footway') || (surface && /^(paving_stones|sett|cobblestone|unhewn_cobblestone|concrete|bricks|concrete:plates|concrete:lanes|wood)$/.test(surface))) {
        batch = paving;
      }
      if (road.kind === 'footway') footways.append(batch, sections, level);
      else batch.surface(sections);
      for (let i = 1; i < sections.length; i++) {
        if (terrain || sections[i - 1][0][1] !== ROAD_SURFACE_OFFSET || sections[i][0][1] !== ROAD_SURFACE_OFFSET) {
          gradedRoads.surface([sections[i - 1], sections[i]]);
        }
      }
      const bridge = Boolean(road.bridge || level > 0);
      const tunnel = Boolean(road.tunnel || level < 0);
      if (terrain) addTerrainRoadStructures(sections, bridge, tunnel, terrain.height, structures, openings, retaining);
      else addRoadStructures(sections, bridge, tunnel, structures, openings);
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

    for (const [data, material, name, tileMeters] of [
      [roads, this.materials.road, 'Asphalt roads', 2],
      [paving, this.materials.paving, 'Paved roads and paths', 3],
      [unpaved, this.materials.unpaved, 'Unpaved paths', undefined],
      [structures, this.materials.roadStructure, 'Bridge decks and tunnels', undefined],
      [retaining, this.materials.roadStructure, 'Terrain retaining faces', undefined],
    ] as const) {
      if (!data.indices.length) continue;
      const geometry = data.geometry(tileMeters);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      mesh.receiveShadow = true;
      mesh.castShadow = data === structures;
      this.root.add(mesh);
      if (data === structures) addCollider(geometry);
    }
    this.root.add(makeStreetDetails(city, sectionsByRoad, terrain?.height, this.materials));
    if (gradedRoads.indices.length) {
      const geometry = gradedRoads.geometry();
      addCollider(geometry, true);
      geometry.dispose();
    }

    this.buildingVisuals.begin(city.origin);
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

        this.buildingVisuals.add(ext, b, base, roof, terrain?.height);
        const collider = ext.index ? ext.toNonIndexed() : ext;
        const positions = collider.getAttribute('position');
        for (let i = 0; i < positions.count; i++) {
          trimeshPositions.push(positions.getX(i), positions.getY(i), positions.getZ(i));
          trimeshIndices.push(triVertOffset + i);
        }
        triVertOffset += positions.count;
        if (collider !== ext) collider.dispose();
        ext.dispose();
      } catch {
        // Skip degenerate OSM polygons.
      }
    }

    this.root.add(this.buildingVisuals.finish());
    if (trimeshPositions.length >= 9) {
      this.physics.addStaticTrimesh(new Float32Array(trimeshPositions), new Uint32Array(trimeshIndices));
    }

    // 6. Enterable Building Portals & Landmarks
    for (const poi of city.pois) {
      const colorHex = POI_COLORS[poi.kind] ?? 0x00e5ff;
      const mat = CityMaterials.makeGlowNodeMaterial(colorHex, 1.8);

      const ringGeo = new THREE.TorusGeometry(2.1, 0.16, 10, 28);
      ringGeo.rotateX(Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.userData.disposeMaterial = true;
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

  updateDetail(x: number, z: number): void {
    this.buildingVisuals.updateDetail(x, z);
  }

  clear(): void {
    this.physics.clearCityColliders();
    this.buildingVisuals.clear();
    this.portals = [];
    const ownedMaterials = new Set<THREE.Material>();
    for (const child of this.root.children) {
      child.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) obj.dispose();
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (obj.userData.disposeMaterial && !Array.isArray(obj.material)) ownedMaterials.add(obj.material);
        }
      });
    }
    this.root.clear();
    for (const material of ownedMaterials) material.dispose();
  }
}
