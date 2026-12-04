import * as THREE from 'three/webgpu';
import { color, dot, float, floor, fract, mix, positionLocal, smoothstep, uniform, vec2 } from 'three/tsl';

// Direction-space sky: no textures or dependence on the height of a district.
export class SkyDome extends THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicNodeMaterial> {
  readonly sun = uniform(new THREE.Vector3(0, 1, 0));
  readonly moon = uniform(new THREE.Vector3(0, -1, 0));
  readonly clouds = uniform(0.29);
  readonly travel = uniform(0);
  readonly daylight = uniform(1);
  readonly dusk = uniform(0);
  readonly horizon = uniform(new THREE.Color(0xc4d9e7));

  constructor() {
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthTest: false, depthWrite: false, toneMapped: false });
    super(new THREE.SphereGeometry(1000, 32, 16), material);
    this.name = 'Dynamic sky';
    this.renderOrder = -1000;
    this.frustumCulled = false;

    const direction = positionLocal.normalize().toVar();
    const height = direction.y.max(0);
    const sunAngle = dot(direction, this.sun).max(0);
    const cloudiness = smoothstep(0.27, 0.96, this.clouds);
    const zenith = mix(color(0x0d172c), mix(color(0x3270b3), color(0x646f81), cloudiness), this.daylight);
    const base = mix(this.horizon, zenith, height.pow(0.53));
    const nearSun = color(0xff914f).mul(sunAngle.pow(6)).mul(this.dusk).mul(float(1).sub(cloudiness.mul(0.8)));
    const glow = color(0xffe2ad).mul(sunAngle.pow(38)).mul(this.daylight).mul(float(1).sub(cloudiness)).mul(0.20);
    const disc = smoothstep(0.99988, 0.99997, sunAngle).mul(smoothstep(-0.01, 0.045, this.sun.y));
    const moonDisc = smoothstep(0.99972, 0.99987, dot(direction, this.moon)).mul(smoothstep(0, 0.1, this.moon.y));

    const hash = (p: THREE.Node<'vec2'>) => fract(dot(p, vec2(127.1, 311.7)).sin().mul(43758.5453));
    const noise = (p: THREE.Node<'vec2'>) => {
      const cell = floor(p).toVar();
      const f = fract(p);
      const t = f.mul(f).mul(float(3).sub(f.mul(2))).toVar();
      return mix(mix(hash(cell), hash(cell.add(vec2(1, 0))), t.x),
        mix(hash(cell.add(vec2(0, 1))), hash(cell.add(vec2(1, 1))), t.x), t.y);
    };
    const stars = direction.xz.div(height.add(1)).mul(92).toVar();
    const starMask = smoothstep(0.96, 1, hash(floor(stars).add(31)))
      .mul(float(1).sub(smoothstep(0.055, 0.17, fract(stars).sub(0.5).length())))
      .mul(smoothstep(0.04, 0.3, height)).mul(float(1).sub(this.daylight).pow(3));
    const sky = base.add(glow).add(nearSun).add(color(0xffefcb).mul(disc).mul(1.6))
      .add(color(0xcad9f4).mul(moonDisc).mul(float(1).sub(this.daylight)).mul(0.8))
      .add(color(0xb5c9f6).mul(starMask));

    const uv = direction.xz.div(height.add(0.31)).mul(2.6).add(vec2(this.travel.mul(0.024), this.travel.mul(0.008))).toVar();
    const cloudShape = noise(uv).mul(0.68).add(noise(uv.mul(2.23).add(17.4)).mul(0.23))
      .add(noise(uv.mul(5.07).add(8.7)).mul(0.09)).toVar();
    const threshold = mix(0.58, 0.22, cloudiness);
    const cloudMask = smoothstep(threshold, threshold.add(0.12), cloudShape).mul(smoothstep(0.006, 0.17, height));
    const cloudBase = mix(color(0x222c40), mix(color(0xf1f0eb), color(0x6e7484), cloudiness), this.daylight);
    const cloudColor = cloudBase.mul(mix(0.64, 1.12, smoothstep(0.2, 0.8, cloudShape)))
      .add(color(0xffab7f).mul(sunAngle.pow(4)).mul(this.dusk).mul(float(1).sub(cloudiness)).mul(0.33));
    material.colorNode = mix(sky, cloudColor, cloudMask);
  }
}
