import * as THREE from 'three/webgpu';
import { float, mix } from 'three/tsl';
import type { BuildingData, LatLon } from '../types';
import { FACADE_FINISH, FACADE_ROLE, makeFacadeMaterial, UPPER_OPENING, type FacadeUniform } from './FacadeMaterial';

type Point = [number, number];
type XYZ = [number, number, number];
type RGBA = [number, number, number, number];
type Role = typeof FACADE_ROLE[keyof typeof FACADE_ROLE];
type Finish = typeof FACADE_FINISH[keyof typeof FACADE_FINISH];

interface Edge {
  start: Point;
  tangent: Point;
  normal: Point;
  length: number;
  gradeStart: number;
  gradeEnd: number;
  bays: number;
}

interface Elevation {
  edge: Edge;
  color: THREE.Color;
  role: Role;
  primary: boolean;
  seed: number;
  roof: number;
  groundTop: number;
  upperHeight: number;
  upperLevels: number;
}

interface DetailCell {
  x: number;
  z: number;
  elevations: Elevation[];
  mesh?: THREE.Mesh;
}

const SHELL_CELL = 128;
const DETAIL_CELL = 40;
const DETAIL_DISTANCE = 56;
const MAX_DETAIL_CELLS = 6;
const MAX_DETAIL_TRIANGLES = 1600;
const ROLE_BAY_METRES = [3.05, 3.65, 2.85, 5.7, 3.4];
const ROLE_STOREY_METRES = [3.05, 3.3, 3.6, 4.6, 3.35];
const ROLE_GROUND_METRES = [3.15, 3.85, 3.85, 4.3, 3.7];
const NEUTRAL = [0xb8b4a6, 0xc0b19e, 0xa9a9a3, 0xb8a69b, 0x9f9a90];
const MEDITERRANEAN = [0xcdbb9e, 0xd5c7af, 0xc3b8a5, 0xba9a83, 0xd4c4af, 0xcbaf8f];
const BRICK_CITY = [0xae8e7a, 0xa78b80, 0xb5aa99, 0xc1b19d, 0xa49f98];
const MARITIME = [0xa9b0a7, 0xbeb8a7, 0xb2aba2, 0xa0a8ae, 0xb7ada0];
const MODERN = [0x929998, 0xa2adad, 0xb5b1a7, 0x8b989f, 0xa8a6a0];
const INDUSTRIAL = [0x878a83, 0x9c9a8d, 0xa2a399, 0x9d9185, 0x7e8a88];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function idSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

