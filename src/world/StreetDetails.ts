import * as THREE from 'three/webgpu';
import type { CityData, RoadData } from '../types';
import type { CityMaterials } from '../renderer/CityMaterials';
import { inferRoadLevel, type RoadPoint } from './RoadElevation';
import { CURB_HEIGHT, RoadMesh, sidewalkWidths, type RoadSection } from './RoadSurfaces';
import { makeStreetFurniture, type StreetProp } from './StreetFurniture';

const CELL_METERS = 24;
const PAINT_OFFSET = 0.024;
const LAMP_SPACING = 29;
const STAR = 2e-3;

interface StreetSegment {
  road: RoadData;
  a: RoadSection;
  b: RoadSection;
  centerA: RoadPoint;
  centerB: RoadPoint;
  length: number;
  dx: number;
  dz: number;
  distance: number;
}

function sidePoint([left, right]: RoadSection, across: number, lift = 0): RoadPoint {
  return [left[0] + (right[0] - left[0]) * across, left[1] + lift, left[2] + (right[2] - left[2]) * across];
}

function at(segment: StreetSegment, t: number, across: number, lift = 0): RoadPoint {
  const a = sidePoint(segment.a, across, lift);
  const b = sidePoint(segment.b, across, lift);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function strip(mesh: RoadMesh, seg: StreetSegment, from: number, to: number, left: number, right: number, lift: number): void {
  mesh.quad(at(seg, from, left, lift), at(seg, from, right, lift), at(seg, to, right, lift), at(seg, to, left, lift));
}

function seedFor(id: string): number {
  let seed = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 0x01000193);
  return seed >>> 0;
}

function contains(polygon: Array<[number, number]>, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[i];
    const [bx, bz] = polygon[j];
    if ((az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az)) inside = !inside;
  }
  return inside;
}

function finishBatch(group: THREE.Group, data: RoadMesh, material: THREE.Material, name: string, tileMeters?: number): void {
  if (!data.indices.length) return;
  const mesh = new THREE.Mesh(data.geometry(tileMeters), material);
  mesh.name = name;
  mesh.receiveShadow = true;
  group.add(mesh);
}

