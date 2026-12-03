import * as THREE from 'three/webgpu';
import { Parts, type Point } from './VehicleMeshParts';

type CrossSection = [z: number, width: number, bottom: number, top: number];

function loft(parts: Parts, sections: CrossSection[], sides = 12,
  finish?: (section: number, side: number) => [Parts, number] | undefined): void {
  const rings: Point[][] = sections.map(([z, width, bottom, top]) => Array.from({ length: sides }, (_, i) => {
    const turn = (i + 0.5) / sides * Math.PI * 2;
    return [Math.cos(turn) * width, (bottom + top) / 2 + Math.sin(turn) * (top - bottom) / 2, z];
  }));
  for (let i = 1; i < rings.length; i++) {
    for (let j = 0; j < sides; j++) {
      const angle = (j + 1) / sides * Math.PI * 2;
      const next = (j + 1) % sides;
      const [batch, color] = finish?.(i, j) ?? [parts, 0xffffff];
      batch.panel([rings[i - 1][j], rings[i - 1][next], rings[i][next], rings[i][j]], [Math.cos(angle), Math.sin(angle), 0], color);
    }
  }
  parts.panel(rings[0], [0, 0, -1]);
  parts.panel(rings[rings.length - 1], [0, 0, 1]);
}

function swept(parts: Parts, outline: Point[], axis: 0 | 1, thickness: number, color = 0xffffff): void {
  const layers = [-1, 1].map(side => outline.map(point => {
    const corner: Point = [...point];
    corner[axis] += side * thickness / 2;
    return corner;
  }));
  const direction: Point = [0, 0, 0];
  direction[axis] = 1;
  parts.panel(layers[0], [-direction[0], -direction[1], 0], color);
  parts.panel(layers[1], direction, color);
  const center = outline.reduce((sum, p) => sum.add(new THREE.Vector3(...p)), new THREE.Vector3()).divideScalar(outline.length);
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    const out = new THREE.Vector3(...outline[i]).add(new THREE.Vector3(...outline[j])).multiplyScalar(0.5).sub(center);
    parts.panel([layers[0][i], layers[0][j], layers[1][j], layers[1][i]], out.toArray(), color);
  }
}

function rod(parts: Parts, a: Point, b: Point, radius: number, color: number): void {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const direction = end.clone().sub(start);
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
  parts.add(new THREE.CylinderGeometry(radius, radius, direction.length(), 8)
    .applyQuaternion(rotation).translate(...start.lerp(end, 0.5).toArray()), color);
}

function mesh(parts: Parts, material: THREE.Material, name: string, castShadow = false): THREE.Mesh {
  const result = new THREE.Mesh(parts.finish(), material);
  result.name = name;
  result.castShadow = castShadow;
  return result;
}

export function addTankChassis(root: THREE.Group, paint: THREE.MeshStandardMaterial, trim: THREE.MeshStandardMaterial): void {
  const hull = new Parts();
  const hardware = new Parts();
  loft(hull, [[-2.82, 1.29, -0.58, 0.18], [-2.42, 1.61, -0.68, 0.29], [-0.48, 1.64, -0.68, 0.45],
    [1.42, 1.64, -0.68, 0.42], [2.38, 1.56, -0.58, 0.18], [2.84, 1.38, -0.45, -0.13]], 8);
  for (const side of [-1, 1]) {
    const x = side * 1.44;
    // A continuous track outline wraps around the visible road wheels.
    swept(hardware, [[x, -0.93, -2.25], [x, -0.68, -2.85], [x, -0.18, -2.70], [x, 0.02, -2.26],
      [x, 0.02, 2.26], [x, -0.22, 2.85], [x, -0.65, 2.85], [x, -0.93, 2.30]], 0, 0.55, 0x303337);
    for (let i = 0; i < 7; i++) {
      const z = -2.39 + i * 0.795;
      const y = i === 0 || i === 6 ? -0.43 : -0.56;
      const radius = i === 0 || i === 6 ? 0.265 : 0.323;
      const disk = (r: number, width: number, offset: number, color: number) => hardware.add(
        new THREE.CylinderGeometry(r, r, width, 12).rotateZ(Math.PI / 2).translate(x + side * offset, y, z), color);
      disk(radius, 0.075, 0.29, 0x778074);
      disk(radius * 0.72, 0.035, 0.34, 0x434a43);
      disk(radius * 0.29, 0.052, 0.36, 0x899185);
    }
    for (let i = 0; i < 5; i++) {
      const z = -1.92 + i * 0.96;
      hull.box([0.14, 0.24, 0.94], [side * 1.65, -0.09, z], i % 2 ? 0xc1c7a7 : 0xe0dfce);
    }
    for (let i = 0; i < 15; i++) {
      hardware.box([0.045, 0.14, 0.060], [side * 1.731, -0.87, -2.23 + i * 0.32], 0x484d4d);
    }
  }
  root.add(mesh(hull, paint, 'sloped-tank-hull', true), mesh(hardware, trim, 'tank-tracks'));
}