function sample(seed: number, salt: number): number {
  let n = Math.imul(seed ^ salt, 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 0x100000000;
}

function pick(values: readonly number[], seed: number, salt: number): number {
  return values[Math.trunc(sample(seed, salt) * values.length)];
}

function explicitColor(value?: string): THREE.Color | undefined {
  const tag = value?.trim().toLowerCase().replace(/^grey$/, 'gray');
  if (!tag) return;
  if (/^#(?:[\da-f]{3}|[\da-f]{6})$/.test(tag)) return new THREE.Color(tag);
  if (/^[\da-f]{6}$/.test(tag)) return new THREE.Color(`#${tag}`);
  if (Object.hasOwn(THREE.Color.NAMES, tag)) return new THREE.Color(tag);
}

function styleFor(b: BuildingData, origin: LatLon, seed: number) {
  const { residential, retail, office, industrial, civic } = FACADE_ROLE;
  const { plaster, brick, stone, concrete, metal, wood } = FACADE_FINISH;
  const type = b.buildingType?.toLowerCase() ?? '';
  const amenity = b.amenity?.toLowerCase() ?? '';
  const facadeTag = b.facadeMaterial?.toLowerCase() ?? '';
  const roofTag = b.roofMaterial?.toLowerCase() ?? '';
  const mediterranean = origin.lat >= 29 && origin.lat <= 45 && origin.lon >= -11 && origin.lon <= 40;
  const temperate = Math.abs(origin.lat) >= 35 && Math.abs(origin.lat) <= 57;
  const atlantic = temperate && origin.lon >= -100 && origin.lon <= -48;
  const likelyOffice = b.height >= 38 && b.width * b.depth > 420 && sample(seed, 443) > 0.27;
  const role: Role = /industrial|warehouse|hangar|garage|farm_auxiliary|barn|storage|shed|service/.test(type) ? industrial
    : b.shop || b.poiKind === 'shop' || /retail|supermarket|kiosk/.test(type) || /restaurant|cafe|fast_food|pub/.test(amenity) ? retail
    : /office|commercial|hotel/.test(type) || amenity === 'bank' ? office
    : /school|university|civic|church|chapel|cathedral|mosque|temple|hospital|public|government|station/.test(type) ||
      /school|library|hospital|police|place_of_worship|university|townhall/.test(amenity) ? civic
    : (type === '' || type === 'yes') && likelyOffice ? office
    : residential;
  const localPalette = mediterranean ? MEDITERRANEAN : atlantic ? BRICK_CITY : temperate ? MARITIME : NEUTRAL;
  let wall = new THREE.Color(pick(role === office ? MODERN : role === industrial ? INDUSTRIAL : localPalette, seed, 516));
  const material: Finish = /brick/.test(facadeTag) ? brick : /stone|marble|granite/.test(facadeTag) ? stone
    : /metal|steel|aluminium|glass/.test(facadeTag) ? metal : /wood|timber/.test(facadeTag) ? wood
    : /concrete|cement/.test(facadeTag) ? concrete : /plaster|stucco|render/.test(facadeTag) ? plaster
    : role === industrial ? (sample(seed, 551) > 0.33 ? metal : concrete)
    : role === office ? concrete : role === civic ? stone
    : mediterranean ? (sample(seed, 661) > 0.82 ? stone : plaster)
    : sample(seed, 661) > 0.43 ? brick : plaster;
  if (material === brick) wall.lerp(new THREE.Color(pick(BRICK_CITY, seed, 717)), 0.68);
  if (material === wood) wall.lerp(new THREE.Color(0x8d775f), 0.48);
  if (material === stone) wall.lerp(new THREE.Color(0xc7bcaa), 0.36);
  wall = explicitColor(b.facadeColor) ?? wall;
  const tiled = /tile|terracotta/.test(roofTag) || (!roofTag && mediterranean && role === residential &&
    ((b.roofShape !== undefined && b.roofShape !== 'flat') || (b.height < 13 && sample(seed, 731) > 0.21)));
  const roofFinish = tiled ? brick : /slate|stone/.test(roofTag) ? stone : /metal|steel|zinc|copper/.test(roofTag) ? metal : concrete;
  const roofPalette = tiled ? [0x987262, 0xaa7964, 0x926958, 0xa77d6b] : [0x63686a, 0x6d6a65, 0x73706d, 0x666965];
  const roof = explicitColor(b.roofColor) ?? new THREE.Color(pick(roofPalette, seed, 199));
  return { role, material, wall, roof, roofFinish };
}

function makeEdges(polygon: Point[], base: number, grade: ((x: number, z: number) => number) | undefined, role: Role): Edge[] {
  let signedArea = 0;
  const origin = polygon[0];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    signedArea += (a[0] - origin[0]) * (b[1] - origin[1]) - (b[0] - origin[0]) * (a[1] - origin[1]);
  }
  if (!Number.isFinite(signedArea) || Math.abs(signedArea) < 0.01) return [];
  const points = signedArea < 0 ? [...polygon].reverse() : polygon;
  const edges: Edge[] = [];
  for (let i = 0; i < points.length; i++) {
    const start = points[i], end = points[(i + 1) % points.length];
    const dx = end[0] - start[0], dz = end[1] - start[1];
    const length = Math.hypot(dx, dz);
    if (length < 0.025) continue;
    const a = grade?.(start[0], start[1]);
    const b = grade?.(end[0], end[1]);
    edges.push({ start, tangent: [dx / length, dz / length], normal: [dz / length, -dx / length], length,
      gradeStart: a !== undefined && Number.isFinite(a) ? a : base,
      gradeEnd: b !== undefined && Number.isFinite(b) ? b : base,
      bays: Math.max(1, Math.round(length / ROLE_BAY_METRES[role])) });
  }
  return edges;
}

class Batch {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];
  private panels: number[] = [];
  private styles: number[] = [];
  private indices: number[] = [];

  get triangles(): number { return this.indices.length / 3; }

  vertex(p: XYZ, n: XYZ, c: THREE.Color, panel?: RGBA, style?: RGBA): number {
    const vertex = this.positions.length / 3;
    this.positions.push(...p);
    this.normals.push(...n);
    this.colors.push(c.r, c.g, c.b);
    if (panel && style) {
      this.panels.push(...panel);
      this.styles.push(...style);
    }
    return vertex;
  }

  tri(a: number, b: number, c: number): void { this.indices.push(a, b, c); }

  quad(a: number, b: number, c: number, d: number): void { this.indices.push(a, b, c, a, c, d); }

  mesh(material: THREE.Material): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    if (this.panels.length) {
      geometry.setAttribute('facade', new THREE.Float32BufferAttribute(this.panels, 4));
      geometry.setAttribute('architecture', new THREE.Float32BufferAttribute(this.styles, 4));
    }
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();
    return new THREE.Mesh(geometry, material);
  }
}

