import type { RoadData } from '../types';

export type RoadPoint = [number, number, number]; // [x, y, z] in local meters

type Point2D = [number, number];
type Neighbor = { node: ProfileNode; distance: number };
type ProfileNode = {
  minLevel: number;
  maxLevel: number;
  neighbors: Neighbor[];
  lower: number;
  upper: number;
};
type BoundedNode<T> = { neighbors: { node: T; distance: number }[]; lower: number; upper: number };
type QueueEntry<T> = { node: T; height: number };

const METERS_PER_LEVEL = 5;
const MAX_LEVEL = 3;
const MAX_HEIGHT = MAX_LEVEL * METERS_PER_LEVEL;
const MAX_GRADE = 0.1;
const SAMPLE_SPACING = 4;
const MAX_SUBDIVISIONS = 1024;

export function roadNodeKey([x, z]: Point2D, osmId?: number): string {
  return osmId === undefined ? `point:${x},${z}` : `osm:${osmId}`;
}

export function inferRoadLevel(road: RoadData): number {
  const layer = road.layer !== undefined && Number.isFinite(road.layer) ? Math.trunc(road.layer) : 0;
  if (layer) return Math.max(-MAX_LEVEL, Math.min(MAX_LEVEL, layer));
  if (road.tunnel) return -1;
  return road.bridge ? 1 : 0;
}

/** Propagate seeded height bounds at the allowed grade. */
function propagateBound<T extends BoundedNode<T>>(nodes: Iterable<T>, bound: 'lower' | 'upper',
  seed: (node: T) => number | undefined): void {
  const sign = bound === 'lower' ? 1 : -1;
  const heap: QueueEntry<T>[] = [];
  const push = (entry: QueueEntry<T>): void => {
    let index = heap.length;
    heap.push(entry);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (heap[parent].height >= entry.height) break;
      heap[index] = heap[parent];
      index = parent;
    }
    heap[index] = entry;
  };

  for (const node of nodes) {
    const height = seed(node);
    if (height === undefined) continue;
    node[bound] = height;
    push({ node, height: sign * height });
  }

  while (heap.length > 0) {
    const { node, height } = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      let index = 0;
      while (index * 2 + 1 < heap.length) {
        let child = index * 2 + 1;
        if (child + 1 < heap.length && heap[child + 1].height > heap[child].height) child++;
        if (heap[child].height <= last.height) break;
        heap[index] = heap[child];
        index = child;
      }
      heap[index] = last;
    }
    if (height !== sign * node[bound]) continue;
    for (const neighbor of node.neighbors) {
      const candidate = height - neighbor.distance * MAX_GRADE;
      if (candidate <= sign * neighbor.node[bound]) continue;
      neighbor.node[bound] = sign * candidate;
      push({ node: neighbor.node, height: candidate });
    }
  }
}

function heightWithinBounds(nominal: number, lower: number, upper: number): number {
  // Nearby junctions can imply incompatible heights. Blend their bounds while
  // keeping the same elevation for every way at each shared node.
  if (lower > upper) return (lower + upper) / 2;
  return Math.max(lower, Math.min(upper, nominal));
}

interface TerrainNode extends BoundedNode<TerrainNode> {
  point: Point2D;
  neighbors: { node: TerrainNode; distance: number; level: number }[];
  minLevel: number;
  maxLevel: number;
  terrain?: number;
  target: number;
  height: number;
}
type TerrainSegment = { a: TerrainNode; b: TerrainNode; level: number };
type Crossing = { high: TerrainSegment; highT: number; low: TerrainSegment; lowT: number };

function findCrossings(segments: TerrainSegment[]): Crossing[] {
  // Index short profile segments so only nearby ways are tested. An intersection
  // links no graph nodes: OSM IDs still decide whether the ways meet.
  const cellSize = 32;
  const grid = new Map<string, TerrainSegment[]>();
  const crossings: Crossing[] = [];
  for (const segment of segments) {
    const { a, b, level } = segment;
    const [ax, az] = a.point;
    const [bx, bz] = b.point;
    const dx = bx - ax;
    const dz = bz - az;
    const checked = new Set<TerrainSegment>();
    for (let x = Math.floor(Math.min(ax, bx) / cellSize); x <= Math.floor(Math.max(ax, bx) / cellSize); x++) {
      for (let z = Math.floor(Math.min(az, bz) / cellSize); z <= Math.floor(Math.max(az, bz) / cellSize); z++) {
        const key = `${x},${z}`;
        const cell = grid.get(key) ?? [];
        for (const other of cell) {
          if (other.level === level || checked.has(other)) continue;
          if (a === other.a || a === other.b || b === other.a || b === other.b) continue;
          checked.add(other);
          const [cx, cz] = other.a.point;
          const ex = other.b.point[0] - cx;
          const ez = other.b.point[1] - cz;
          const det = dx * ez - dz * ex;
          if (Math.abs(det) < 1e-9) continue;
          const t = ((cx - ax) * ez - (cz - az) * ex) / det;
          const u = ((cx - ax) * dz - (cz - az) * dx) / det;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          crossings.push(level > other.level
            ? { high: segment, highT: t, low: other, lowT: u }
            : { high: other, highT: u, low: segment, lowT: t });
        }
        cell.push(segment);
        grid.set(key, cell);
      }
    }
  }
  return crossings;
}

