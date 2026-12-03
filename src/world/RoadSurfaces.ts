import * as THREE from 'three/webgpu';
import { area, Clipper64, ClipType, FillRule, PolyTree64, type Path64, type PolyPath64 } from 'clipper2-ts';
import type { RoadData } from '../types';
import type { RoadPoint } from './RoadElevation';

export type RoadSection = [RoadPoint, RoadPoint];
export const ROAD_SURFACE_OFFSET = 0.07;
export const CURB_HEIGHT = 0.11;

export function sidewalkWidths(road: RoadData): [left: number, right: number] {
  if (road.kind === 'footway' || road.kind === 'motorway' || road.tunnel || road.width < 4) return [0, 0];
  const explicit = road.sidewalk;
  const urbanStreet = road.kind === 'primary' || road.kind === 'secondary' ||
    (road.highway === 'residential' && Boolean(road.name));
  const inferred = !explicit && urbanStreet && road.width >= 6.5 && !road.bridge;
  const width = Math.min(road.width * 0.19, 1.55);
  return [
    explicit === 'both' || explicit === 'left' || inferred ? width : 0,
    explicit === 'both' || explicit === 'right' || inferred ? width : 0,
  ];
}
const TUNNEL_CLEARANCE = 4.6;
export const GROUND_GRID = 100;

export function roadSections(points: RoadPoint[], width: number, offset = 0): RoadSection[] {
  const distinct = points.filter(([x, , z], i) => !i || x !== points[i - 1][0] || z !== points[i - 1][2]);
  const normals = distinct.slice(1).map(([x, , z], i) => {
    const dx = x - distinct[i][0];
    const dz = z - distinct[i][2];
    const length = Math.hypot(dx, dz);
    return [-dz / length, dx / length];
  });
  if (!normals.length) return [];
  return distinct.map(([x, y, z], i) => {
    const a = normals[Math.max(0, i - 1)];
    const b = normals[Math.min(i, normals.length - 1)];
    const sumX = a[0] + b[0];
    const sumZ = a[1] + b[1];
    const length = Math.hypot(sumX, sumZ);
    const nx = length > 1e-6 ? sumX / length : b[0];
    const nz = length > 1e-6 ? sumZ / length : b[1];
    const half = width * 0.5 / Math.max(0.5, nx * b[0] + nz * b[1]);
    return [[x - nx * half, y + offset, z - nz * half], [x + nx * half, y + offset, z + nz * half]];
  });
}

export class RoadMesh {
  readonly coordinates: number[] = [];
  readonly indices: number[] = [];

  triangle(a: RoadPoint, b: RoadPoint, c: RoadPoint): void {
    const base = this.coordinates.length / 3;
    this.coordinates.push(...a, ...b, ...c);
    this.indices.push(base, base + 1, base + 2);
  }

  quad(a: RoadPoint, b: RoadPoint, c: RoadPoint, d: RoadPoint): void {
    const base = this.coordinates.length / 3;
    this.coordinates.push(...a, ...b, ...c, ...d);
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  surface(sections: RoadSection[]): void {
    for (let i = 1; i < sections.length; i++) {
      const [a, b] = sections[i - 1];
      const [d, c] = sections[i];
      this.quad(a, b, c, d);
    }
  }

  geometry(tileMeters?: number): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.coordinates, 3));
    if (tileMeters) {
      const uvs = new Float32Array(this.coordinates.length / 3 * 2);
      for (let i = 0, u = 0; i < this.coordinates.length; i += 3) {
        uvs[u++] = this.coordinates[i] / tileMeters;
        uvs[u++] = -this.coordinates[i + 2] / tileMeters;
      }
      geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    }
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    return geometry;
  }
}

function atHeight([x, , z]: RoadPoint, height: number): RoadPoint {
  return [x, height, z];
}

export function addRoadStructures(sections: RoadSection[], bridge: boolean, tunnel: boolean,
  structures: RoadMesh, openings: Path64[]): void {
  for (let i = 1; i < sections.length; i++) {
    const [a, b] = sections[i - 1];
    const [d, c] = sections[i];
    const y0 = a[1];
    const y1 = d[1];
    if (bridge && Math.min(y0, y1) > 0.8) {
      const bottomA = atHeight(a, y0 - 0.55);
      const bottomB = atHeight(b, y0 - 0.55);
      const bottomC = atHeight(c, y1 - 0.55);
      const bottomD = atHeight(d, y1 - 0.55);
      structures.quad(a, d, bottomD, bottomA);
      structures.quad(b, bottomB, bottomC, c);
      structures.quad(bottomA, bottomD, bottomC, bottomB);
    }
    if (Math.min(y0, y1) >= ROAD_SURFACE_OFFSET - 1e-6) continue;

    // Cut the ground where it would obstruct a ramp or intrude on a vehicle's headroom.
    let start = 0;
    let end = 1;
    if (y0 !== y1) {
      const top = (ROAD_SURFACE_OFFSET - y0) / (y1 - y0);
      const bottom = (-TUNNEL_CLEARANCE - y0) / (y1 - y0);
      start = Math.max(0, Math.min(top, bottom));
      end = Math.min(1, Math.max(top, bottom));
    } else if (y0 < -TUNNEL_CLEARANCE) {
      end = 0;
    }
    if (end - start > 1e-5) {
      const along = (p: RoadPoint, q: RoadPoint, t: number): [number, number] =>
        [p[0] + (q[0] - p[0]) * t, p[2] + (q[2] - p[2]) * t];
      // Use an integer centimeter grid for near-coincident edges.
      const ring: Path64 = [along(a, d, start), along(b, c, start), along(b, c, end), along(a, d, end)]
        .map(([x, z]) => ({ x: Math.round(x * GROUND_GRID), y: Math.round(z * GROUND_GRID) }));
      const signedArea = area(ring);
      if (signedArea < 0) ring.reverse();
      if (signedArea !== 0) openings.push(ring);
    }
    const top0 = Math.min(0, y0 + TUNNEL_CLEARANCE);
    const top1 = Math.min(0, y1 + TUNNEL_CLEARANCE);
    const wallA = atHeight(a, Math.max(y0, top0));
    const wallB = atHeight(b, Math.max(y0, top0));
    const wallC = atHeight(c, Math.max(y1, top1));
    const wallD = atHeight(d, Math.max(y1, top1));
    // Face the cut from the road, not from inside the surrounding ground.
    structures.quad(a, d, wallD, wallA);
    structures.quad(b, wallB, wallC, c);
    if (tunnel && Math.max(y0, y1) <= -TUNNEL_CLEARANCE) {
      structures.quad(wallA, wallD, wallC, wallB);
    }
  }
}

