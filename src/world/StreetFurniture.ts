import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { color } from 'three/tsl';
import type { CityMaterials } from '../renderer/CityMaterials';

export interface StreetProp {
  kind: 'lamp' | 'tree' | 'bench' | 'bin' | 'bollard' | 'signal' | 'rail-post';
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

type Point = [number, number, number];

// Bake a prop's paint and trim into an indexed template so all its solid parts share one draw.
class Parts {
  private readonly geometries: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry, paint: number): void {
    const count = geometry.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    const tint = new THREE.Color(paint);
    for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.deleteAttribute('uv');
    if (!geometry.index) geometry.setIndex(Array.from({ length: count }, (_, i) => i));
    this.geometries.push(geometry);
  }

  box(size: Point, at: Point, paint: number, lean = 0): void {
    this.add(new THREE.BoxGeometry(...size).rotateX(lean).translate(...at), paint);
  }

  cylinder(top: number, bottom: number, from: Point, to: Point, paint: number, sides = 8): void {
    const center = new THREE.Vector3(...from);
    const axis = new THREE.Vector3(...to).sub(center);
    const height = axis.length();
    center.addScaledVector(axis, 0.5);
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
    this.add(new THREE.CylinderGeometry(top, bottom, height, sides)
      .applyQuaternion(rotation).translate(center.x, center.y, center.z), paint);
  }

  finish(): THREE.BufferGeometry {
    const geometry = mergeGeometries(this.geometries)!;
    this.geometries.forEach(part => part.dispose());
    return geometry;
  }
}

function lamp(parts: Parts): void {
  const steel = 0x687375;
  parts.cylinder(0.17, 0.19, [0, 0, 0], [0, 0.09, 0], 0x464e50);
  parts.cylinder(0.113, 0.145, [0, 0.09, 0], [0, 0.56, 0], steel);
  parts.cylinder(0.052, 0.113, [0, 0.56, 0], [0, 5.12, 0], steel);
  parts.box([0.085, 0.26, 0.015], [0, 0.47, 0.114], 0x515b5e);
  parts.cylinder(0.047, 0.059, [0, 5.09, 0], [0, 5.56, 0.37], steel, 6);
  parts.cylinder(0.039, 0.047, [0, 5.56, 0.37], [0, 5.69, 0.89], steel, 6);
  parts.add(new THREE.CylinderGeometry(0.79, 1, 0.108, 8)
    .scale(0.19, 1, 0.36).rotateX(-0.06).translate(0, 5.685, 1.02), 0x3f484b);
}

function tree(parts: Parts): void {
  parts.cylinder(0.13, 0.21, [0, 0, 0], [0.08, 1.38, -0.03], 0x68513b, 7);
  parts.cylinder(0.065, 0.132, [0.08, 1.36, -0.03], [-0.14, 3.04, 0.04], 0x755940, 7);
  parts.cylinder(0.045, 0.085, [0.04, 1.76, -0.02], [0.82, 3.01, 0.39], 0x755940, 6);
  parts.cylinder(0.042, 0.082, [0.04, 2.04, 0], [-0.76, 3.18, -0.45], 0x634b35, 6);
  parts.cylinder(0.038, 0.072, [-0.06, 2.28, 0.01], [0.17, 3.24, -0.93], 0x755940, 6);

  const crown: [Point, Point, number][] = [
    [[0.09, 3.55, -0.07], [1.31, 1.26, 1.22], 0x415c31],
    [[0.86, 3.26, 0.37], [0.98, 0.86, 0.94], 0x4e682f],
    [[-0.83, 3.44, -0.34], [0.97, 1.02, 0.91], 0x516e36],
    [[0.09, 3.54, -1], [0.93, 0.93, 0.92], 0x38532f],
    [[-0.43, 3.58, 0.89], [1.05, 0.93, 0.91], 0x567539],
    [[0.65, 4.15, -0.24], [0.99, 0.91, 0.96], 0x638045],
    [[-0.42, 4.43, 0.16], [1.07, 0.94, 0.98], 0x58763d],
  ];
  crown.forEach(([at, scale, paint], i) => {
    parts.add(new THREE.IcosahedronGeometry().scale(...scale)
      .rotateX(i * 0.71).rotateY(i * 1.17).translate(...at), paint);
  });
}