function buildTerrainProfiles(roads: RoadData[], ground: (x: number, z: number) => number): Map<RoadData, RoadPoint[]> {
  const shared = new Map<string, TerrainNode>();
  const nodes: TerrainNode[] = [];
  const segments: TerrainSegment[] = [];
  const newNode = (point: Point2D, level: number): TerrainNode => {
    const node: TerrainNode = {
      point, neighbors: [], minLevel: level, maxLevel: level,
      lower: -Infinity, upper: Infinity, target: 0, height: 0,
    };
    nodes.push(node);
    return node;
  };
  const ways = roads.map(road => {
    const level = inferRoadLevel(road);
    const samples: TerrainNode[] = [];
    const append = (node: TerrainNode): void => {
      const prev = samples.at(-1);
      if (prev && node !== prev) {
        const distance = Math.hypot(node.point[0] - prev.point[0], node.point[1] - prev.point[1]);
        prev.neighbors.push({ node, distance, level });
        node.neighbors.push({ node: prev, distance, level });
        if (distance > 0) segments.push({ a: prev, b: node, level });
      }
      samples.push(node);
    };
    for (const [index, point] of road.points.entries()) {
      if (index > 0) {
        const [ax, az] = road.points[index - 1];
        const dx = point[0] - ax;
        const dz = point[1] - az;
        const subdivisions = Math.min(MAX_SUBDIVISIONS, Math.ceil(Math.hypot(dx, dz) / SAMPLE_SPACING));
        for (let j = 1; j < subdivisions; j++) {
          append(newNode([ax + dx * j / subdivisions, az + dz * j / subdivisions], level));
        }
      }
      const key = roadNodeKey(point, road.nodeIds?.[index]);
      let node = shared.get(key);
      if (node) {
        node.minLevel = Math.min(node.minLevel, level);
        node.maxLevel = Math.max(node.maxLevel, level);
      } else {
        node = newNode(point, level);
        shared.set(key, node);
      }
      append(node);
    }
    return { road, samples };
  });

  const mixed = (node: TerrainNode): boolean => node.minLevel !== node.maxLevel;
  const spanEnd = (node: TerrainNode): boolean => mixed(node) || node.neighbors.length !== 2;
  const datum = (node: TerrainNode): number => node.terrain ??= ground(...node.point);
  const offset = (node: TerrainNode): number => (node.minLevel + node.maxLevel) * METERS_PER_LEVEL / 2;
  for (const node of nodes) {
    if (node.minLevel === 0 || spanEnd(node)) node.target = datum(node) + offset(node);
  }
  // Between boundaries of a bridge or tunnel, interpolate the datum along the
  // entire span, including across consecutive OSM ways. Ignore terrain below
  // bridge decks and over tunnel bores when choosing their nominal heights.
  const assigned = new Set<TerrainNode>();
  for (const start of nodes) {
    if (!spanEnd(start)) continue;
    for (const edge of start.neighbors) {
      if (!edge.level || spanEnd(edge.node) || assigned.has(edge.node)) continue;
      const chain: { node: TerrainNode; distance: number }[] = [];
      let previous = start;
      let current = edge.node;
      let length = edge.distance;
      while (!spanEnd(current)) {
        chain.push({ node: current, distance: length });
        assigned.add(current);
        const next = current.neighbors.find(neighbor => neighbor.node !== previous) ?? current.neighbors[0];
        previous = current;
        current = next.node;
        length += next.distance;
      }
      const from = datum(start);
      const to = datum(current);
      for (const sample of chain) {
        sample.node.target = from + (to - from) * (length ? sample.distance / length : 0) + edge.level * METERS_PER_LEVEL;
      }
    }
  }
  // A closed span has no approaches. Give its whole loop one reference height.
  for (const start of nodes) {
    if (!start.minLevel || spanEnd(start) || assigned.has(start)) continue;
    const target = datum(start) + offset(start);
    const stack = [start];
    assigned.add(start);
    while (stack.length) {
      const node = stack.pop()!;
      node.target = target;
      for (const edge of node.neighbors) {
        if (assigned.has(edge.node)) continue;
        assigned.add(edge.node);
        stack.push(edge.node);
      }
    }
  }

  // Average the grade-limited envelopes to balance cut and fill where the raw
  // terrain is too steep. Then constrain the profile at mixed-level junctions.
  propagateBound(nodes, 'lower', node => node.target);
  propagateBound(nodes, 'upper', node => node.target);
  for (const node of nodes) {
    node.height = (node.lower + node.upper) / 2;
    node.lower = -Infinity;
    node.upper = Infinity;
  }
  propagateBound(nodes, 'lower', node => mixed(node) ? node.target : undefined);
  propagateBound(nodes, 'upper', node => mixed(node) ? node.target : undefined);
  for (const node of nodes) node.height = heightWithinBounds(node.height, node.lower, node.upper);

  const crossings = findCrossings(segments);
  const heightAt = ({ a, b }: TerrainSegment, t: number): number => a.height + (b.height - a.height) * t;
  // Move the structure relative to the solved road beneath or above it. Apply
  // each level in order so stacked crossings can reuse the settled deck heights.
  // Propagating each adjustment along the graph preserves the grade constraint.
  for (let level = -1; level >= -MAX_LEVEL; level--) adjustCrossings(level);
  for (let level = 1; level <= MAX_LEVEL; level++) adjustCrossings(level);
  function adjustCrossings(level: number): void {
    const sign = Math.sign(level);
    const seeds = new Map<TerrainNode, number>();
    for (const { high, highT, low, lowT } of crossings) {
      const moving = high.level > 0 ? high : low;
      if (moving.level !== level) continue;
      const delta = (high.level - low.level) * METERS_PER_LEVEL - (heightAt(high, highT) - heightAt(low, lowT));
      if (delta <= 0) continue;
      for (const node of [moving.a, moving.b]) {
        seeds.set(node, Math.max(seeds.get(node) ?? -Infinity, sign * node.height + delta));
      }
    }
    if (!seeds.size) return;
    const bound = sign > 0 ? 'lower' : 'upper';
    for (const node of nodes) node[bound] = node.height;
    propagateBound(nodes, bound, node => seeds.has(node) ? sign * seeds.get(node)! : undefined);
    for (const node of nodes) node.height = node[bound];
  }

  return new Map(ways.map(({ road, samples }) => [road, samples.map(({ point: [x, z], height }) => [x, height, z])]));
}

