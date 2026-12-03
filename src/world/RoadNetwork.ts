import type { RoadData } from '../types';
import { buildRoadProfiles, roadNodeKey, type RoadPoint } from './RoadElevation';

export interface RoadNode {
  id: number;
  x: number;
  y: number;
  z: number;
  neighbors: number[];
  pedestrianNeighbors: number[];
}

export class RoadNetwork {
  readonly nodes: RoadNode[] = [];
  readonly drivableNodes: RoadNode[] = [];
  readonly pedestrianNodes: RoadNode[] = [];
  private readonly drivableSegments: Array<[RoadPoint, RoadPoint]> = [];

  constructor(roads: RoadData[], profiles = buildRoadProfiles(roads)) {
    const keys = new Map<string, RoadNode>();
    const getOrAdd = (point: [number, number], y: number, osmId?: number): RoadNode => {
      const [x, z] = point;
      const key = roadNodeKey(point, osmId);
      const existing = keys.get(key);
      if (existing) return existing;
      const node: RoadNode = { id: this.nodes.length, x, y, z, neighbors: [], pedestrianNeighbors: [] };
      this.nodes.push(node);
      keys.set(key, node);
      return node;
    };
    const link = (edges: number[], to: RoadNode): void => {
      if (!edges.includes(to.id)) edges.push(to.id);
    };

    for (const road of roads) {
      const profile = profiles.get(road) ?? [];
      const heights = new Map(profile.map(([x, y, z]) => [roadNodeKey([x, z]), y]));
      const canDrive = road.kind !== 'footway';
      const canWalk = road.kind !== 'motorway';
      if (canDrive) {
        for (let i = 1; i < profile.length; i++) {
          const a = profile[i - 1];
          const b = profile[i];
          if (a[0] !== b[0] || a[2] !== b[2]) this.drivableSegments.push([a, b]);
        }
      }
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = getOrAdd(road.points[i], heights.get(roadNodeKey(road.points[i])) ?? 0, road.nodeIds?.[i]);
        const b = getOrAdd(road.points[i + 1], heights.get(roadNodeKey(road.points[i + 1])) ?? 0, road.nodeIds?.[i + 1]);
        if (a === b || (a.x === b.x && a.z === b.z)) continue;
        if (canDrive) {
          link(a.neighbors, b);
          if (!road.oneway) link(b.neighbors, a);
        }
        if (canWalk) {
          link(a.pedestrianNeighbors, b);
          link(b.pedestrianNeighbors, a);
        }
      }
    }
    this.drivableNodes.push(...this.nodes.filter((node) => node.neighbors.length > 0));
    this.pedestrianNodes.push(...this.nodes.filter((node) => node.pedestrianNeighbors.length > 0));
  }

  private randomNode(pool: RoadNode[], nearX?: number, nearZ?: number, minDist = 0, maxDist = 450): RoadNode | null {
    const candidates = nearX === undefined || nearZ === undefined ? pool : pool.filter((node) => {
      const distance = Math.hypot(node.x - nearX, node.z - nearZ);
      return distance >= minDist && distance <= maxDist;
    });
    return candidates[Math.floor(Math.random() * candidates.length)] ?? null;
  }

  getRandomDrivableNode(nearX?: number, nearZ?: number, minDist = 0, maxDist = 450): RoadNode | null {
    return this.randomNode(this.drivableNodes, nearX, nearZ, minDist, maxDist);
  }

  getRandomPedestrianNode(nearX?: number, nearZ?: number, minDist = 0, maxDist = 450): RoadNode | null {
    return this.randomNode(this.pedestrianNodes, nearX, nearZ, minDist, maxDist);
  }

  getNextNeighbor(node: RoadNode, prevId?: number, mode: 'vehicle' | 'pedestrian' = 'vehicle'): RoadNode | null {
    const edges = mode === 'vehicle' ? node.neighbors : node.pedestrianNeighbors;
    const preferred = edges.filter((id) => id !== prevId);
    const candidates = preferred.length > 0 ? preferred : edges;
    return this.nodes[candidates[Math.floor(Math.random() * candidates.length)]] ?? null;
  }

  getNearestDrivablePoint(x: number, z: number, y = 0): { x: number; y: number; z: number } {
    let best = { x, y, z };
    let bestDistanceSq = Infinity;
    for (const [[ax, ay, az], [bx, by, bz]] of this.drivableSegments) {
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz)));
      const point = { x: ax + dx * t, y: ay + dy * t, z: az + dz * t };
      const distanceSq = (point.x - x) ** 2 + (point.y - y) ** 2 + (point.z - z) ** 2;
      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        best = point;
      }
    }
    return best;
  }
}
