import * as THREE from 'three/webgpu';
import type { TimeOfDay, WeatherKind } from '../types';
import { CityMaterials } from './CityMaterials';

export class WebGPUContext {
  readonly canvas: HTMLCanvasElement;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGPURenderer;
  readonly materials: CityMaterials;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly rainPoints: THREE.Points;

  backendName: 'WebGPU' | 'WebGL2' = 'WebGPU';
  private rainEnabled = false;
  private rainPositions: Float32Array;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8bb8e8);
    this.scene.fog = new THREE.FogExp2(0x8bb8e8, 0.0022);

    this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.2, 1600);
    this.camera.position.set(0, 12, 22);

    this.renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;

    this.materials = new CityMaterials();

    this.hemiLight = new THREE.HemisphereLight(0xdbeeff, 0x2b303a, 1.15);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.2);
    this.sunLight.position.set(120, 180, 90);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 520;
    const d = 140;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0008;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Rain particle field anchored around player
    const count = 2400;
    this.rainPositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 140;
      this.rainPositions[i * 3 + 1] = Math.random() * 65;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xaad4ff,
      size: 0.22,
      transparent: true,
      opacity: 0.55,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);

    window.addEventListener('resize', this.onResize);
  }

  async init(): Promise<'WebGPU' | 'WebGL2'> {
    await this.renderer.init();
    const backend = this.renderer.backend as unknown as { isWebGPUBackend?: boolean };
    this.backendName = backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
    this.setEnvironment('sunset', 'clear');
    return this.backendName;
  }

  setEnvironment(timeMode: TimeOfDay, weather: WeatherKind): void {
    const rain = weather === 'rain';
    this.rainEnabled = rain;
    this.rainPoints.visible = rain;
    this.materials.setEnvironment(timeMode, rain);

    if (timeMode === 'day') {
      const sky = rain ? 0x5d6e82 : 0x7cb6e8;
      this.scene.background = new THREE.Color(sky);
      this.scene.fog = new THREE.FogExp2(sky, rain ? 0.0034 : 0.0016);
      this.sunLight.color.setHex(0xfff4dd);
      this.sunLight.intensity = rain ? 1.15 : 2.3;
      this.hemiLight.color.setHex(0xd6ecff);
      this.hemiLight.groundColor.setHex(0x3a404a);
      this.hemiLight.intensity = rain ? 0.9 : 1.15;
    } else if (timeMode === 'sunset') {
      const sky = rain ? 0x3b2c42 : 0xeb7858;
      this.scene.background = new THREE.Color(sky);
      this.scene.fog = new THREE.FogExp2(rain ? 0x2c2235 : 0xc95f5b, rain ? 0.0036 : 0.0022);
      this.sunLight.color.setHex(0xff9854);
      this.sunLight.intensity = rain ? 0.95 : 1.85;
      this.hemiLight.color.setHex(0xffb48a);
      this.hemiLight.groundColor.setHex(0x282136);
      this.hemiLight.intensity = 0.85;
    } else {
      const sky = 0x0b1224;
      this.scene.background = new THREE.Color(sky);
      this.scene.fog = new THREE.FogExp2(sky, rain ? 0.0036 : 0.0024);
      this.sunLight.color.setHex(0x9bb8ff);
      this.sunLight.intensity = 0.95;
      this.hemiLight.color.setHex(0x4b6ba8);
      this.hemiLight.groundColor.setHex(0x1b2234);
      this.hemiLight.intensity = 0.98;
    }
  }

  updateFrame(focusX: number, focusZ: number, dt: number): void {
    this.sunLight.position.set(focusX + 110, 175, focusZ + 80);
    this.sunLight.target.position.set(focusX, 0, focusZ);
    this.sunLight.target.updateMatrixWorld();

    if (this.rainEnabled) {
      this.rainPoints.position.set(focusX, 0, focusZ);
      const arr = this.rainPositions;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] -= 42 * dt;
        if (arr[i + 1] < 0) arr[i + 1] = 65;
      }
      this.rainPoints.geometry.attributes.position.needsUpdate = true;
    }
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };
}
