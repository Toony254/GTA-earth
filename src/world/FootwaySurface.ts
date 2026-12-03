import * as THREE from 'three/webgpu';
import { area, Clipper64, ClipType, FillRule, PolyTree64, type Path64, type PolyPath64 } from 'clipper2-ts';
import type { RoadData } from '../types';
import { inferRoadLevel, type RoadPoint } from './RoadElevation';
import { GROUND_GRID, RoadMesh, type RoadSection } from './RoadSurfaces';

const CELL_SIZE = 12 * GROUND_GRID;
const MAX_HEIGHT_DIFFERENCE = 0.65;

function bounds(path: Path64) {
  return { west: Math.min(...path.map(p => p.x)), east: Math.max(...path.map(p => p.x)),
    north: Math.min(...path.map(p => p.y)), south: Math.max(...path.map(p => p.y)) };
}

function cellKeys(path: Path64): string[] {
  const { west, east, north, south } = bounds(path);
  const keys: string[] = [];
  for (let x = Math.floor(west / CELL_SIZE); x <= Math.floor(east / CELL_SIZE); x++) {
    for (let z = Math.floor(north / CELL_SIZE); z <= Math.floor(south / CELL_SIZE); z++) keys.push(`${x}:${z}`);
  }
  return keys;
}

function ring(points: readonly RoadPoint[]): Path64 {
  return points.map(([x, , z]) => ({ x: Math.round(x * GROUND_GRID), y: Math.round(z * GROUND_GRID) }));
}

interface Deck {
  level: number;
  path: Path64;
  start: RoadPoint;
  end: RoadPoint;
}

function center([a, b]: RoadSection): RoadPoint {
  return [(a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2];
}

function heightAt({ start, end }: Deck, x: number, z: number): number {
  const dx = end[0] - start[0], dz = end[2] - start[2];
  const t = ((x - start[0]) * dx + (z - start[2]) * dz) / (dx * dx + dz * dz);
  return start[1] + (end[1] - start[1]) * Math.max(0, Math.min(1, t));
}

export class FootwaySurface {
  private readonly cells = new Map<string, Deck[]>();

  constructor(roads: Map<RoadData, RoadSection[]>) {
    for (const [road, sections] of roads) {
      if (road.kind === 'footway') continue;
      const level = inferRoadLevel(road);
      for (let i = 1; i < sections.length; i++) {
        const [a, b] = sections[i - 1], [d, c] = sections[i];
        const path = ring([a, b, c, d]);
        const signedArea = area(path);
        if (!signedArea) continue;
        if (signedArea < 0) path.reverse();
        const deck = { level, path, start: center([a, b]), end: center([d, c]) };
        for (const key of cellKeys(path)) {
          const cell = this.cells.get(key);
          if (cell) cell.push(deck);
          else this.cells.set(key, [deck]);
        }
      }
    }
  }

  append(mesh: RoadMesh, sections: RoadSection[], level: number): void {
    for (let i = 1; i < sections.length; i++) {
      const [a, b] = sections[i - 1], [d, c] = sections[i];
      const path = ring([a, b, c, d]);
      const nearby = new Set(cellKeys(path).flatMap(key => this.cells.get(key) ?? []));
      const start = center([a, b]), end = center([d, c]);
      const isSameHeight = (deck: Deck, p: RoadPoint) =>
        Math.abs(heightAt(deck, p[0], p[2]) - p[1]) < MAX_HEIGHT_DIFFERENCE;
      const clips = [...nearby].filter(deck => deck.level === level &&
        (isSameHeight(deck, start) || isSameHeight(deck, end))).map(deck => deck.path);
      if (!clips.length || !area(path)) {
        mesh.quad(a, b, c, d);
        continue;
      }
      for (const triangle of [[a, b, c], [a, c, d]] as const) {
        const subject = ring(triangle);
        const det = (triangle[1][0] - triangle[0][0]) * (triangle[2][2] - triangle[0][2]) -
          (triangle[1][2] - triangle[0][2]) * (triangle[2][0] - triangle[0][0]);
        if (Math.abs(det) < 1e-8 || !area(subject)) continue;
        const [p, q, r] = triangle;
        const lift = (v: THREE.Vector2): RoadPoint => {
          const x = v.x / GROUND_GRID, z = -v.y / GROUND_GRID;
          const u = ((x - p[0]) * (r[2] - p[2]) - (z - p[2]) * (r[0] - p[0])) / det;
          const w = ((q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0])) / det;
          return [x, p[1] + u * (q[1] - p[1]) + w * (r[1] - p[1]), z];
        };
        const tree = new PolyTree64();
        const clipper = new Clipper64();
        clipper.addSubject([subject]);
        clipper.addClip(clips);
        if (!clipper.execute(ClipType.Difference, FillRule.NonZero, tree)) {
          mesh.triangle(p, q, r);
          continue;
        }
        const outline = (node: PolyPath64) => node.polygon!.map(v => new THREE.Vector2(v.x, -v.y));
        const emit = (node: PolyPath64): void => {
          const outer = outline(node);
          const holes: THREE.Vector2[][] = [];
          for (let k = 0; k < node.count; k++) {
            const hole = node.child(k);
            holes.push(outline(hole));
            for (let j = 0; j < hole.count; j++) emit(hole.child(j));
          }
          const faces = THREE.ShapeUtils.triangulateShape(outer, holes);
          const points = outer.concat(...holes).map(lift);
          for (const [a, b, c] of faces) mesh.triangle(points[a], points[b], points[c]);
        };
        for (let k = 0; k < tree.count; k++) emit(tree.child(k));
      }
    }
  }
}