function edgePoint(e: Edge, u: number, y: number, offset = 0): XYZ {
  return [e.start[0] + e.tangent[0] * u + e.normal[0] * offset, y, e.start[1] + e.tangent[1] * u + e.normal[1] * offset];
}

function gradeAt(edge: Edge, u: number): number {
  return edge.gradeStart + (edge.gradeEnd - edge.gradeStart) * (u / edge.length);
}

// Attach trim as an open-backed box. The wall supplies the hidden sixth face.
function trimBox(batch: Batch, e: Edge, u0: number, u1: number, bottom: number, top: number,
  back: number, front: number, color: THREE.Color): void {
  if (u1 - u0 < 0.025 || batch.triangles + 10 > MAX_DETAIL_TRIANGLES) return;
  const a = edgePoint(e, u0, bottom, front), b = edgePoint(e, u0, top, front);
  const c = edgePoint(e, u1, top, front), d = edgePoint(e, u1, bottom, front);
  const e0 = edgePoint(e, u0, bottom, back), e1 = edgePoint(e, u0, top, back);
  const e2 = edgePoint(e, u1, top, back), e3 = edgePoint(e, u1, bottom, back);
  const face = (a: XYZ, b: XYZ, c: XYZ, d: XYZ, n: XYZ) => batch.quad(
    batch.vertex(a, n, color), batch.vertex(b, n, color), batch.vertex(c, n, color), batch.vertex(d, n, color));
  face(a, b, c, d, [e.normal[0], 0, e.normal[1]]);
  face(b, e1, e2, c, [0, 1, 0]);
  face(e0, a, d, e3, [0, -1, 0]);
  face(e0, e1, b, a, [-e.tangent[0], 0, -e.tangent[1]]);
  face(d, c, e2, e3, [e.tangent[0], 0, e.tangent[1]]);
}

