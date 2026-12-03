import * as THREE from 'three/webgpu';
import { Parts, type Point } from './VehicleMeshParts';

export type RoadVehicleKind = 'sports' | 'sedan' | 'police';
type Section = [z: number, width: number, belt: number];

interface BodyStyle {
  sections: Section[];
  axle: [front: number, rear: number];
  tire: number;
  width: number;
  // Lower body joins and the four corners of the shorter, narrower roof.
  greenhouse: [front: Point, rear: Point, roofFront: Point, roofRear: Point];
}

const STYLES: Record<RoadVehicleKind, BodyStyle> = {
  sports: {
    sections: [[-2.25, 0.73, 0.12], [-2.08, 0.94, 0.24], [-1.54, 1.04, 0.28], [-0.70, 0.97, 0.20],
      [0.60, 0.96, 0.19], [1.39, 1.02, 0.265], [1.94, 0.92, 0.12], [2.25, 0.74, 0.01]],
    axle: [1.37, -1.42], tire: 0.345, width: 0.26,
    greenhouse: [[0.81, 0.18, 0.89], [0.82, 0.25, -1.42], [0.62, 0.61, 0.17], [0.59, 0.57, -0.72]],
  },
  sedan: {
    sections: [[-2.20, 0.77, 0.17], [-2.06, 0.94, 0.22], [-1.38, 0.99, 0.25], [-0.55, 0.96, 0.24],
      [0.65, 0.96, 0.24], [1.38, 0.99, 0.21], [1.97, 0.94, 0.18], [2.20, 0.78, 0.12]],
    axle: [1.33, -1.35], tire: 0.335, width: 0.22,
    greenhouse: [[0.83, 0.23, 0.80], [0.81, 0.23, -1.48], [0.67, 0.76, 0.28], [0.66, 0.73, -0.89]],
  },
  police: {
    sections: [[-2.30, 0.80, 0.19], [-2.13, 0.99, 0.23], [-1.42, 1.01, 0.27], [-0.64, 1, 0.26],
      [0.67, 1, 0.27], [1.44, 1.01, 0.26], [2.13, 0.97, 0.23], [2.30, 0.83, 0.19]],
    axle: [1.43, -1.44], tire: 0.35, width: 0.23,
    greenhouse: [[0.86, 0.25, 0.84], [0.85, 0.25, -1.52], [0.69, 0.78, 0.32], [0.69, 0.76, -1.00]],
  },
};

const RUBBER = 0x22252a;
const TRIM = 0x222a31;
const CHROME = 0xa0aab1;
const LAMP_SURROUND = 0x222831;
const BURNT = new THREE.MeshStandardMaterial({ color: 0x282523, roughness: 0.87 });
const COLORED = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.64 });
const GLASS = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.30, metalness: 0.05 });
const LIGHTS = new THREE.MeshBasicMaterial({ vertexColors: true });
const PAINT = new Map<number, { material: THREE.MeshStandardMaterial; users: number }>();

interface Wheel {
  steering: THREE.Group;
  rolling: THREE.Mesh;
  front: boolean;
}

interface RoadKit {
  paint: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  detail: THREE.BufferGeometry;
  lights: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
  users: number;
}

const KITS = new Map<RoadVehicleKind, RoadKit>();

function mix(a: Point, b: Point, t: number): Point {
  return a.map((n, i) => THREE.MathUtils.lerp(n, b[i], t)) as Point;
}

function reflect(p: Point, side: number): Point {
  return [p[0] * side, p[1], p[2]];
}