export function addTerrainRoadStructures(sections: RoadSection[], bridge: boolean, tunnel: boolean,
  ground: (x: number, z: number) => number, structures: RoadMesh, openings: Path64[], retaining?: RoadMesh): void {
  const addCutWall = (start: RoadPoint, end: RoadPoint): void => {
    if (!retaining) return;
    const count = Math.ceil(Math.hypot(end[0] - start[0], end[2] - start[2]));
    const point = (i: number): RoadPoint => start.map((v, axis) => v + (end[axis] - v) * i / count) as RoadPoint;
    const top = (p: RoadPoint): RoadPoint => atHeight(p, Math.max(p[1], ground(p[0], p[2]) + 0.035));
    let a = start;
    let upperA = top(a);
    for (let i = 1; i <= count; i++) {
      const b = point(i);
      const upperB = top(b);
      if (upperA[1] > a[1] || upperB[1] > b[1]) retaining.quad(a, b, upperB, upperA);
      a = b;
      upperA = upperB;
    }
  };
  for (let i = 1; i < sections.length; i++) {
    const [a, b] = sections[i - 1];
    const [d, c] = sections[i];
    const groundA = Math.max(ground(a[0], a[2]), ground(b[0], b[2]));
    const groundD = Math.max(ground(d[0], d[2]), ground(c[0], c[2]));
    const depthA = groundA - a[1];
    const depthD = groundD - d[1];
    if (bridge) {
      const bottomA = atHeight(a, a[1] - 0.55);
      const bottomB = atHeight(b, b[1] - 0.55);
      const bottomC = atHeight(c, c[1] - 0.55);
      const bottomD = atHeight(d, d[1] - 0.55);
      structures.quad(a, d, bottomD, bottomA);
      structures.quad(b, bottomB, bottomC, c);
      structures.quad(bottomA, bottomD, bottomC, bottomB);
    }
    const covered = tunnel && Math.min(depthA, depthD) >= TUNNEL_CLEARANCE;
    if (!covered && (!bridge || Math.max(depthA, depthD) >= 0)) {
      const ring = [a, b, c, d].map(([x, , z]) => ({ x: Math.round(x * GROUND_GRID), y: Math.round(z * GROUND_GRID) }));
      const signedArea = area(ring);
      if (signedArea < 0) ring.reverse();
      if (signedArea !== 0) {
        openings.push(ring);
        if (!bridge && !tunnel) {
          addCutWall(a, d);
          addCutWall(c, b);
        }
      }
    }
    if (tunnel) {
      const roofA = atHeight(a, a[1] + (covered ? TUNNEL_CLEARANCE : Math.max(0, Math.min(depthA, TUNNEL_CLEARANCE))));
      const roofB = atHeight(b, roofA[1]);
      const roofD = atHeight(d, d[1] + (covered ? TUNNEL_CLEARANCE : Math.max(0, Math.min(depthD, TUNNEL_CLEARANCE))));
      const roofC = atHeight(c, roofD[1]);
      if (roofA[1] > a[1] || roofD[1] > d[1]) {
        structures.quad(a, d, roofD, roofA);
        structures.quad(b, roofB, roofC, c);
        if (covered) structures.quad(roofA, roofD, roofC, roofB);
      }
    }
  }
}

export function groundWithRoadOpenings(halfExtent: number, openings: Path64[]): THREE.BufferGeometry {
  const h = Math.round(halfExtent * GROUND_GRID);
  const outer = [{ x: -h, y: -h }, { x: h, y: -h }, { x: h, y: h }, { x: -h, y: h }];
  const toVectors = (path: Path64) => path.map(({ x, y }) => new THREE.Vector2(x / GROUND_GRID, -y / GROUND_GRID));
  const shapes: THREE.Shape[] = [];
  if (openings.length) {
    const ground = new PolyTree64();
    const clipper = new Clipper64();
    clipper.addSubject([outer]);
    clipper.addClip(openings);
    if (!clipper.execute(ClipType.Difference, FillRule.NonZero, ground)) {
      throw new Error('Unable to compute road openings');
    }
    const addShape = (polygon: PolyPath64): void => {
      const shape = new THREE.Shape(toVectors(polygon.polygon!));
      for (let i = 0; i < polygon.count; i++) {
        const hole = polygon.child(i);
        shape.holes.push(new THREE.Path(toVectors(hole.polygon!)));
        for (let j = 0; j < hole.count; j++) addShape(hole.child(j));
      }
      shapes.push(shape);
    };
    for (let i = 0; i < ground.count; i++) addShape(ground.child(i));
  } else {
    shapes.push(new THREE.Shape(toVectors(outer)));
  }
  const geometry = new THREE.ShapeGeometry(shapes);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}
