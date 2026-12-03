import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type Point = [number, number, number];

export class Parts {
  private geometries: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry, color = 0xffffff): void {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    const value = new THREE.Color(color);
    const count = flat.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) value.toArray(colors, i * 3);
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    flat.deleteAttribute('uv');
    this.geometries.push(flat);
  }

  panel(points: Point[], out: Point, color = 0xffffff): void {
    const [a, b, c] = points.map(p => new THREE.Vector3(...p));
    const normal = b.sub(a).cross(c.sub(a));
    const flip = normal.dot(new THREE.Vector3(...out)) < 0;
    const positions: number[] = [];
    for (let i = 1; i < points.length - 1; i++) {
      positions.push(...points[0], ...points[flip ? i + 1 : i], ...points[flip ? i : i + 1]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    this.add(geometry, color);
  }

  box(size: Point, at: Point, color: number, yaw = 0, pitch = 0): void {
    this.add(new THREE.BoxGeometry(...size).rotateY(yaw).rotateX(pitch).translate(...at), color);
  }

  finish(): THREE.BufferGeometry {
    const geometry = mergeGeometries(this.geometries)!;
    this.geometries.forEach(part => part.dispose());
    return geometry;
  }
}
