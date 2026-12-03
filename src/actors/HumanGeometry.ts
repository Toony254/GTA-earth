import * as THREE from 'three/webgpu';

export type HumanRole = 'civilian' | 'police' | 'player';

// Bind-pose landmarks in meters. The model faces +Z.
export const HIP = 0.925;
export const KNEE = 0.505;
export const ANKLE = 0.105;
export const SHOULDER = 1.405;
export const ELBOW = 1.118;
export const WRIST = 0.888;
export const NECK = 1.488;
export const SPINE = 1.047;
export const LEG_X = 0.098;
export const ARM_X = 0.212;

export const enum Joint {
  Hips, Spine, Head,
  LeftShoulder, LeftElbow, LeftWrist, RightShoulder, RightElbow, RightWrist,
  LeftHip, LeftKnee, LeftAnkle, RightHip, RightKnee, RightAnkle,
}

type Outfit = 'tee' | 'jacket' | 'sweater' | 'overshirt' | 'coat' | 'tank' | 'uniform';
type Hair = 'crop' | 'part' | 'curls' | 'bob' | 'bun' | 'shaved';
type Wardrobe = {
  outfit: Outfit;
  hair: Hair;
  skin: number;
  hairColor: number;
  top: number;
  layer: number;
  pants: number;
  shoes: number;
  glasses?: boolean;
  beard?: boolean;
};

const civilianWardrobe: readonly Wardrobe[] = [
  { outfit: 'jacket', hair: 'part', skin: 0xc48b64, hairColor: 0x302420, top: 0x3f5b66, layer: 0xe5d8bc, pants: 0x343b44, shoes: 0x4b3428 },
  { outfit: 'tank', hair: 'bun', skin: 0x9b6749, hairColor: 0x271e21, top: 0xad493c, layer: 0x7b3932, pants: 0x414845, shoes: 0xccc5b4 },
  { outfit: 'overshirt', hair: 'crop', skin: 0x6f4837, hairColor: 0x271f1e, top: 0xc28c4c, layer: 0xc7bca8, pants: 0x293b51, shoes: 0x302f32, beard: true },
  { outfit: 'sweater', hair: 'bob', skin: 0xe6b193, hairColor: 0x553326, top: 0x756280, layer: 0xc9b5c9, pants: 0x44444d, shoes: 0x4f3842, glasses: true },
  { outfit: 'tee', hair: 'shaved', skin: 0xb77951, hairColor: 0x392c26, top: 0x53684b, layer: 0xd3d2af, pants: 0x796b55, shoes: 0xbab5aa },
  { outfit: 'coat', hair: 'part', skin: 0xe3ae89, hairColor: 0x785233, top: 0xb48765, layer: 0x4e322f, pants: 0x2d4148, shoes: 0x46352f },
  { outfit: 'tee', hair: 'curls', skin: 0x51352b, hairColor: 0x211d21, top: 0x547f93, layer: 0xd8dbe0, pants: 0x41454e, shoes: 0xcac4b4 },
  { outfit: 'jacket', hair: 'bob', skin: 0xa87256, hairColor: 0x2c2527, top: 0x636f4b, layer: 0xa67461, pants: 0x817761, shoes: 0x3c3130 },
  { outfit: 'overshirt', hair: 'bun', skin: 0xc18b6b, hairColor: 0x342523, top: 0x814e50, layer: 0xc3aa89, pants: 0x344455, shoes: 0xddd4c1, glasses: true },
  { outfit: 'sweater', hair: 'crop', skin: 0xc99677, hairColor: 0x72503c, top: 0x9b754a, layer: 0x9b754a, pants: 0x4e4f4d, shoes: 0x453632, beard: true },
  { outfit: 'coat', hair: 'curls', skin: 0x80533e, hairColor: 0x301d1b, top: 0x575e67, layer: 0x9d5743, pants: 0x3b3f43, shoes: 0x393435 },
  { outfit: 'tank', hair: 'part', skin: 0xe3af8e, hairColor: 0x8b5640, top: 0x6e8b80, layer: 0x4b6e62, pants: 0x585e64, shoes: 0xd4c9b5 },
  { outfit: 'tee', hair: 'crop', skin: 0x905a41, hairColor: 0x282323, top: 0xc69d67, layer: 0x633e31, pants: 0x3c584e, shoes: 0x514032 },
  { outfit: 'jacket', hair: 'curls', skin: 0x704a35, hairColor: 0x26201e, top: 0x77535c, layer: 0xafa9a0, pants: 0x434c5a, shoes: 0x5b4d4b },
  { outfit: 'tee', hair: 'bob', skin: 0xd9a177, hairColor: 0x614231, top: 0xd2c7b0, layer: 0x857161, pants: 0x4b6271, shoes: 0xc6bcb3 },
  { outfit: 'overshirt', hair: 'shaved', skin: 0xd8a487, hairColor: 0x524037, top: 0x526f66, layer: 0xccc6ac, pants: 0x535351, shoes: 0x403b36, glasses: true },
];
const policeWardrobe: readonly Wardrobe[] = [
  { outfit: 'uniform', hair: 'crop', skin: 0xd5a07c, hairColor: 0x493427, top: 0x293f5a, layer: 0x7293a2, pants: 0x253041, shoes: 0x24262b },
  { outfit: 'uniform', hair: 'shaved', skin: 0x805238, hairColor: 0x292222, top: 0x304867, layer: 0x7994a5, pants: 0x293648, shoes: 0x24262b },
  { outfit: 'uniform', hair: 'bun', skin: 0xb88769, hairColor: 0x302421, top: 0x2b425e, layer: 0x7994a5, pants: 0x263243, shoes: 0x24262b },
];
const playerWardrobe: readonly Wardrobe[] = [
  { outfit: 'jacket', hair: 'part', skin: 0xb9835e, hairColor: 0x292324, top: 0x247875, layer: 0xe4d8be, pants: 0x30404e, shoes: 0x51433b, glasses: true },
];