function buildKit(kind: RoadVehicleKind, hy: number): RoadKit {
  const style = STYLES[kind];
  const { sections, axle, tire } = style;
  const sports = kind === 'sports';
  const police = kind === 'police';
  const hubY = -hy + tire + 0.012;
  const archR = tire + 0.055;
  const sill = -hy + 0.15;
  const paint = new Parts();
  const trim = new Parts();
  const glass = new Parts();
  const detail = new Parts();
  const lights = new Parts();
  const wheel = new Parts();

  function along(z: number): Section {
    const i = sections.findIndex(section => section[0] >= z - 1e-8);
    if (i <= 0) return sections[i < 0 ? sections.length - 1 : 0];
    const [a, b] = [sections[i - 1], sections[i]];
    const t = (z - a[0]) / (b[0] - a[0]);
    return [z, THREE.MathUtils.lerp(a[1], b[1], t), THREE.MathUtils.lerp(a[2], b[2], t)];
  }

  function rocker(z: number): number {
    const d = Math.min(...axle.map(center => Math.abs(z - center)));
    return d < archR ? Math.max(sill, hubY + Math.sqrt(archR * archR - d * d)) : sill;
  }

  // Five points from each lower rocker to the raised edge of the hood/deck.
  function halfSection(z: number, side: number): Point[] {
    const [, w, belt] = along(z);
    const y = Math.min(rocker(z), belt - 0.058);
    return [[side * w * 0.92, y, z], [side * w, Math.min(belt - 0.052, y + 0.075), z],
      [side * w, belt - 0.05, z], [side * w * 0.90, belt, z], [side * w * 0.74, belt + 0.025, z]];
  }

  const seamZ = police ? [-0.92, 0.89] : [];
  const arches = axle.flatMap(center => Array.from({ length: 13 }, (_, i) => center + archR * Math.cos(i * Math.PI / 12)));
  const stations = [...new Set([...sections.map(([z]) => z), ...arches, ...seamZ])].sort((a, b) => a - b);
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1];
    const b = stations[i];
    const [la, lb, ra, rb] = [halfSection(a, -1), halfSection(b, -1), halfSection(a, 1), halfSection(b, 1)];
    paint.panel([la[4], ra[4], rb[4], lb[4]], [0, 1, 0]);
    trim.panel([la[0], lb[0], rb[0], ra[0]], [0, -1, 0], TRIM);
    const whiteDoor = police && a >= seamZ[0] && b <= seamZ[1];
    for (const [sign, left, right] of [[-1, la, lb], [1, ra, rb]] as const) {
      for (let j = 1; j < left.length; j++) {
        const body = whiteDoor && j < 4 ? trim : paint;
        body.panel([left[j - 1], right[j - 1], right[j], left[j]], [sign, 0, 0], body === trim ? 0xe2e9ee : 0xffffff);
      }
    }
  }

  for (const end of [-1, 1]) {
    const z = sections[end === 1 ? sections.length - 1 : 0][0];
    const left = halfSection(z, -1);
    const right = halfSection(z, 1);
    paint.panel([...left, ...right.reverse()], [0, 0, end]);
  }

  // The greenhouse has body-colored pillars, individual windows and a solid roof.
  const [front, rear, roofFront, roofRear] = style.greenhouse;
  const nose = [-1, 1].map(s => reflect(front, s));
  const back = [-1, 1].map(s => reflect(rear, s));
  const topF = [-1, 1].map(s => reflect(roofFront, s));
  const topR = [-1, 1].map(s => reflect(roofRear, s));
  const roofCenter: Point = [0, roofFront[1] + 0.043, roofFront[2] - 0.07];
  const roofRearCenter: Point = [0, roofRear[1] + 0.033, roofRear[2] + 0.05];
  for (const i of [0, 1]) paint.panel([topF[i], roofCenter, roofRearCenter, topR[i]], [0, 1, 0]);
  paint.panel([topF[0], topF[1], roofCenter], [0, 1, 0]);
  paint.panel([topR[0], topR[1], roofRearCenter], [0, 1, 0]);

  function window(a: Point, b: Point, c: Point, d: Point, out: Point, horizontalInset: number, tint: number): void {
    const bottom = [mix(a, b, horizontalInset), mix(b, a, horizontalInset)];
    const top = [mix(d, c, horizontalInset), mix(c, d, horizontalInset)];
    const corners = [mix(bottom[0], top[0], 0.10), mix(bottom[1], top[1], 0.10),
      mix(top[1], bottom[1], 0.10), mix(top[0], bottom[0], 0.10)];
    // Coplanar frame panels meet under the glass instead of overlapping it.
    const outer = [a, b, c, d];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      paint.panel([outer[i], outer[j], corners[j], corners[i]], out);
    }
    const [p, q, r, s] = corners;
    const glintLeft = mix(s, p, 0.20);
    const glintRight = mix(r, q, 0.31);
    glass.panel([p, q, glintRight, glintLeft], out, tint);
    glass.panel([glintLeft, glintRight, r, s], out, sports ? 0x587d93 : 0x47677d);
  }

  window(nose[0], nose[1], topF[1], topF[0], [0, 0, 1], 0.05, 0x385a70);
  window(back[1], back[0], topR[0], topR[1], [0, 0, -1], 0.07, 0x304c60);
  for (const i of [0, 1]) {
    const out: Point = [i === 0 ? -1 : 1, 0, 0];
    const pillar = sports ? 0.67 : 0.48;
    const lower = mix(nose[i], back[i], pillar);
    const upper = mix(topF[i], topR[i], pillar);
    window(nose[i], lower, upper, topF[i], out, 0.045, 0x2f4e65);
    window(lower, back[i], topR[i], upper, out, sports ? 0.09 : 0.045, 0x2b475c);
  }

  for (const side of [-1, 1]) {
    const frontZ = sections[sections.length - 1][0];
    const backZ = sections[0][0];
    const rearHeight = sports ? 0.07 : 0.09;
    const headY = sports ? -0.037 : 0.065;
    const tailY = sports ? 0.050 : 0.099;
    const lampWidth = sports ? 0.43 : 0.38;
    trim.box([lampWidth + 0.05, 0.123, 0.06], [side * 0.53, headY, frontZ - 0.018], LAMP_SURROUND, side * 0.14);
    lights.box([lampWidth, sports ? 0.045 : 0.068, 0.035], [side * 0.53, headY + 0.014, frontZ + 0.017], 0xf9f3da, side * 0.14);
    lights.box([0.066, 0.027, 0.025], [side * 0.708, headY - 0.027, frontZ + 0.009], 0xdf8d3f);
    trim.box([0.50, rearHeight + 0.056, 0.07], [side * 0.52, tailY, backZ + 0.012], LAMP_SURROUND, -side * 0.09);
    lights.box([0.457, rearHeight, 0.034], [side * 0.52, tailY + 0.008, backZ - 0.025], sports ? 0xf0394c : 0xdc344a, -side * 0.09);
    lights.box([sports ? 0.05 : 0.085, 0.018, 0.016], [side * 0.345, tailY - 0.015, backZ - 0.043], 0xf0c1a5);

    for (const center of axle) {
      for (let i = 0; i < 12; i++) {
        const z1 = center + archR * Math.cos(i * Math.PI / 12);
        const z2 = center + archR * Math.cos((i + 1) * Math.PI / 12);
        const a = halfSection(z1, side)[0];
        const b = halfSection(z2, side)[0];
        // The arch edge follows the body shoulder while exposing the tire sidewall.
        const x1 = a[0] + side * 0.009;
        const x2 = b[0] + side * 0.009;
        const [aa, bb] = [halfSection(z1, side)[1], halfSection(z2, side)[1]];
        detail.panel([[x1, a[1], z1], [x2, b[1], z2],
          [THREE.MathUtils.lerp(x2, bb[0], 0.38), b[1] * 0.62 + bb[1] * 0.38, z2],
          [THREE.MathUtils.lerp(x1, aa[0], 0.38), a[1] * 0.62 + aa[1] * 0.38, z1]], [side, 0, 0], sports ? 0x38424c : TRIM);
      }
    }

    // Mirrors, painted caps, recessed handles, and a lower side molding.
    trim.box([0.13, 0.045, 0.064], [side * 0.897, front[1] + 0.065, front[2] - 0.17], TRIM);
    paint.box([0.18, 0.10, 0.167], [side * 0.976, front[1] + 0.092, front[2] - 0.19], 0xffffff, -side * 0.20);
    detail.box([0.13, 0.062, 0.013], [side * 0.974, front[1] + 0.09, front[2] - 0.274], CHROME, -side * 0.20);
    for (const z of sports ? [-0.40] : [0.15, -0.68]) {
      const [, w, belt] = along(z);
      detail.box([0.026, 0.032, 0.16], [side * w, belt - 0.08, z], police || sports ? TRIM : CHROME);
    }
    const molding = [-0.87, -0.65, 0, 0.62, 0.83].map(z => {
      const [rockerEdge, shoulder] = halfSection(z, side);
      const lower = mix(rockerEdge, shoulder, 0.14);
      const upper = mix(rockerEdge, shoulder, 0.62);
      lower[0] += side * 0.008;
      upper[0] += side * 0.008;
      return [lower, upper];
    });
    for (let i = 1; i < molding.length; i++) {
      const [a, b] = [molding[i - 1], molding[i]];
      detail.panel([a[0], b[0], b[1], a[1]], [side, 0, 0], TRIM);
    }

    if (sports) {
      trim.box([0.085, 0.15, 0.19], [side * 0.63, 0.28, -1.97], TRIM, 0, 0.22);
      detail.box([0.16, 0.051, 0.22], [side * 0.57, -0.232, backZ + 0.027], CHROME);
      detail.box([0.023, 0.12, 0.29], [side * 0.30, -0.245, backZ + 0.067], TRIM);
      detail.box([0.055, 0.012, 0.48], [side * 0.49, 0.206, 1.30], TRIM, side * 0.11, 0.085);
    }

    if (police) {
      detail.box([0.015, 0.12, 0.22], [side * 1.006, 0.054, 0.29], 0x485c72);
      detail.box([0.018, 0.026, 0.14], [side * 1.013, 0.075, 0.29], 0xc8a366);
      trim.box([0.055, 0.27, 0.115], [side * 0.31, -0.118, frontZ + 0.075], TRIM);
    }
  }

  const rearZ = sections[0][0];
  const frontZ = sections[sections.length - 1][0];
  trim.box([sports ? 1.36 : 1.40, 0.115, 0.085], [0, sports ? -0.152 : -0.116, frontZ - 0.005], TRIM);
  trim.box([sports ? 1.58 : 1.40, 0.105, 0.08], [0, sports ? -0.224 : -0.238, rearZ + 0.029], TRIM);
  trim.box([0.40, 0.149, 0.034], [0, -0.091, rearZ - 0.016], LAMP_SURROUND);
  detail.box([0.34, 0.10, 0.016], [0, -0.091, rearZ - 0.037], police ? 0xcbdbe5 : 0xe0d8b8);
  detail.box([0.211, 0.025, 0.01], [0, -0.09, rearZ - 0.047], 0x48515a);

  if (sports) paint.box([1.63, 0.06, 0.24], [0, 0.357, -2.02], 0xf0f0f0, 0, -0.13);
  if (!sports) {
    detail.box([0.48, 0.028, 0.025], [0, -0.084, frontZ + 0.041], CHROME);
    detail.box([0.46, 0.018, 0.022], [0, -0.132, frontZ + 0.041], 0x535d65);
  }
  if (police) {
    trim.box([0.65, 0.056, 0.115], [0, -0.181, frontZ + 0.065], TRIM);
    trim.box([0.92, 0.074, 0.256], [0, 0.796, -0.11], TRIM);
  }

  // The lathed shoulders give the tires a broad tread and a round sidewall.
  const half = style.width / 2;
  const profile = [[tire * 0.72, -half], [tire * 0.91, -half], [tire * 0.985, -half * 0.78],
    [tire, -half * 0.56], [tire, half * 0.56], [tire * 0.985, half * 0.78], [tire * 0.91, half],
    [tire * 0.72, half]].map(([radius, x]) => new THREE.Vector2(radius, x));
  wheel.add(new THREE.LatheGeometry(profile, 18).rotateZ(-Math.PI / 2), RUBBER);
  const rimRadius = tire * (sports ? 0.75 : 0.66);
  function wheelDisc(radius: number, width: number, at: number, color: number): void {
    wheel.add(new THREE.CylinderGeometry(radius, radius, width, 16).rotateZ(-Math.PI / 2).translate(at, 0, 0), color);
  }
  wheelDisc(rimRadius + 0.012, half * 1.98, 0, 0x404852);
  wheelDisc(rimRadius, 0.023, half + 0.016, police ? 0x83919e : 0xc0c8ce);
  wheelDisc(rimRadius * 0.83, 0.022, half + 0.027, 0x3a434b);
  const spokes = police ? 6 : 5;
  for (let i = 0; i < spokes; i++) {
    const turn = i / spokes * Math.PI * 2;
    wheel.add(new THREE.BoxGeometry(0.024, rimRadius * 0.77, sports ? 0.042 : 0.047)
      .translate(half + 0.042, rimRadius * 0.45, 0).rotateX(turn), police ? 0x8797a7 : 0xd3dae0);
  }
  wheelDisc(rimRadius * 0.26, 0.024, half + 0.054, police ? 0xc4ccd4 : 0x727b82);

  return { paint: paint.finish(), trim: trim.finish(), glass: glass.finish(), detail: detail.finish(),
    lights: lights.finish(), wheel: wheel.finish(), users: 0 };
}