function bench(parts: Parts): void {
  const iron = 0x373c38;
  for (const x of [-0.66, 0.66]) {
    parts.box([0.074, 0.39, 0.074], [x, 0.195, 0.16], iron, 0.17);
    parts.box([0.074, 0.405, 0.074], [x, 0.2025, -0.16], iron, -0.16);
    parts.box([0.082, 0.067, 0.48], [x, 0.402, 0], iron);
    parts.box([0.055, 0.49, 0.058], [x, 0.624, -0.235], iron, -0.17);
  }
  parts.box([1.35, 0.045, 0.055], [0, 0.255, -0.15], iron);
  const timber = [0x885839, 0x986840, 0xa5744e, 0x95633e];
  for (let i = 0; i < 4; i++) {
    parts.box([1.76, 0.041, 0.103], [0, 0.455, 0.174 - 0.116 * i], timber[i]);
  }
  for (let i = 0; i < 3; i++) {
    parts.box([1.76, 0.1, 0.038], [0, 0.544 + 0.113 * i, -0.193 - 0.019 * i], timber[i + 1], -0.17);
  }
}

function bin(parts: Parts): void {
  const enamel = 0x425951;
  parts.cylinder(0.202, 0.197, [0, 0, 0], [0, 0.08, 0], 0x363c3a, 12);
  parts.cylinder(0.222, 0.189, [0, 0.07, 0], [0, 0.607, 0], enamel, 12);
  parts.cylinder(0.231, 0.23, [0, 0.589, 0], [0, 0.625, 0], 0x313b38, 12);
  // The cap sits on side and rear supports, leaving a recessed opening facing +Z.
  parts.box([0.29, 0.157, 0.048], [0, 0.698, -0.102], 0x202625);
  for (const x of [-0.167, 0.167]) {
    parts.box([0.071, 0.159, 0.185], [x, 0.698, -0.008], enamel);
  }
  parts.cylinder(0.208, 0.238, [0, 0.769, 0], [0, 0.831, 0], enamel, 12);
  parts.box([0.116, 0.05, 0.01], [0, 0.512, 0.219], 0x929b87);
}

function bollard(parts: Parts): void {
  const iron = 0x3f4747;
  parts.cylinder(0.092, 0.107, [0, 0, 0], [0, 0.065, 0], 0x515555);
  parts.cylinder(0.069, 0.076, [0, 0.055, 0], [0, 0.82, 0], iron);
  parts.cylinder(0.071, 0.072, [0, 0.716, 0], [0, 0.768, 0], 0xe3d8b2);
  parts.cylinder(0.052, 0.069, [0, 0.82, 0], [0, 0.843, 0], iron);
}

const SIGNAL_RED_Y = 3.18;
const SIGNAL_LENS_Z = 0.207;

function signal(parts: Parts): void {
  const dark = 0x323732;
  parts.cylinder(0.134, 0.154, [0, 0, 0], [0, 0.12, 0], 0x545c5b);
  parts.cylinder(0.047, 0.078, [0, 0.1, 0], [0, 3.23, 0], 0x747d78);
  parts.box([0.19, 0.076, 0.16], [0, 2.535, 0.057], dark);
  parts.box([0.282, 0.794, 0.185], [0, 2.948, 0.098], 0x292e2d);
  parts.box([0.248, 0.744, 0.022], [0, 2.948, 0.193], dark);
  for (const [y, paint] of [[SIGNAL_RED_Y, 0x311b1c], [2.948, 0x5e3f18], [2.716, 0x17402b]]) {
    const lens = new THREE.CylinderGeometry(0.077, 0.085, 0.026, 10)
      .rotateX(Math.PI / 2).translate(0, y, SIGNAL_LENS_Z);
    parts.add(lens, paint);
    // Upper half of a short tapered visor. Inner and outer skins keep it visible from both sides.
    const visor = new THREE.CylinderGeometry(0.097, 0.103, 0.091, 6, 1, true, Math.PI / 2, Math.PI);
    const lining = new THREE.CylinderGeometry(0.093, 0.099, 0.091, 6, 1, true, Math.PI / 2, Math.PI);
    const index = lining.index!;
    for (let i = 0; i < index.count; i += 3) {
      const b = index.getX(i + 1);
      index.setX(i + 1, index.getX(i + 2));
      index.setX(i + 2, b);
    }
    const normals = lining.getAttribute('normal');
    for (let i = 0; i < normals.count; i++) {
      normals.setXYZ(i, -normals.getX(i), -normals.getY(i), -normals.getZ(i));
    }
    for (const skin of [visor, lining]) {
      parts.add(skin.rotateX(Math.PI / 2).translate(0, y, 0.252), dark);
    }
  }
}