export function addPlaneShell(root: THREE.Group, paint: THREE.MeshStandardMaterial, trim: THREE.MeshStandardMaterial,
  glass: THREE.MeshStandardMaterial): void {
  const shell = new Parts();
  const hardware = new Parts();
  const glazing = new Parts();
  const lamps = new Parts();
  loft(shell, [[-3.08, 0.35, -0.35, 0.32], [-2.50, 0.52, -0.42, 0.35], [-1.48, 0.70, -0.50, 0.43],
    [0.24, 0.70, -0.42, 0.47], [1.36, 0.49, -0.27, 0.43], [2.18, 0.32, -0.16, 0.26], [3.08, 0.04, -0.06, 0.03]]);
  loft(glazing, [[0.12, 0.29, 0.35, 0.50], [0.55, 0.43, 0.41, 0.77], [1.14, 0.37, 0.40, 0.73],
    [1.85, 0.19, 0.29, 0.36]], 10);
  for (const side of [-1, 1]) {
    swept(shell, [[side * 0.38, 0.04, 1.08], [side * 2.57, 0.03, -1.25], [side * 2.49, 0.03, -1.87],
      [side * 0.47, 0.04, -1.62]], 1, 0.12);
    swept(shell, [[side * 0.27, 0.10, -1.73], [side * 1.25, 0.17, -2.48], [side * 1.21, 0.17, -2.88],
      [side * 0.25, 0.1, -2.79]], 1, 0.09, 0xc5cedc);
    const finX = side * 0.40;
    swept(shell, [[finX, 0.17, -1.61], [side * 0.56, 1.11, -2.40], [side * 0.63, 1.11, -2.67],
      [finX, 0.17, -2.95]], 0, 0.08, 0xcbd5e2);
    hardware.box([0.29, 0.23, 0.06], [side * 0.53, -0.15, 0.47], 0x202832, side * 0.24);
    lamps.box([0.073, 0.09, 0.15], [side * 2.546, 0.03, -1.31], side < 0 ? 0xe95656 : 0x55d9ab);
    rod(hardware, [side * 0.52, -0.32, -0.71], [side * 0.54, -0.63, -0.78], 0.04, 0x9ba1a6);
    hardware.add(new THREE.CylinderGeometry(0.123, 0.123, 0.10, 12).rotateZ(Math.PI / 2)
      .translate(side * 0.54, -0.625, -0.78), 0x22252b);
  }
  rod(hardware, [0, -0.24, 1.58], [0, -0.65, 1.54], 0.036, 0x9ba1a6);
  hardware.add(new THREE.CylinderGeometry(0.105, 0.105, 0.092, 12).rotateZ(Math.PI / 2).translate(0, -0.64, 1.53), 0x22252b);
  hardware.add(new THREE.CylinderGeometry(0.33, 0.32, 0.15, 16).rotateX(Math.PI / 2).translate(0, -0.01, -3.015), 0x737a80);
  lamps.add(new THREE.CircleGeometry(0.245, 16).rotateY(Math.PI).translate(0, -0.01, -3.092), 0xc97943);
  root.add(mesh(shell, paint, 'swept-airframe', true), mesh(hardware, trim, 'jet-trim'),
    mesh(glazing, glass, 'jet-canopy'), mesh(lamps, new THREE.MeshBasicMaterial({ vertexColors: true }), 'jet-lamps'));
}