function addDetail(batch: Batch, data: Elevation): void {
  const { edge, role, primary, seed, roof, groundTop, upperHeight, upperLevels } = data;
  const { residential, retail, office, industrial, civic } = FACADE_ROLE;
  const bayWidth = edge.length / edge.bays;
  const stone = data.color.clone().lerp(new THREE.Color(0xc5b9a4), 0.25);
  const dark = data.color.clone().lerp(new THREE.Color(0x424641), 0.66);
  const iron = new THREE.Color(0x424845);
  const box = (u0: number, u1: number, y0: number, y1: number, depth: number, color: THREE.Color, back = -0.014) => {
    if (y1 <= roof && y1 > y0) trimBox(batch, edge, u0, u1, y0, y1, back, depth, color);
  };
  const brickBuilding = role === residential || role === civic;
  if (brickBuilding) {
    box(0.025, edge.length - 0.025, roof - 0.24, roof - 0.075, 0.10, stone);
    if (upperLevels) box(0.025, edge.length - 0.025, groundTop - 0.025, groundTop + 0.095, 0.10, stone);
  }
  if (primary && edge.length >= 2.5 && bayWidth >= 1.6) {
    const center = (Math.floor(edge.bays / 2) + 0.5) * bayWidth;
    const y = gradeAt(edge, center);
    const width = (industrial === role ? 0.80 : 0.43) * bayWidth;
    const [left, right] = [center - width / 2, center + width / 2];
    if (y + 2.55 < Math.min(roof, upperLevels ? groundTop : roof)) {
      box(left - 0.075, left + 0.025, y + 0.03, y + 2.54, 0.09, stone);
      box(right - 0.025, right + 0.075, y + 0.03, y + 2.54, 0.09, stone);
      box(left - 0.075, right + 0.075, y + 2.41, y + 2.54, 0.11, stone);
      if (Math.abs(edge.gradeEnd - edge.gradeStart) / edge.length < 0.16) {
        box(left - 0.10, right + 0.10, y + 0.015, y + 0.095, 0.16, dark);
      }
      if (role === retail) {
        const w = Math.min(width + 0.8, edge.length - 0.18);
        const u0 = clamp(center - w / 2, 0.09, edge.length - w - 0.09);
        box(u0, u0 + w, y + 2.59, y + 2.73, 0.59, dark);
        box(u0, u0 + w, y + 2.52, y + 2.59, 0.60, stone, 0.51);
      } else if (role === civic) {
        box(left - 0.22, right + 0.22, y + 2.54, y + 2.71, 0.24, stone);
      }
    }
  }

  const step = Math.max(1, Math.ceil(edge.bays / 12));
  for (let bay = 0; bay < edge.bays; bay += step) {
    const center = (bay + 0.5) * bayWidth;
    const y = gradeAt(edge, center);
    if (role === retail && primary && bayWidth >= 2.2 && y + 2.95 < Math.min(roof, groundTop)) {
      const pier = bay * bayWidth + 0.03;
      box(pier, pier + 0.11, y + 0.17, y + 2.86, 0.10, dark);
    }
    if (!brickBuilding || bayWidth < 1.6) continue;
    for (let level = 0; level < Math.min(2, upperLevels); level++) {
      const y = groundTop + upperHeight * (level + 0.20);
      const jamb = UPPER_OPENING[role] - 0.034;
      const left = (bay + jamb) * bayWidth, right = (bay + 1 - jamb) * bayWidth;
      box(left, right, y - 0.11, y - 0.025, 0.16, stone);
      if (role === residential && primary && level === 0 && upperHeight >= 2.35 && bayWidth >= 2.55 &&
        sample(seed, 733) > 0.62 && sample(seed, bay + 1711) > 0.44) {
        // Narrow Juliet rail: breaks the flat sill silhouette without covering the pane.
        box(left + 0.03, right - 0.03, y - 0.013, y + 0.032, 0.25, iron, 0.21);
        box(left + 0.03, right - 0.03, y + 0.49, y + 0.535, 0.25, iron, 0.21);
        for (const anchor of [left + 0.06, right - 0.06]) {
          box(anchor - 0.023, anchor + 0.023, y + 0.496, y + 0.529, 0.218, iron);
        }
        for (let bar = 0; bar < 5; bar++) {
          const x = left + 0.085 + bar * (right - left - 0.17) / 4;
          box(x - 0.018, x + 0.018, y + 0.032, y + 0.49, 0.247, iron, 0.211);
        }
      }
    }
  }
  if (role === office && primary && edge.length > 5 && groundTop < roof - 0.27) {
    box(0.08, edge.length - 0.08, groundTop + 0.04, groundTop + 0.20, 0.24, dark);
  }
}