function railPost(parts: Parts): void {
  const zinc = 0x838a89;
  parts.box([0.15, 0.78, 0.048], [0, 0.39, -0.035], zinc);
  for (const x of [-0.059, 0.059]) {
    parts.box([0.028, 0.78, 0.063], [x, 0.39, 0.018], zinc);
  }
  parts.box([0.214, 0.172, 0.086], [0, 0.635, 0.071], 0x6f7777);
}

const MODELS = {
  lamp: [lamp, 0.27, 0.58],
  tree: [tree, 0, 0.91],
  bench: [bench, 0.08, 0.75],
  bin: [bin, 0.16, 0.66],
  bollard: [bollard, 0.17, 0.64],
  signal: [signal, 0.13, 0.71],
  'rail-post': [railPost, 0.31, 0.62],
} as const;

function variation(seed: number, salt: number): number {
  let hash = (seed ^ salt) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

export function makeStreetFurniture(spots: StreetProp[], night: CityMaterials['nightUniform']): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Street furniture';

  const byKind = new Map<StreetProp['kind'], StreetProp[]>();
  for (const spot of spots) {
    const sameKind = byKind.get(spot.kind);
    if (sameKind) sameKind.push(spot);
    else byKind.set(spot.kind, [spot]);
  }

  const transform = new THREE.Object3D();
  const tint = new THREE.Color();
  for (const [kind, instances] of byKind) {
    const [model, metalness, roughness] = MODELS[kind];
    const parts = new Parts();
    model(parts);
    const solid = new THREE.MeshStandardMaterial({ vertexColors: true, metalness, roughness });
    const body = new THREE.InstancedMesh(parts.finish(), solid, instances.length);
    body.name = `Street furniture / ${kind}`;
    body.userData.disposeMaterial = true;
    body.receiveShadow = true;
    group.add(body);

    let lenses: THREE.InstancedMesh | undefined;
    if (kind === 'lamp' || kind === 'signal') {
      const isLamp = kind === 'lamp';
      const lensMaterial = new THREE.MeshStandardNodeMaterial({ color: isLamp ? 0xece5d3 : 0xdb2921, roughness: 0.48 });
      lensMaterial.emissiveNode = isLamp
        ? color(0xffe2a6).mul(night.mul(2.6))
        : color(0xff290a).mul(night.mul(0.7).add(0.72));
      const lensGeometry = isLamp
        ? new THREE.CylinderGeometry(1, 0.88, 0.032, 8).scale(0.148, 1, 0.29)
          .rotateX(-0.06).translate(0, 5.624, 1.02)
        : new THREE.CylinderGeometry(0.067, 0.075, 0.025, 10)
          .rotateX(Math.PI / 2).translate(0, SIGNAL_RED_Y, SIGNAL_LENS_Z + 0.018);
      lenses = new THREE.InstancedMesh(lensGeometry, lensMaterial, instances.length);
      lenses.name = `Street furniture / ${kind} lenses`;
      lenses.userData.disposeMaterial = true;
      group.add(lenses);
    }

    instances.forEach((spot, i) => {
      transform.position.set(spot.x, spot.y, spot.z);
      transform.rotation.y = spot.yaw;
      transform.scale.set(1, 1, 1);
      if (kind === 'tree') {
        transform.rotation.y += variation(spot.seed, 13) * Math.PI * 2;
        transform.scale.set(0.83 + variation(spot.seed, 29) * 0.34,
          0.83 + variation(spot.seed, 47) * 0.36, 0.83 + variation(spot.seed, 71) * 0.34);
        tint.setRGB(0.8 + variation(spot.seed, 83) * 0.25, 0.86 + variation(spot.seed, 101) * 0.23, 0.82 + variation(spot.seed, 113) * 0.24);
        body.setColorAt(i, tint);
      }
      transform.updateMatrix();
      body.setMatrixAt(i, transform.matrix);
      lenses?.setMatrixAt(i, transform.matrix);
    });

    body.instanceMatrix.needsUpdate = true;
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    body.computeBoundingSphere();
    if (lenses) {
      lenses.instanceMatrix.needsUpdate = true;
      lenses.computeBoundingSphere();
    }
  }
  return group;
}