export function addHelicopterShell(root: THREE.Group, paint: THREE.MeshStandardMaterial, trim: THREE.MeshStandardMaterial,
  glass: THREE.MeshStandardMaterial): void {
  const shell = new Parts();
  const hardware = new Parts();
  const glazing = new Parts();
  loft(shell, [[-2.76, 0.16, 0.08, 0.37], [-1.45, 0.35, -0.17, 0.51], [-0.90, 0.69, -0.49, 0.63],
    [-0.31, 0.90, -0.60, 0.79], [0.61, 0.93, -0.61, 0.77], [0.71, 0.92, -0.61, 0.76],
    [1.36, 0.74, -0.53, 0.57], [2.01, 0.55, -0.42, 0.18], [2.30, 0.28, -0.34, -0.14]], 12,
  (section, side) => {
    const sideGlass = side === 0 || side === 4 || side === 5 || side === 11;
    if ((section === 4 || section === 6) && sideGlass) return [glazing, 0x9eb9ca];
    if (section === 7 && side <= 4) return [glazing, side === 2 ? 0xc6dce5 : 0xaccddd];
  });
  loft(shell, [[-4.24, 0.10, 0.24, 0.48], [-3.50, 0.14, 0.19, 0.47], [-2.76, 0.23, 0.08, 0.48],
    [-1.62, 0.35, 0.02, 0.48]], 8);
  swept(shell, [[0, 0.28, -3.60], [0, 0.95, -4.10], [0, 0.97, -4.42], [0, 0.28, -4.38]], 0, 0.15);
  swept(shell, [[-0.87, 0.30, -3.41], [0.87, 0.30, -3.41], [0.58, 0.30, -3.78], [-0.58, 0.30, -3.78]], 1, 0.07);

  for (const side of [-1, 1]) {
    const skidX = side * 0.80;
    rod(hardware, [skidX, -0.98, -1.50], [skidX, -0.98, 1.55], 0.056, 0x474d52);
    rod(hardware, [skidX, -0.98, 1.55], [skidX, -0.87, 1.87], 0.051, 0x474d52);
    for (const z of [-0.95, 0.92]) rod(hardware, [side * 0.56, -0.42, z], [skidX, -0.98, z], 0.065, 0x78828a);
    hardware.box([0.028, 0.044, 0.24], [side * 0.91, 0.04, 0.42], 0x85919a);
  }
  rod(hardware, [0, 0.70, 0], [0, 0.96, 0], 0.14, 0x5f6a73);
  root.add(mesh(shell, paint, 'helicopter-airframe', true), mesh(hardware, trim, 'helicopter-skids'), mesh(glazing, glass, 'helicopter-windows'));
}

export function addHelicopterRotors(main: THREE.Group, tail: THREE.Group, trim: THREE.MeshStandardMaterial): void {
  const blades = new Parts();
  const tailBlades = new Parts();
  for (let i = 0; i < 4; i++) {
    const turn = i * Math.PI / 2;
    blades.add(new THREE.BoxGeometry(0.23, 0.046, 3.18).translate(0.08, 0, 1.71).rotateY(turn), 0x343a41);
    blades.add(new THREE.BoxGeometry(0.23, 0.048, 0.36).translate(0.08, 0, 3.42).rotateY(turn), 0xc4a94c);
  }
  blades.add(new THREE.CylinderGeometry(0.19, 0.19, 0.098, 12), 0x7b858d);
  tailBlades.box([0.056, 1.31, 0.14], [0, 0, 0], 0x434a51);
  tailBlades.box([0.058, 0.17, 0.14], [0, 0.57, 0], 0xc4a94c);
  tailBlades.box([0.058, 0.17, 0.14], [0, -0.57, 0], 0xc4a94c);
  main.add(mesh(blades, trim, 'main-rotor'));
  tail.add(mesh(tailBlades, trim, 'tail-rotor'));
}