export function makeStreetDetails(
  city: CityData, sectionsByRoad: Map<RoadData, RoadSection[]>, ground: ((x: number, z: number) => number) | undefined,
  materials: CityMaterials,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Street details';
  const paint = new RoadMesh();
  const paving = new RoadMesh();
  const curbs = new RoadMesh();
  const metal = new RoadMesh();
  const cells = new Map<string, StreetSegment[]>();
  const roadsByFeature = new Map<number, Set<RoadData>>();
  const featureIds = new Set(city.streetFeatures?.filter(f => f.kind === 'crossing' || f.kind === 'signal').map(f => f.id));
  const props: StreetProp[] = [];
  const counts: Partial<Record<StreetProp['kind'], number>> = {};
  const occupied = new Set<string>();
  const caps = { tree: 160, lamp: 130, bench: 70, bin: 60, bollard: 80, signal: 64, 'rail-post': 220 };
  const addProp = (kind: StreetProp['kind'], [x, y, z]: RoadPoint, yaw: number, seed: number) => {
    const spacing = kind === 'lamp' ? 8 : kind === 'tree' ? 4 : 2;
    const key = `${kind}:${Math.floor(x / spacing)}:${Math.floor(z / spacing)}:${Math.round(y / 4)}`;
    if (Math.hypot(x, z) > city.radiusMeters + 40 || (counts[kind] ?? 0) >= caps[kind] || occupied.has(key)) return;
    occupied.add(key);
    counts[kind] = (counts[kind] ?? 0) + 1;
    props.push({ kind, x, y, z, yaw, seed });
  };
  const deferred: StreetProp[] = [];
  const scheduleProp = (kind: StreetProp['kind'], [x, y, z]: RoadPoint, yaw: number, seed: number) =>
    deferred.push({ kind, x, y, z, yaw, seed });

  for (const [road, sections] of sectionsByRoad) {
    const width = road.width;
    const [leftWalk, rightWalk] = sidewalkWidths(road);
    const left = leftWalk / width;
    const right = 1 - rightWalk / width;
    const isFootway = road.kind === 'footway';
    const mainRoad = road.kind === 'motorway' || road.kind === 'primary' || road.kind === 'secondary';
    const bridge = Boolean(road.bridge || inferRoadLevel(road) > 0);
    const tunnel = Boolean(road.tunnel || inferRoadLevel(road) < 0);
    const canPaint = !isFootway && road.laneMarkings !== false && road.junction !== 'roundabout' &&
      (road.laneMarkings === true || Boolean(road.lanes && road.lanes > 1) || mainRoad);
    const lanes = road.lanes ?? (road.oneway ? 1 : 2);
    const laneLines = canPaint ? Math.min(5, lanes - 1) : 0;
    const seed = seedFor(road.id);
    if (!isFootway) for (const id of road.nodeIds ?? []) {
      if (!featureIds.has(id)) continue;
      if (!roadsByFeature.has(id)) roadsByFeature.set(id, new Set());
      roadsByFeature.get(id)!.add(road);
    }
    let distance = 0;
    for (let i = 1; i < sections.length; i++) {
      const a = sections[i - 1];
      const b = sections[i];
      const centerA = sidePoint(a, 0.5);
      const centerB = sidePoint(b, 0.5);
      const dx = centerB[0] - centerA[0];
      const dz = centerB[2] - centerA[2];
      const length = Math.hypot(dx, dz);
      if (length < STAR) continue;
      const seg: StreetSegment = { road, a, b, centerA, centerB, length, dx: dx / length, dz: dz / length, distance };
      distance += length;
      const [mx, , mz] = at(seg, 0.5, 0.5);
      if (Math.hypot(mx, mz) > city.radiusMeters + 70) continue;
      const key = `${Math.floor(mx / CELL_METERS)}:${Math.floor(mz / CELL_METERS)}`;
      const bucket = cells.get(key);
      if (bucket) bucket.push(seg);
      else cells.set(key, [seg]);

      // Keep the curb within the modeled road deck on slopes and bridges.
      if (!tunnel) for (const [edge, inner] of [[0, left], [1, right]]) {
        if (edge === inner) continue;
        strip(paving, seg, 0, 1, Math.min(edge, inner), Math.max(edge, inner), CURB_HEIGHT);
        const topA = sidePoint(a, inner, CURB_HEIGHT);
        const topB = sidePoint(b, inner, CURB_HEIGHT);
        const lowA = sidePoint(a, inner);
        const lowB = sidePoint(b, inner);
        if (edge === 0) curbs.quad(lowA, topA, topB, lowB);
        else curbs.quad(lowA, lowB, topB, topA);
      }

      if (laneLines > 0 && width * (right - left) >= lanes * 1.8) {
        const end = seg.distance + length;
        for (let dash = Math.floor(seg.distance / 7) * 7; dash < end; dash += 7) {
          const from = (Math.max(dash, seg.distance, 1.4) - seg.distance) / length;
          const to = (Math.min(dash + 3.2, end - (i === sections.length - 1 ? 1.4 : 0)) - seg.distance) / length;
          if (to <= from) continue;
          for (let lane = 1; lane <= laneLines; lane++) {
            const middle = left + (right - left) * lane / lanes;
            strip(paint, seg, from, to, middle - 0.065 / width, middle + 0.065 / width, PAINT_OFFSET);
          }
        }
      }
      if (canPaint && (bridge || road.kind === 'motorway') && width >= 5) {
        strip(paint, seg, 0, 1, left + 0.20 / width, left + 0.32 / width, PAINT_OFFSET);
        strip(paint, seg, 0, 1, right - 0.32 / width, right - 0.20 / width, PAINT_OFFSET);
      }

      if (bridge && !isFootway && !tunnel && Math.min(centerA[1] - (ground?.(centerA[0], centerA[2]) ?? 0),
          centerB[1] - (ground?.(centerB[0], centerB[2]) ?? 0)) > 0.8) {
        for (const [lo, hi] of [[0.025, 0.047], [0.953, 0.975]]) {
          strip(metal, seg, 0, 1, lo, hi, 0.82);
          const mid = (lo + hi) / 2;
          metal.quad(at(seg, 0, mid, 0.7), at(seg, 1, mid, 0.7), at(seg, 1, mid, 0.82), at(seg, 0, mid, 0.82));
          const post = Math.ceil(seg.distance / 3.8) * 3.8;
          if (post < distance) scheduleProp('rail-post', at(seg, (post - seg.distance) / length, mid), Math.atan2(seg.dx, seg.dz), seed + i);
        }
      }
      if (!isFootway && !tunnel && (road.lit === true || (mainRoad && road.lit !== false && road.kind !== 'motorway'))) {
        const start = 7 + seed % 12;
        const lamp = Math.max(0, Math.ceil((seg.distance - start) / LAMP_SPACING)) * LAMP_SPACING + start;
        if (lamp < distance) {
          const share = (lamp - seg.distance) / length;
          const useLeft = leftWalk > 0 && !rightWalk;
          scheduleProp('lamp', at(seg, share, useLeft ? 0.04 : 0.96, leftWalk || rightWalk ? CURB_HEIGHT : 0),
            Math.atan2(seg.dz, -seg.dx) + (useLeft ? Math.PI : 0), seed + i);
        }
      }
    }
  }

  const nearest = (x: number, z: number, max: number, ways?: Set<RoadData>, driveOnly = false) => {
    const cx = Math.floor(x / CELL_METERS);
    const cz = Math.floor(z / CELL_METERS);
    let best: { seg: StreetSegment; t: number } | undefined;
    let distance = max;
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) {
      for (const seg of cells.get(`${i}:${j}`) ?? []) {
        if (ways && !ways.has(seg.road) || driveOnly && seg.road.kind === 'footway') continue;
        const t = Math.max(0, Math.min(1, ((x - seg.centerA[0]) * seg.dx + (z - seg.centerA[2]) * seg.dz) / seg.length));
        const d = Math.hypot(x - seg.centerA[0] - seg.dx * seg.length * t, z - seg.centerA[2] - seg.dz * seg.length * t);
        if (d < distance) {
          distance = d;
          best = { seg, t };
        }
      }
    }
    return best;
  };

  for (const feature of city.streetFeatures ?? []) {
    const { x, z, id, kind } = feature;
    const ways = roadsByFeature.get(id);
    const match = nearest(x, z, ways ? 2 : 10, ways, kind === 'crossing' || kind === 'signal');
    const heading = match ? Math.atan2(match.seg.dx, match.seg.dz) : 0;
    if (kind === 'crossing') {
      if (!match || feature.marked === false) continue;
      const { seg, t } = match;
      if (seg.road.kind === 'motorway' || seg.road.tunnel) continue;
      const [l, r] = sidewalkWidths(seg.road);
      const width = seg.road.width;
      // A crosswalk centered on an OSM node can straddle two adjacent sections.
      const position = seg.distance + t * seg.length;
      const segments = [seg, ...[-1, 1].flatMap(offset => {
        const longitudinalPoint = at(seg, offset < 0 ? 0 : 1, 0.5);
        const next = nearest(longitudinalPoint[0] + offset * seg.dx * 0.06, longitudinalPoint[2] + offset * seg.dz * 0.06,
          0.22, new Set([seg.road]));
        return next && next.seg !== seg ? [next.seg] : [];
      })];
      for (const part of new Set(segments)) {
        const start = Math.max(0, (position - 1.25 - part.distance) / part.length);
        const end = Math.min(1, (position + 1.25 - part.distance) / part.length);
        if (end <= start) continue;
        for (let stripe = l + 0.2; stripe + 0.38 < width - r - 0.1; stripe += 0.72) {
          strip(paint, part, start, end, stripe / width, (stripe + 0.38) / width, PAINT_OFFSET + 0.003);
        }
      }
    } else if (kind === 'signal' && match) {
      const { seg, t } = match;
      const [, r] = sidewalkWidths(seg.road);
      addProp(kind, at(seg, t, 0.95, r ? CURB_HEIGHT : 0), heading + Math.PI, id);
    } else {
      const onDeck = match && (kind === 'lamp' || kind === 'bollard') &&
        (match.seg.road.kind === 'footway' || Math.hypot(x - at(match.seg, match.t, 0.5)[0], z - at(match.seg, match.t, 0.5)[2]) < match.seg.road.width / 2);
      const y = onDeck ? at(match.seg, match.t, 0.5)[1] : ground?.(x, z) ?? 0;
      addProp(kind, [x, y, z], kind === 'lamp' ? heading + Math.PI / 2 : heading, id);
    }
  }

  for (const prop of deferred) addProp(prop.kind, [prop.x, prop.y, prop.z], prop.yaw, prop.seed);
  for (const park of city.areas) {
    if (park.kind !== 'park' || park.polygon.length < 3) continue;
    const seed = seedFor(park.id);
    let x = 0;
    let z = 0;
    for (const [px, pz] of park.polygon) { x += px; z += pz; }
    x /= park.polygon.length;
    z /= park.polygon.length;
    for (let i = 0; i < Math.min(9, park.polygon.length); i++) {
      const [px, pz] = park.polygon[Math.floor(i * park.polygon.length / Math.min(9, park.polygon.length))];
      const tx = x + (px - x) * 0.55;
      const tz = z + (pz - z) * 0.55;
      if (contains(park.polygon, tx, tz) && !nearest(tx, tz, 8)) addProp('tree', [tx, ground?.(tx, tz) ?? 0, tz], i, seed + i);
    }
  }

  finishBatch(group, paving, materials.paving, 'Sidewalk paving', 3);
  finishBatch(group, curbs, materials.roadStructure, 'Curbstones');
  finishBatch(group, paint, materials.roadLine, 'Lane paint and crossings');
  finishBatch(group, metal, materials.roadStructure, 'Bridge railings');
  group.add(makeStreetFurniture(props, materials.nightUniform));
  return group;
}