export function buildRoadProfiles(roads: RoadData[], ground?: (x: number, z: number) => number): Map<RoadData, RoadPoint[]> {
  if (ground) return buildTerrainProfiles(roads, ground);
  const nodes = new Map<string, ProfileNode>();
  const ways = roads.map((road) => {
    const level = inferRoadLevel(road);
    const wayNodes = road.points.map((point, index) => {
      const key = roadNodeKey(point, road.nodeIds?.[index]);
      let node = nodes.get(key);
      if (node) {
        node.minLevel = Math.min(node.minLevel, level);
        node.maxLevel = Math.max(node.maxLevel, level);
      } else {
        node = { minLevel: level, maxLevel: level, neighbors: [], lower: -MAX_HEIGHT, upper: MAX_HEIGHT };
        nodes.set(key, node);
      }
      return node;
    });
    const lengths: number[] = [];
    for (let index = 1; index < wayNodes.length; index++) {
      const [ax, az] = road.points[index - 1];
      const [bx, bz] = road.points[index];
      const distance = Math.hypot(bx - ax, bz - az);
      lengths.push(distance);
      const a = wayNodes[index - 1];
      const b = wayNodes[index];
      if (a === b) continue;
      a.neighbors.push({ node: b, distance });
      b.neighbors.push({ node: a, distance });
    }
    return { road, level, wayNodes, lengths };
  });

  const junctionHeight = (node: ProfileNode): number | undefined => node.minLevel === node.maxLevel
    ? undefined : (node.minLevel + node.maxLevel) * METERS_PER_LEVEL / 2;
  propagateBound(nodes.values(), 'lower', junctionHeight);
  propagateBound(nodes.values(), 'upper', junctionHeight);

  const profiles = new Map<RoadData, RoadPoint[]>();
  for (const { road, level, wayNodes, lengths } of ways) {
    const points: RoadPoint[] = [];
    const nominal = level * METERS_PER_LEVEL;
    for (let index = 0; index < wayNodes.length; index++) {
      const b = wayNodes[index];
      const [bx, bz] = road.points[index];
      if (index > 0) {
        const a = wayNodes[index - 1];
        const [ax, az] = road.points[index - 1];
        const distance = lengths[index - 1];
        const subdivisions = Math.min(MAX_SUBDIVISIONS, Math.ceil(distance / SAMPLE_SPACING));
        for (let sample = 1; sample < subdivisions; sample++) {
          const t = sample / subdivisions;
          const gradeFromA = distance * t * MAX_GRADE;
          const gradeFromB = distance * (1 - t) * MAX_GRADE;
          const lower = Math.max(a.lower - gradeFromA, b.lower - gradeFromB);
          const upper = Math.min(a.upper + gradeFromA, b.upper + gradeFromB);
          const y = heightWithinBounds(nominal, lower, upper);
          points.push([ax + (bx - ax) * t, y, az + (bz - az) * t]);
        }
      }
      points.push([bx, heightWithinBounds(nominal, b.lower, b.upper), bz]);
    }
    profiles.set(road, points);
  }
  return profiles;
}