function releasePaint(color: number): void {
  const entry = PAINT.get(color)!;
  if (--entry.users === 0) {
    entry.material.dispose();
    PAINT.delete(color);
  }
}

// The meshes belong to an individual vehicle. Their fixed geometry and materials are shared.
export class RoadVehicleVisuals {
  readonly root = new THREE.Group();
  readonly sirenRed?: THREE.Mesh;
  readonly sirenBlue?: THREE.Mesh;
  private readonly wheels: Wheel[] = [];
  private readonly detail: THREE.Mesh;
  private readonly kit: RoadKit;
  private steering = 0;
  private roll = 0;
  private disposed = false;

  constructor(private kind: RoadVehicleKind, private color: number, hx: number, hy: number) {
    const style = STYLES[kind];
    this.kit = KITS.get(kind) ?? buildKit(kind, hy);
    KITS.set(kind, this.kit);
    this.kit.users++;
    const paint = PAINT.get(color) ?? { users: 0, material: new THREE.MeshStandardMaterial({
      color, vertexColors: true, roughness: 0.36, metalness: 0.18,
    }) };
    PAINT.set(color, paint);
    paint.users++;

    this.add(this.kit.paint, paint.material, 'body-paint', true);
    this.add(this.kit.trim, COLORED, 'body-trim');
    this.add(this.kit.glass, GLASS, 'glazing');
    this.add(this.kit.lights, LIGHTS, 'road-lamps');
    this.detail = this.add(this.kit.detail, COLORED, 'body-details');

    for (const [axleIndex, z] of style.axle.entries()) {
      const front = axleIndex === 0;
      for (const side of [-1, 1]) {
        const steering = new THREE.Group();
        steering.name = `${front ? 'front' : 'rear'}-${side < 0 ? 'left' : 'right'}-steering`;
        steering.position.set(side * (hx - style.width / 2 - 0.055), -hy + style.tire + 0.012, z);
        const rolling = new THREE.Mesh(this.kit.wheel, COLORED);
        rolling.name = 'rolling-wheel';
        rolling.rotation.order = 'XYZ';
        // Rotating the left rim keeps its detailed face pointed outboard.
        rolling.rotation.y = side < 0 ? Math.PI : 0;
        rolling.castShadow = true;
        steering.add(rolling);
        this.root.add(steering);
        this.wheels.push({ steering, rolling, front });
      }
    }

    if (kind === 'police') {
      this.sirenRed = this.makeSiren(-1, 0xee2f48);
      this.sirenBlue = this.makeSiren(1, 0x427fff);
    }
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, name: string, castsShadow = false): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = castsShadow;
    this.root.add(mesh);
    return mesh;
  }

  private makeSiren(side: number, color: number): THREE.Mesh {
    const parts = new Parts();
    parts.box([0.408, 0.096, 0.208], [side * 0.235, 0.867, -0.11], color);
    parts.box([0.295, 0.018, 0.01], [side * 0.235, 0.882, -0.22], side < 0 ? 0xff939a : 0x94c4ff);
    return this.add(parts.finish(), LIGHTS, side < 0 ? 'red-siren' : 'blue-siren');
  }

  updateWheels(speed: number, steer: number, dt: number): void {
    this.steering = THREE.MathUtils.damp(this.steering, -steer * 0.43, 13, dt);
    this.roll = (this.roll + speed * dt / STYLES[this.kind].tire) % (2 * Math.PI);
    for (const wheel of this.wheels) {
      wheel.steering.rotation.y = wheel.front ? this.steering : 0;
      wheel.rolling.rotation.x = this.roll;
    }
  }

  setDistance(distance: number): void {
    // Hysteresis keeps close-up trim stable at the transition distance.
    if (distance > 90) this.detail.visible = false;
    else if (distance < 75) this.detail.visible = true;
  }

  darken(): void {
    for (const child of this.root.children) {
      if (child instanceof THREE.Mesh && child.material !== LIGHTS) child.material = BURNT;
    }
    for (const { rolling } of this.wheels) rolling.material = BURNT;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    releasePaint(this.color);
    this.sirenRed?.geometry.dispose();
    this.sirenBlue?.geometry.dispose();
    if (--this.kit.users === 0) {
      const { paint, trim, glass, detail, lights, wheel } = this.kit;
      [paint, trim, glass, detail, lights, wheel].forEach(geometry => geometry.dispose());
      KITS.delete(this.kind);
    }
  }
}
