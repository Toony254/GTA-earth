import * as THREE from 'three/webgpu';
import { Clipper64, ClipType, FillRule, PolyTree64, type Path64, type PolyPath64 } from 'clipper2-ts';
import type { LatLon, TerrainGrid } from '../types';
import { GeoProjection } from './GeoProjection';
import { GROUND_GRID } from './RoadSurfaces';

export function readTerrainGrid(value: unknown): TerrainGrid | undefined {
  const grid = value as TerrainGrid | undefined;
  if (!grid || !Number.isInteger(grid.cols) || !Number.isInteger(grid.rows) || grid.cols < 2 || grid.rows < 2 ||
      !Number.isFinite(grid.west) || !Number.isFinite(grid.north) || !Number.isFinite(grid.lonStep) ||
      !Number.isFinite(grid.latStep) || grid.lonStep <= 0 || grid.latStep <= 0 || typeof grid.source !== 'string' ||
      !Array.isArray(grid.heights) || grid.heights.length !== grid.cols * grid.rows || !grid.heights.every(Number.isFinite)) {
    return undefined;
  }
  return grid;
}

export class DistrictTerrain {
  private readonly west: number;
  private readonly north: number;
  private readonly dx: number;
  private readonly dz: number;

  constructor(private readonly grid: TerrainGrid, origin: LatLon) {
    const projection = new GeoProjection(origin);
    [this.west, this.north] = projection.toLocal(grid.north, grid.west);
    const [east, south] = projection.toLocal(grid.north - grid.latStep, grid.west + grid.lonStep);
    this.dx = east - this.west;
    this.dz = south - this.north;
  }

  height = (x: number, z: number): number => {
    const { cols, rows, heights } = this.grid;
    const u = Math.max(0, Math.min(cols - 1, (x - this.west) / this.dx));
    const v = Math.max(0, Math.min(rows - 1, (z - this.north) / this.dz));
    const i = Math.min(cols - 2, Math.floor(u));
    const j = Math.min(rows - 2, Math.floor(v));
    const a = heights[j * cols + i];
    const b = heights[j * cols + i + 1];
    const c = heights[(j + 1) * cols + i];
    const d = heights[(j + 1) * cols + i + 1];
    const s = u - i;
    const t = v - j;
    // Match the diagonal of the terrain mesh, including along shared tile edges.
    return s + t <= 1 ? a + (b - a) * s + (c - a) * t : d + (c - d) * (1 - s) + (b - d) * (1 - t);
  };

  geometry(halfExtent: number, openings: Path64[], parks: Array<Array<[number, number]>> = []): THREE.BufferGeometry {
    const { cols, rows } = this.grid;
    const axis = (start: number, step: number, count: number): number[] => {
      const inner = Array.from({ length: count }, (_, i) => (start + i * step) * GROUND_GRID);
      const edge = halfExtent * GROUND_GRID;
      return [...new Set([-edge, ...inner.map(Math.round).filter(v => v > -edge && v < edge), edge])];
    };
    const xs = axis(this.west, this.dx, cols);
    const zs = axis(this.north, this.dz, rows);
    const width = xs.length - 1;
    const cells = new Map<number, Path64[]>();
    const findCell = (cuts: number[], coordinate: number): number => {
      let lo = 0;
      let hi = cuts.length - 1;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (coordinate < cuts[mid]) hi = mid;
        else lo = mid;
      }
      return lo;
    };
    for (const path of openings) {
      const x = path.map(point => point.x);
      const z = path.map(point => point.y);
      const east = Math.max(...x), west = Math.min(...x), south = Math.max(...z), north = Math.min(...z);
      if (east < xs[0] || west > xs.at(-1)! || south < zs[0] || north > zs.at(-1)!) continue;
      for (let j = findCell(zs, north); j <= findCell(zs, south); ++j) {
        for (let i = findCell(xs, west); i <= findCell(xs, east); ++i) {
          const key = j * width + i;
          const list = cells.get(key);
          if (list) list.push(path);
          else cells.set(key, [path]);
        }
      }
    }
    const positions: number[] = [];
    const indices: number[] = [];
    const vertices = new Map<string, number>();
    const vertex = (x: number, z: number): number => {
      const key = `${x},${z}`;
      const existing = vertices.get(key);
      if (existing !== undefined) return existing;
      const index = positions.length / 3;
      const localX = x / GROUND_GRID;
      const localZ = z / GROUND_GRID;
      positions.push(localX, this.height(localX, localZ), localZ);
      vertices.set(key, index);
      return index;
    };
    const triangulate = (polygon: PolyPath64): void => {
      const ring = (path: Path64) => path.map(p => new THREE.Vector2(p.x, -p.y));
      const outline = ring(polygon.polygon!);
      const holes: THREE.Vector2[][] = [];
      for (let i = 0; i < polygon.count; ++i) {
        const hole = polygon.child(i);
        holes.push(ring(hole.polygon!));
        for (let j = 0; j < hole.count; ++j) triangulate(hole.child(j));
      }
      const faces = THREE.ShapeUtils.triangulateShape(outline, holes);
      const indexes = outline.concat(...holes).map(p => vertex(p.x, -p.y));
      for (const [a, b, c] of faces) indices.push(indexes[a], indexes[b], indexes[c]);
    };
    for (let j = 0; j + 1 < zs.length; ++j) {
      for (let i = 0; i < width; ++i) {
        const a = { x: xs[i], y: zs[j] };
        const b = { x: xs[i], y: zs[j + 1] };
        const c = { x: xs[i + 1], y: zs[j] };
        const d = { x: c.x, y: b.y };
        const clips = cells.get(j * width + i);
        if (!clips) {
          indices.push(vertex(a.x, a.y), vertex(b.x, b.y), vertex(c.x, c.y),
            vertex(c.x, c.y), vertex(b.x, b.y), vertex(d.x, d.y));
          continue;
        }
        // Cut both triangles independently to preserve the raster's slope breaks.
        for (const triangle of [[a, b, c], [c, b, d]]) {
          const tree = new PolyTree64();
          const clipper = new Clipper64();
          clipper.addSubject([triangle]);
          clipper.addClip(clips);
          if (!clipper.execute(ClipType.Difference, FillRule.NonZero, tree)) {
            throw new Error('Unable to cut terrain at road edges');
          }
          for (let k = 0; k < tree.count; ++k) triangulate(tree.child(k));
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (parks.length) {
      const masks = parks.map(polygon => ({
        polygon,
        west: Math.min(...polygon.map(([x]) => x)),
        east: Math.max(...polygon.map(([x]) => x)),
        north: Math.min(...polygon.map(([, z]) => z)),
        south: Math.max(...polygon.map(([, z]) => z)),
      }));
      const isPark = (x: number, z: number): boolean => masks.some(({ polygon, west, east, north, south }) => {
        if (x < west || x > east || z < north || z > south) return false;
        let inside = false;
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
          const [ax, az] = polygon[j];
          const [bx, bz] = polygon[i];
          if ((az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az)) inside = !inside;
        }
        return inside;
      });
      const groundFaces: number[] = [];
      const parkFaces: number[] = [];
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
        const x = (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3;
        const z = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3;
        (isPark(x, z) ? parkFaces : groundFaces).push(a, b, c);
      }
      geometry.setIndex(groundFaces.concat(parkFaces));
      geometry.addGroup(0, groundFaces.length, 0);
      geometry.addGroup(groundFaces.length, parkFaces.length, 1);
    } else {
      geometry.setIndex(indices);
    }
    geometry.computeVertexNormals();
    return geometry;
  }
}