/** Per-city shell batches and a small moving window of street-scale detail. */
export class BuildingVisuals {
  private readonly shellMaterial: THREE.MeshStandardNodeMaterial;
  private readonly detailMaterial: THREE.MeshStandardNodeMaterial;
  private readonly shells = new Map<string, Batch>();
  private readonly cells = new Map<string, DetailCell>();
  private readonly activeCells = new Set<DetailCell>();
  private lastDetailX = Infinity;
  private lastDetailZ = Infinity;
  private origin: LatLon = { lat: 0, lon: 0 };
  private group?: THREE.Group;

  constructor(night: FacadeUniform, wet: FacadeUniform) {
    this.shellMaterial = makeFacadeMaterial(night, wet);
    this.detailMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.05 });
    this.detailMaterial.roughnessNode = mix(float(0.84), float(0.66), wet);
  }

  begin(origin: LatLon): void {
    this.clear();
    this.origin = origin;
  }

  add(extrusion: THREE.ExtrudeGeometry, b: BuildingData, base: number, roof: number,
    streetBase?: (x: number, z: number) => number): void {
    if (b.polygon.length < 3 || !Number.isFinite(base) || !Number.isFinite(roof) || roof <= base) return;
    const seed = idSeed(b.id);
    const style = styleFor(b, this.origin, seed);
    const edges = makeEdges(b.polygon, base, streetBase, style.role);
    if (!edges.length) return;
    const principal = edges.reduce((front, edge) => edge.length > front.length ? edge : front);
    const key = `${Math.floor(b.center[0] / SHELL_CELL)},${Math.floor(b.center[1] / SHELL_CELL)}`;
    let batch = this.shells.get(key);
    if (!batch) this.shells.set(key, batch = new Batch());

    const height = clamp(Number.isFinite(b.height) ? b.height : roof - base, 0.1, roof - base);
    const nominal = ROLE_STOREY_METRES[style.role];
    const levelEstimate = Math.max(1, Math.round(height / nominal));
    const nominalLevels = Number.isFinite(b.levels) && b.levels >= 1 && height / b.levels >= 1.9 && height / b.levels <= 6.5
      ? Math.round(b.levels) : levelEstimate;
    const levels = clamp(nominalLevels, 1, 180);
    const groundHeight = levels > 1 ? clamp(ROLE_GROUND_METRES[style.role], height * 0.75 / levels, height - (levels - 1) * 1.68) : height;
    const groundTop = roof - height + groundHeight;
    const upperHeight = levels > 1 ? (roof - groundTop) / (levels - 1) : Math.max(groundHeight, 0.1);
    const styleSeed = sample(seed, 119);
    for (const edge of edges) {
      const primary = edge === principal;
      const wallStyle: RGBA = [style.role, style.material, styleSeed, primary ? 1 : 0];
      const n: XYZ = [edge.normal[0], 0, edge.normal[1]];
      const corner = (u: number, y: number) => batch.vertex(edgePoint(edge, u, y), n, style.wall,
        [u / edge.length * edge.bays, (y - groundTop) / upperHeight, y - gradeAt(edge, u), edge.bays], wallStyle);
      batch.quad(corner(0, base), corner(0, roof), corner(edge.length, roof), corner(edge.length, base));
      if (edge.length < 2.3 || height < 2.3) continue;
      const midpoint = edgePoint(edge, edge.length / 2, 0);
      const x = Math.floor(midpoint[0] / DETAIL_CELL), z = Math.floor(midpoint[2] / DETAIL_CELL);
      const key = `${x},${z}`;
      let cell = this.cells.get(key);
      if (!cell) this.cells.set(key, cell = { x, z, elevations: [] });
      cell.elevations.push({ edge, color: style.wall, role: style.role, primary, seed, roof, groundTop, upperHeight, upperLevels: levels - 1 });
    }

    // Keep the original cap triangulation, including concavities. Walls follow
    // the same input edges and base/roof planes with edge-local bay coordinates.
    const positions = extrusion.getAttribute('position');
    const normals = extrusion.getAttribute('normal');
    const index = extrusion.index;
    const roofStyle: RGBA = [-1, style.roofFinish, styleSeed, 0];
    for (const group of extrusion.groups) {
      if (group.materialIndex !== 0) continue;
      for (let i = group.start; i < group.start + group.count; i += 3) {
        const capVertex = (j: number) => {
          const k = index ? index.getX(j) : j;
          const x = positions.getX(k), y = positions.getY(k), z = positions.getZ(k);
          const dx = x - principal.start[0], dz = z - principal.start[1];
          return batch.vertex([x, y, z], [normals.getX(k), normals.getY(k), normals.getZ(k)], style.roof,
            [dx * principal.tangent[0] + dz * principal.tangent[1], dx * principal.normal[0] + dz * principal.normal[1], 0, 0], roofStyle);
        };
        batch.tri(capVertex(i), capVertex(i + 1), capVertex(i + 2));
      }
    }
  }

  finish(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'Building façades';
    for (const batch of this.shells.values()) {
      const mesh = batch.mesh(this.shellMaterial);
      mesh.name = 'Façade shell';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.shells.clear();
    for (const cell of this.cells.values()) {
      cell.elevations.sort((a, b) => Number(b.primary) - Number(a.primary) || a.seed - b.seed ||
        a.edge.start[0] - b.edge.start[0] || a.edge.start[1] - b.edge.start[1]);
    }
    this.group = group;
    return group;
  }

  updateDetail(x: number, z: number): void {
    if (!this.group || !Number.isFinite(x) || !Number.isFinite(z) ||
      Math.hypot(x - this.lastDetailX, z - this.lastDetailZ) < 6) return;
    this.lastDetailX = x;
    this.lastDetailZ = z;
    const nearby: Array<{ cell: DetailCell; distance: number }> = [];
    for (let cx = Math.floor((x - DETAIL_DISTANCE) / DETAIL_CELL); cx <= Math.floor((x + DETAIL_DISTANCE) / DETAIL_CELL); cx++) {
      for (let cz = Math.floor((z - DETAIL_DISTANCE) / DETAIL_CELL); cz <= Math.floor((z + DETAIL_DISTANCE) / DETAIL_CELL); cz++) {
        const cell = this.cells.get(`${cx},${cz}`);
        if (!cell) continue;
        const dx = Math.max(cell.x * DETAIL_CELL - x, x - (cell.x + 1) * DETAIL_CELL, 0);
        const dz = Math.max(cell.z * DETAIL_CELL - z, z - (cell.z + 1) * DETAIL_CELL, 0);
        const distance = Math.hypot(dx, dz);
        if (distance <= DETAIL_DISTANCE) nearby.push({ cell, distance });
      }
    }
    nearby.sort((a, b) => a.distance - b.distance || a.cell.x - b.cell.x || a.cell.z - b.cell.z);
    const desired = new Set(nearby.slice(0, MAX_DETAIL_CELLS).map(({ cell }) => cell));
    for (const cell of this.activeCells) {
      if (desired.has(cell)) continue;
      if (cell.mesh) {
        cell.mesh.removeFromParent();
        cell.mesh.geometry.dispose();
        cell.mesh = undefined;
      }
      this.activeCells.delete(cell);
    }
    for (const cell of desired) {
      if (this.activeCells.has(cell)) continue;
      const batch = new Batch();
      for (const elevation of cell.elevations) {
        if (batch.triangles >= MAX_DETAIL_TRIANGLES) break;
        addDetail(batch, elevation);
      }
      if (batch.triangles) {
        cell.mesh = batch.mesh(this.detailMaterial);
        cell.mesh.name = 'Street-level façade trim';
        cell.mesh.receiveShadow = true;
        this.group.add(cell.mesh);
      }
      this.activeCells.add(cell);
    }
  }

  /** Forget the district. The caller owns and disposes the returned group. */
  clear(): void {
    this.shells.clear();
    this.cells.clear();
    this.activeCells.clear();
    this.group = undefined;
    this.lastDetailX = this.lastDetailZ = Infinity;
  }
}
