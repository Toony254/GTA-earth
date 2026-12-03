import type { RoadData } from '../types';

export interface RoadNode {
  id: number;
  x: number;
  z: number;
  neighbors: number[];
}

export class RoadNetwork {
  readonly nodes: RoadNode[] = [];
  readonly drivableNodes: RoadNode[] = [];
  readonly pedestrianNodes: RoadNode[] = [];

  constructor(roads: RoadData[]) {
    const grid = new Map<string, number>();

    const getOrAdd = (x: number, z: number): number => {
      const gx = Math.round(x / 6);
      const gz = Math.round(z / 6);
      const key = `${gx},${gz}`;
      const existing = grid.get(key);
      if (existing !== undefined) return existing;
      const id = this.nodes.length;
      this.nodes.push({ id, x, z, neighbors: [] });
      grid.set(key, id);
      return id;
    };

    for (const road of roads) {
      const isFootway = road.kind === 'footway';
      for (let i = 0; i < road.points.length - 1; i++) {
        const [x1, z1] = road.points[i];
        const [x2, z2] = road.points[i + 1];
        const dist = Math.hypot(x2 - x1, z2 - z1);
        if (dist < 2) continue;

        const a = getOrAdd(x1, z1);
        const b = getOrAdd(x2, z2);
        if (a === b) continue;

        if (!this.nodes[a].neighbors.includes(b)) this.nodes[a].neighbors.push(b);
        if (!road.oneway && !this.nodes[b].neighbors.includes(a)) {
          this.nodes[b].neighbors.push(a);
        }

        if (!isFootway) {
          this.drivableNodes.push(this.nodes[a]);
        }
        this.pedestrianNodes.push(this.nodes[a]);
      }
    }
  }

  getRandomDrivableNode(nearX?: number, nearZ?: number, minDist = 0, maxDist = 450): RoadNode | null {
    const pool = this.drivableNodes.length > 0 ? this.drivableNodes : this.nodes;
    if (pool.length === 0) return null;

    if (nearX === undefined || nearZ === undefined) {
      return pool[Math.floor(Math.random() * pool.length)];
    }

    for (let tries = 0; tries < 24; tries++) {
      const candidate = pool[Math.floor(Math.random() * pool.length)];
      const d = Math.hypot(candidate.x - nearX, candidate.z - nearZ);
      if (d >= minDist && d <= maxDist) return candidate;
    }
    return pool[Math.floor(Math.random() * pool.length)];
  }

  getNextNeighbor(node: RoadNode, prevId?: number): RoadNode | null {
    if (node.neighbors.length === 0) return null;
    const filtered = node.neighbors.filter((id) => id !== prevId);
    const list = filtered.length > 0 ? filtered : node.neighbors;
    const nextId = list[Math.floor(Math.random() * list.length)];
    return this.nodes[nextId] ?? null;
  }

  getNearestDrivablePoint(x: number, z: number): { x: number; z: number } {
    const pool = this.drivableNodes.length > 0 ? this.drivableNodes : this.nodes;
    if (pool.length === 0) return { x: 0, z: 0 };
    let best = pool[0];
    let bestDist = Infinity;
    for (let i = 0; i < pool.length; i += Math.max(1, Math.floor(pool.length / 80))) {
      const n = pool[i];
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = n;
      }
    }
    return { x: best.x, z: best.z };
  }
}