const wardrobes = { civilian: civilianWardrobe, police: policeWardrobe, player: playerWardrobe };
const cache = new Map<string, THREE.BufferGeometry>();

export function outfitVariant(role: HumanRole, seed: number): number {
  return (seed >>> 0) % wardrobes[role].length;
}

// Rings describe tailored silhouettes. Optional ring weights form seamless joints.
type Ring = [y: number, rx: number, rz: number, z?: number, blend?: number, x?: number];
type Center = [x: number, y: number, z: number];
type Size = [x: number, y: number, z: number];

class Surface {
  private positions: number[] = [];
  private colors: number[] = [];
  private joints: number[] = [];
  private weights: number[] = [];
  private indices: number[] = [];
  private readonly color = new THREE.Color();

  constructor(readonly near: boolean) {}

  private vertex(x: number, y: number, z: number, joint: Joint, other: Joint, blend: number, shade: number): void {
    this.positions.push(x, y, z);
    this.colors.push(this.color.r * shade, this.color.g * shade, this.color.b * shade);
    this.joints.push(joint, other, 0, 0);
    this.weights.push(1 - blend, blend, 0, 0);
  }

  rings(x: number, rings: readonly Ring[], color: number, joint: Joint, sides: number, other = joint): void {
    const start = this.positions.length / 3;
    this.color.setHex(color);
    for (const [y, rx, rz, z = 0, blend = 0, offsetX = 0] of rings) {
      for (let side = 0; side < sides; side++) {
        const theta = side / sides * Math.PI * 2;
        const c = Math.cos(theta);
        this.vertex(x + offsetX + Math.sin(theta) * rx, y, z + c * rz, joint, other, blend, 0.84 + 0.16 * (0.5 + c * 0.5));
      }
    }
    for (let ring = 0; ring < rings.length - 1; ring++) {
      for (let side = 0; side < sides; side++) {
        const a = start + ring * sides + side;
        const b = start + ring * sides + (side + 1) % sides;
        this.indices.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
    const end = start + (rings.length - 1) * sides;
    const [bottomY, , , bottomZ = 0, bottomBlend = 0, bottomX = 0] = rings[0];
    const [topY, , , topZ = 0, topBlend = 0, topX = 0] = rings[rings.length - 1];
    const cap = this.positions.length / 3;
    this.vertex(x + bottomX, bottomY, bottomZ, joint, other, bottomBlend, 0.81);
    this.vertex(x + topX, topY, topZ, joint, other, topBlend, 1);
    for (let side = 0; side < sides; side++) {
      const next = (side + 1) % sides;
      this.indices.push(cap, start + next, start + side, cap + 1, end + side, end + next);
    }
  }

  oval(joint: Joint, color: number, center: Center, size: Size, roll = 0, sides = this.near ? 8 : 6): void {
    const start = this.positions.length / 3;
    const [x, y, z] = center;
    const [rx, ry, rz] = size;
    const cos = Math.cos(roll), sin = Math.sin(roll);
    const latitudes = this.near ? 4 : 3;
    this.color.setHex(color);
    this.vertex(x + ry * sin, y - ry * cos, z, joint, joint, 0, 0.78);
    for (let ring = 1; ring < latitudes; ring++) {
      const latitude = (ring / latitudes - 0.5) * Math.PI;
      const dy = Math.sin(latitude) * ry;
      for (let side = 0; side < sides; side++) {
        const theta = side / sides * 2 * Math.PI;
        const dx = Math.sin(theta) * Math.cos(latitude) * rx;
        const dz = Math.cos(theta) * Math.cos(latitude) * rz;
        this.vertex(x + dx * cos - dy * sin, y + dx * sin + dy * cos, z + dz, joint, joint, 0, 0.92 + Math.sin(latitude) * 0.08);
      }
    }
    const end = start + 1 + (latitudes - 1) * sides;
    this.vertex(x - ry * sin, y + ry * cos, z, joint, joint, 0, 1);
    for (let side = 0; side < sides; side++) {
      const next = (side + 1) % sides;
      this.indices.push(start, start + 1 + next, start + 1 + side, end, end - sides + side, end - sides + next);
      for (let ring = 0; ring < latitudes - 2; ring++) {
        const a = start + 1 + ring * sides + side;
        const b = start + 1 + ring * sides + next;
        this.indices.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
  }

  // Flat sewn details have their own color and stay on the same joint as the garment.
  patch(joint: Joint, color: number, points: readonly Center[]): void {
    const start = this.positions.length / 3;
    this.color.setHex(color);
    for (const [x, y, z] of points) this.vertex(x, y, z, joint, joint, 0, 1);
    for (let i = 1; i < points.length - 1; i++) this.indices.push(start, start + i, start + i + 1);
  }

  finish(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.joints, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.weights, 4));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    return geometry;
  }
}

function tone(color: number, multiplier: number): number {
  return new THREE.Color(color).multiplyScalar(multiplier).getHex();
}

function body(mesh: Surface, w: Wardrobe): void {
  const near = mesh.near;
  const broad = ['jacket', 'coat', 'uniform'].includes(w.outfit);
  const short = w.outfit === 'tee' || w.outfit === 'tank';
  const coat = w.outfit === 'coat';
  const open = w.outfit === 'jacket' || w.outfit === 'overshirt' || coat;
  const sides = near ? 12 : 8;
  const edge = tone(w.top, 0.72);
  const welt = tone(w.top, 1.27);

  mesh.rings(0, [
    [0.781, 0.038, 0.053], [0.813, 0.105, 0.092], [0.862, 0.161, 0.107],
    [0.915, 0.182, 0.12], [1.038, 0.151, 0.107],
  ], w.pants, Joint.Hips, sides);
  const hem = coat ? 0.855 : short ? 1.016 : 0.981;
  mesh.rings(0, [
    [hem, coat ? 0.211 : 0.175, 0.118], [hem + 0.044, coat ? 0.197 : 0.178, 0.117],
    [1.089, 0.158, 0.113], [1.237, broad ? 0.192 : 0.178, 0.123, -0.004],
    [1.362, broad ? 0.21 : 0.196, 0.119, -0.007], [1.422, broad ? 0.204 : 0.187, 0.099, -0.009],
    [1.465, 0.102, 0.075, -0.012], [1.472, 0.071, 0.067, -0.007],
  ], w.top, Joint.Spine, sides);
  mesh.rings(0, [[1.436, 0.063, 0.063, -0.008], [1.490, 0.061, 0.061], [1.535, 0.068, 0.064, 0.012]], w.skin, Joint.Head, sides);

  if (open || w.outfit === 'uniform') {
    // Follow the curved chest with short panels so the shirt stays outside the jacket.
    const opening: Array<[y: number, width: number, centerZ: number, edgeZ: number]> = [
      [hem + 0.012, 0.025, 0.121, 0.12], [1.089, 0.028, 0.116, 0.114],
      [1.237, 0.037, 0.123, 0.12], [1.362, 0.059, 0.116, 0.107],
      [1.422, 0.061, 0.094, 0.086], [1.46, 0.059, 0.074, 0.064],
    ];
    const color = open ? w.layer : edge;
    for (let i = 1; i < opening.length; i++) {
      const [y0, width0, z0, edge0] = opening[i - 1];
      const [y1, width1, z1, edge1] = opening[i];
      mesh.patch(Joint.Spine, color, [[-width0, y0, edge0], [0, y0, z0], [0, y1, z1], [-width1, y1, edge1]]);
      mesh.patch(Joint.Spine, color, [[0, y0, z0], [width0, y0, edge0], [width1, y1, edge1], [0, y1, z1]]);
    }
  }
  if (w.outfit === 'uniform') {
    mesh.rings(0, [[0.963, 0.175, 0.118], [0.997, 0.172, 0.119]], 0x22262d, Joint.Hips, sides);
    mesh.patch(Joint.Spine, w.layer, [[0.085, 1.328, 0.108], [0.117, 1.343, 0.108], [0.109, 1.372, 0.107], [0.082, 1.372, 0.108], [0.073, 1.344, 0.11]]);
  } else if (w.outfit === 'sweater') {
    mesh.oval(Joint.Spine, edge, [0, 1.404, -0.075], [0.116, 0.082, 0.089]);
  }
  if (!near) return;

  if (open || w.outfit === 'uniform') {
    for (const s of [-1, 1]) {
      // Angled collar and pocket welts taper into the front of the cloth.
      const collar: Center[] = [[s * 0.031, 1.397, 0.108], [s * 0.067, 1.464, 0.074], [s * 0.131, 1.428, 0.084], [s * 0.095, 1.379, 0.106]];
      mesh.patch(Joint.Spine, welt, s > 0 ? collar.reverse() : collar);
      const pocket: Center[] = [[s * 0.077, 1.135, 0.111], [s * 0.133, 1.178, 0.092], [s * 0.138, 1.191, 0.092], [s * 0.081, 1.149, 0.113]];
      mesh.patch(Joint.Spine, edge, s < 0 ? pocket.reverse() : pocket);
    }
    if (w.outfit === 'jacket') {
      mesh.patch(Joint.Spine, 0x918b80, [[-0.005, hem + 0.011, 0.124], [0.005, hem + 0.011, 0.124], [0.005, 1.274, 0.13], [-0.005, 1.274, 0.13]]);
    }
  } else {
    mesh.rings(0, [[1.462, 0.081, 0.075, -0.007], [1.474, 0.073, 0.068, -0.006]], edge, Joint.Spine, 10);
    mesh.patch(Joint.Spine, welt, [[-0.127, 1.297, 0.094], [-0.073, 1.297, 0.114], [-0.073, 1.36, 0.109], [-0.127, 1.36, 0.094]]);
  }
  if (w.outfit === 'uniform') {
    mesh.patch(Joint.Hips, 0x8e999e, [[-0.022, 0.969, 0.124], [0.026, 0.969, 0.124], [0.026, 0.992, 0.124], [-0.022, 0.992, 0.124]]);
  }
}

function head(mesh: Surface, w: Wardrobe): void {
  const j = Joint.Head;
  const near = mesh.near;
  const skinShadow = tone(w.skin, 0.76);
  const sides = near ? 16 : 8;
  mesh.rings(0, [
    [1.518, 0.043, 0.052, 0.022], [1.547, 0.073, 0.076, 0.009],
    [1.596, 0.086, 0.088, 0.001], [1.641, 0.09, 0.091, -0.002],
    [1.693, 0.088, 0.089, -0.007], [1.733, 0.075, 0.073, -0.009],
    [1.752, 0.036, 0.046, -0.007],
  ], w.skin, j, sides);
  // Nose, muzzle and ears read in profile even when the face is simplified.
  mesh.oval(j, tone(w.skin, 1.07), [0, 1.617, 0.09], [0.016, 0.029, 0.023]);
  for (const s of [-1, 1]) {
    mesh.oval(j, w.skin, [s * 0.087, 1.613, -0.009], [0.015, 0.027, 0.016], s * 0.22);
    if (near) mesh.oval(j, skinShadow, [s * 0.092, 1.612, 0.002], [0.007, 0.015, 0.006], s * 0.22, 6);
  }
  if (near) {
    for (const s of [-1, 1]) {
      mesh.oval(j, skinShadow, [s * 0.036, 1.642, 0.0785], [0.023, 0.011, 0.011], s * 0.15);
      if (w.glasses) {
        mesh.oval(j, 0x2d2828, [s * 0.038, 1.642, 0.086], [0.028, 0.016, 0.013], s * 0.08);
        mesh.oval(j, 0x41545b, [s * 0.037, 1.643, 0.093], [0.022, 0.011, 0.008], s * 0.08);
      } else {
        mesh.oval(j, 0xdbc8b8, [s * 0.037, 1.642, 0.085], [0.017, 0.0055, 0.007], s * 0.08);
        mesh.oval(j, 0x3a2828, [s * 0.035, 1.642, 0.091], [0.0055, 0.006, 0.0038], 0, 6);
        mesh.oval(j, w.hairColor, [s * 0.037, 1.657, 0.084], [0.02, 0.0033, 0.0047], s * 0.14, 6);
      }
    }
    if (w.glasses) mesh.oval(j, 0x2d2828, [0, 1.646, 0.092], [0.018, 0.003, 0.004], 0, 6);
    mesh.oval(j, tone(w.skin, 1.04), [0, 1.576, 0.083], [0.024, 0.012, 0.007]);
    mesh.oval(j, tone(w.skin, 0.5), [0, 1.578, 0.0895], [0.023, 0.0025, 0.003], 0, 8);
    if (w.beard) mesh.oval(j, tone(w.hairColor, 1.35), [0, 1.545, 0.077], [0.045, 0.02, 0.024]);
  }

  const hair = w.hair;
  const volume = hair === 'curls' ? 0.019 : hair === 'crop' ? 0.007 : hair === 'shaved' ? 0 : 0.013;
  // Hair cap follows a low nape and an elevated natural hairline across the forehead.
  const hairSides = near ? 16 : 10;
  const hairline: Center[] = [];
  const crown: Center[] = [];
  for (let i = 0; i < hairSides; i++) {
    const angle = i / hairSides * Math.PI * 2;
    const c = Math.cos(angle), s = Math.sin(angle);
    const y = 1.626 + Math.max(c, 0) * 0.055 + (hair === 'bob' ? Math.min(c, 0) * 0.082 : Math.min(c, 0) * 0.044);
    const width = hair === 'bob' ? 0.103 : 0.094 + volume * 0.3;
    hairline.push([s * width, y, c * (0.093 + volume * 0.18) - 0.006]);
    crown.push([s * (0.082 + volume * 0.57), 1.736 + volume * 0.45, c * (0.084 + volume * 0.35) - 0.006]);
  }
  const top: Center = [hair === 'part' ? 0.014 : 0, 1.756 + volume, -0.013];
  for (let i = 0; i < hairSides; i++) {
    const n = (i + 1) % hairSides;
    const color = hair === 'shaved' ? tone(w.skin, 0.61) : tone(w.hairColor, i % 3 === 0 ? 1.16 : 1);
    mesh.patch(j, color, [hairline[i], hairline[n], crown[n], crown[i]]);
    mesh.patch(j, color, [crown[i], crown[n], top]);
  }
  if (w.outfit === 'uniform') {
    mesh.rings(0, [[1.704, 0.104, 0.106, -0.006], [1.713, 0.106, 0.107, -0.004], [1.765, 0.111, 0.108, -0.006], [1.785, 0.086, 0.085, -0.006]], 0x263141, j, sides);
    mesh.oval(j, 0x202630, [0, 1.707, 0.091], [0.095, 0.015, 0.073]);
    if (near) mesh.oval(j, 0xac9b6f, [0, 1.743, 0.102], [0.018, 0.017, 0.005], 0, 6);
  } else if (hair === 'bun') {
    mesh.oval(j, w.hairColor, [0, 1.735, -0.099], [0.045, 0.04, 0.038]);
  } else if (hair === 'part') {
    mesh.oval(j, tone(w.hairColor, 1.13), [0.028, 1.718, 0.042], [0.07, 0.037, 0.06], -0.27);
  } else if (hair === 'curls') {
    for (let i = 0; i < (near ? 8 : 5); i++) {
      const a = 2 * Math.PI * i / (near ? 8 : 5);
      mesh.oval(j, tone(w.hairColor, i % 2 ? 1.18 : 1), [0.067 * Math.sin(a), 1.728 + 0.008 * Math.sin(i * 2), -0.013 + 0.063 * Math.cos(a)], [0.035, 0.035, 0.035], a, 6);
    }
  }
}

function limbs(mesh: Surface, w: Wardrobe, side: -1 | 1): void {
  const near = mesh.near;
  const shoulder = side < 0 ? Joint.LeftShoulder : Joint.RightShoulder;
  const elbow = side < 0 ? Joint.LeftElbow : Joint.RightElbow;
  const wrist = side < 0 ? Joint.LeftWrist : Joint.RightWrist;
  const hip = side < 0 ? Joint.LeftHip : Joint.RightHip;
  const knee = side < 0 ? Joint.LeftKnee : Joint.RightKnee;
  const ankle = side < 0 ? Joint.LeftAnkle : Joint.RightAnkle;
  const x = side * ARM_X;
  const legX = side * LEG_X;
  const sides = near ? 9 : 6;
  const short = w.outfit === 'tee' || w.outfit === 'tank' || w.outfit === 'uniform';
  const thick = w.outfit === 'coat' || w.outfit === 'jacket';
  const topEdge = tone(w.top, 0.75);
  const sole = w.shoes > 0x989898 ? 0x8e8278 : w.outfit === 'uniform' ? 0x202126 : 0xaca18d;

  const sleeve: Ring[] = thick ? [
    [0.885, 0.038, 0.037, 0, 1], [0.923, 0.044, 0.041, 0, 1],
    [1.03, 0.052, 0.048, 0, 1], [1.105, 0.054, 0.05, -0.005, 0.68],
    [1.144, 0.059, 0.053, -0.002, 0.15], [1.32, 0.066, 0.065],
    [1.407, 0.063, 0.062, -0.005], [1.437, 0.043, 0.049, -0.006, 0, -side * 0.012],
    [1.449, 0.018, 0.026, -0.006, 0, -side * 0.021],
  ] : [
    [0.884, 0.031, 0.032, 0, 1], [0.937, 0.036, 0.035, 0, 1],
    [1.023, 0.046, 0.04, 0, 1], [1.105, 0.045, 0.041, -0.005, 0.68],
    [1.142, 0.048, 0.045, -0.002, 0.15], [1.257, 0.057, 0.054],
    [1.386, 0.059, 0.062, -0.005], [1.42, 0.048, 0.053, -0.005, 0, -side * 0.006],
    [1.443, 0.018, 0.027, -0.005, 0, -side * 0.021],
  ];
  if (!near) sleeve.splice(1, 1);
  mesh.rings(x, sleeve, short ? w.skin : w.top, shoulder, sides, elbow);
  if (short && w.outfit !== 'tank') {
    mesh.rings(x, [
      [1.244, 0.063, 0.058], [1.27, 0.065, 0.062], [1.378, 0.068, 0.073, -0.006],
      [1.42, 0.054, 0.055, -0.005, 0, -side * 0.008],
      [1.45, 0.023, 0.032, -0.005, 0, -side * 0.021],
    ], w.top, shoulder, sides);
    if (near) mesh.rings(x, [[1.244, 0.064, 0.059], [1.257, 0.066, 0.062]], topEdge, shoulder, sides);
  }
  if (!short && near) mesh.rings(x, [[0.891, 0.035 + (thick ? 0.005 : 0), 0.036 + (thick ? 0.005 : 0)], [0.925, 0.04 + (thick ? 0.006 : 0), 0.039 + (thick ? 0.005 : 0)]], topEdge, elbow, sides);
  mesh.oval(wrist, w.skin, [x, 0.851, 0.003], [0.029, 0.059, 0.034], side * 0.055);
  if (near) {
    mesh.oval(wrist, tone(w.skin, 1.06), [x - side * 0.021, 0.856, 0.031], [0.014, 0.026, 0.015], -side * 0.25, 6);
    mesh.oval(wrist, tone(w.skin, 0.82), [x + side * 0.008, 0.821, 0.028], [0.016, 0.004, 0.005], side * 0.11, 6);
  }

  mesh.rings(legX, [
    [0.105, 0.051, 0.051, -0.005, 1], [0.153, 0.052, 0.051, -0.005, 1],
    [0.295, 0.06, 0.068, -0.01, 1], [0.44, 0.063, 0.068, -0.004, 1],
    [0.503, 0.068, 0.067, 0.001, 0.5], [0.57, 0.072, 0.072, 0.004, 0],
    [0.733, 0.087, 0.096, 0.002], [0.895, 0.092, 0.105, 0.001], [0.972, 0.079, 0.088],
  ], w.pants, hip, sides, knee);
  mesh.rings(legX, [[0, 0.061, 0.122, 0.04], [0.021, 0.066, 0.124, 0.042], [0.029, 0.065, 0.122, 0.042]], sole, ankle, near ? 12 : 8);
  mesh.rings(legX, [[0.021, 0.064, 0.121, 0.041], [0.041, 0.063, 0.116, 0.041], [0.068, 0.057, 0.095, 0.026], [0.102, 0.049, 0.063, 0.01], [0.125, 0.046, 0.048, -0.005]], w.shoes, ankle, near ? 12 : 8);
  if (near) {
    const lace = tone(w.shoes, w.shoes > 0x989898 ? 0.53 : 1.48);
    for (let i = 0; i < 3; i++) {
      const z = 0.062 + i * 0.014;
      const y = 0.106 - i * 0.01;
      mesh.patch(ankle, lace, [[legX - 0.026, y, z], [legX - 0.026, y - 0.004, z + 0.006], [legX + 0.026, y - 0.004, z + 0.006], [legX + 0.026, y, z]]);
    }
  }
}

export function humanGeometry(role: HumanRole, variant: number, near: boolean): THREE.BufferGeometry {
  const key = `${role}:${variant}:${near}`;
  let geometry = cache.get(key);
  if (!geometry) {
    const wardrobe = wardrobes[role][variant];
    const mesh = new Surface(near);
    body(mesh, wardrobe);
    head(mesh, wardrobe);
    limbs(mesh, wardrobe, -1);
    limbs(mesh, wardrobe, 1);
    geometry = mesh.finish();
    cache.set(key, geometry);
  }
  return geometry;
}
