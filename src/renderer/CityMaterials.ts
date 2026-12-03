import * as THREE from 'three/webgpu';
import {
  abs,
  color,
  float,
  floor,
  fract,
  mix,
  normalWorld,
  positionWorld,
  sin,
  step,
  time,
  uniform,
  vec3,
} from 'three/tsl';

export class CityMaterials {
  readonly nightUniform = uniform(0.0);
  readonly wetnessUniform = uniform(0.0);

  readonly ground: THREE.MeshStandardNodeMaterial;
  readonly park: THREE.MeshStandardNodeMaterial;
  readonly road: THREE.MeshStandardNodeMaterial;
  readonly roadLine: THREE.MeshStandardNodeMaterial;
  readonly roadStructure = new THREE.MeshStandardNodeMaterial({ color: 0x62656a, roughness: 0.94 });
  readonly water: THREE.MeshStandardNodeMaterial;
  readonly building: THREE.MeshStandardNodeMaterial;

  constructor() {
    this.ground = new THREE.MeshStandardNodeMaterial({
      color: 0x1c212b,
      roughness: 0.92,
      metalness: 0.05,
    });

    this.park = new THREE.MeshStandardNodeMaterial({
      color: 0x244932,
      roughness: 0.9,
      metalness: 0.02,
    });

    // Wet-reactive asphalt shader using TSL
    this.road = new THREE.MeshStandardNodeMaterial();
    const roadBase = color(0x232730);
    const roadWet = color(0x131720);
    this.road.colorNode = mix(roadBase, roadWet, this.wetnessUniform);
    this.road.roughnessNode = mix(float(0.86), float(0.16), this.wetnessUniform);
    this.road.metalnessNode = mix(float(0.05), float(0.45), this.wetnessUniform);

    this.roadLine = new THREE.MeshStandardNodeMaterial({
      color: 0xe6c86e,
      roughness: 0.65,
    });

    // Animated TSL water shader
    this.water = new THREE.MeshStandardNodeMaterial();
    const waveA = sin(positionWorld.x.mul(0.22).add(time.mul(1.8)));
    const waveB = sin(positionWorld.z.mul(0.28).sub(time.mul(1.4)));
    const ripple = waveA.add(waveB).mul(0.5).mul(0.5).add(0.5);
    this.water.colorNode = mix(color(0x0c3454), color(0x19709e), ripple);
    this.water.roughnessNode = float(0.14);
    this.water.metalnessNode = float(0.55);

    // Procedural architectural facade + night windows using TSL
    this.building = new THREE.MeshStandardNodeMaterial();
    const isRoof = step(float(0.5), abs(normalWorld.y));

    const wx = fract(positionWorld.x.add(positionWorld.z).mul(0.28));
    const wy = fract(positionWorld.y.mul(0.32));
    const inWinX = step(float(0.2), wx).mul(float(1.0).sub(step(float(0.82), wx)));
    const inWinY = step(float(0.22), wy).mul(float(1.0).sub(step(float(0.78), wy)));
    const isWindow = inWinX.mul(inWinY).mul(float(1.0).sub(isRoof));

    const cellHash = fract(
      sin(floor(positionWorld.x.add(positionWorld.z).mul(0.28)).mul(12.9898).add(floor(positionWorld.y.mul(0.32)).mul(78.233))).mul(43758.5453)
    );
    const windowLit = step(float(0.38), cellHash).mul(isWindow);

    const wallColor = mix(color(0x4a5568), color(0x283142), this.nightUniform);
    const roofColor = mix(color(0x363d4a), color(0x1b202b), this.nightUniform);
    const glassDay = color(0x6aa0c8);
    const glassNight = mix(color(0xffc978), color(0x4be3ff), step(float(0.72), cellHash));

    const facadeBase = mix(wallColor, glassDay, isWindow);
    const facadeFinal = mix(facadeBase, roofColor, isRoof);

    this.building.colorNode = facadeFinal;
    this.building.roughnessNode = mix(float(0.78), float(0.2), isWindow);
    this.building.metalnessNode = mix(float(0.12), float(0.65), isWindow);
    this.building.emissiveNode = glassNight.mul(windowLit).mul(this.nightUniform).mul(float(1.55));
  }

  setEnvironment(timeMode: 'day' | 'sunset' | 'night', rain: boolean): void {
    const nightVal = timeMode === 'night' ? 1.0 : timeMode === 'sunset' ? 0.55 : 0.0;
    this.nightUniform.value = nightVal;
    this.wetnessUniform.value = rain ? 1.0 : 0.0;
  }

  static makeGlowNodeMaterial(hex: number, intensity = 1.6): THREE.MeshStandardNodeMaterial {
    const mat = new THREE.MeshStandardNodeMaterial({
      color: hex,
      roughness: 0.3,
      metalness: 0.2,
    });
    mat.emissiveNode = vec3(
      ((hex >> 16) & 255) / 255,
      ((hex >> 8) & 255) / 255,
      (hex & 255) / 255
    ).mul(float(intensity));
    return mat;
  }
}
