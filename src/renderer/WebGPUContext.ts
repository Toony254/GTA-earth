import * as THREE from 'three/webgpu';
import type { TimeOfDay, WeatherKind } from '../types';
import { CityMaterials } from './CityMaterials';
import { EnvironmentCycle, smoothRange, solarDirection } from './EnvironmentCycle';
import { SkyDome } from './SkyDome';

const DROP_COUNT = 1500;
const RAIN_WIDTH = 62;
const RAIN_HEIGHT = 35;

export class WebGPUContext {
  readonly canvas: HTMLCanvasElement;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGPURenderer;
  readonly materials: CityMaterials;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly environment = new EnvironmentCycle();

  backendName: 'WebGPU' | 'WebGL2' = 'WebGPU';
  private readonly sky = new SkyDome();
  private readonly fog = new THREE.FogExp2(0xb5cee1, 0.0013);
  private readonly rain = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({
    color: 0xb6d2eb, transparent: true, opacity: 0, depthWrite: false,
  }));
  private readonly rainPositions = new Float32Array(DROP_COUNT * 6);
  private latitude = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.fog = this.fog;
    this.scene.add(this.sky);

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
    this.scene.add(this.sunLight, this.sunLight.target);

    for (let i = 0; i < this.rainPositions.length; i += 6) {
      this.rainPositions[i] = (Math.random() - 0.5) * RAIN_WIDTH;
      this.rainPositions[i + 1] = (Math.random() - 0.5) * RAIN_HEIGHT;
      this.rainPositions[i + 2] = (Math.random() - 0.5) * RAIN_WIDTH;
    }
    this.rain.geometry.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain.name = 'Precipitation';
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.scene.add(this.rain);
    window.addEventListener('resize', this.onResize);
  }

  async init(): Promise<'WebGPU' | 'WebGL2'> {
    await this.renderer.init();
    const backend = this.renderer.backend as unknown as { isWebGPUBackend?: boolean };
    this.backendName = backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
    this.updateFrame(0, 0, 0);
    return this.backendName;
  }

  setLatitude(latitude: number): void {
    this.latitude = latitude;
  }

  setEnvironment(time: TimeOfDay, weather: WeatherKind): void {
    if (this.environment.timeMode !== time) this.environment.setTime(time);
    this.environment.setWeather(weather);
  }

  updateFrame(focusX: number, focusZ: number, dt: number, focusY = this.camera.position.y, indoors = false): void {
    this.environment.advance(dt);
    const { weather, wetness, hour, cloudTravel } = this.environment;
    const sun = this.sky.sun.value.set(...solarDirection(this.latitude, hour));
    const moon = this.sky.moon.value.copy(sun).negate();
    const day = smoothRange(-0.15, 0.18, sun.y);
    const twilight = smoothRange(-0.18, -0.015, sun.y) * (1 - smoothRange(0.045, 0.34, sun.y));
    const overcast = smoothRange(0.29, 0.96, weather.clouds);
    this.sky.clouds.value = weather.clouds;
    this.sky.travel.value = cloudTravel;
    this.sky.daylight.value = day;
    this.sky.dusk.value = twilight;

    const horizon = this.sky.horizon.value.lerpColors(nightHorizon, dayHorizon, day)
      .lerp(twilightHorizon, twilight * (0.54 - 0.39 * overcast))
      .lerp(stormHorizon, overcast * (0.16 + 0.55 * day));
    this.fog.color.copy(horizon);
    this.fog.density = weather.haze + 0.0005 * (1 - day);
    this.materials.setEnvironment(1 - smoothRange(-0.09, 0.17, sun.y), wetness);

    const solar = smoothRange(-0.025, 0.15, sun.y);
    const lunar = 0.21 * smoothRange(0.025, 0.25, moon.y);
    // Keep the shadow camera centred at street altitude as well as x/z, including mountain cities.
    const lightDirection = solar >= lunar ? sun : moon;
    this.sunLight.target.position.set(focusX, focusY, focusZ);
    this.sunLight.position.copy(this.sunLight.target.position).addScaledVector(lightDirection, 220);
    this.sunLight.target.updateMatrixWorld();
    this.sunLight.color.lerpColors(moonColor, warmSun, solar).lerp(whiteSun, smoothRange(0.035, 0.54, sun.y));
    this.sunLight.intensity = (solar * 2.25 + lunar) * (1 - 0.77 * overcast);
    this.hemiLight.color.lerpColors(nightLight, dayLight, day).lerp(warmSun, twilight * 0.18 * (1 - overcast));
    this.hemiLight.groundColor.lerpColors(nightHorizon, groundLight, day);
    this.hemiLight.intensity = 0.62 + 0.52 * day - 0.16 * overcast * day;

    this.updateRain(dt, indoors ? 0 : weather.rain, weather.wind);
  }

  private updateRain(dt: number, strength: number, wind: number): void {
    this.rain.visible = strength > 0.005;
    if (!this.rain.visible) return;
    const center = this.camera.position;
    const dx = center.x - this.rain.position.x;
    const dy = center.y - this.rain.position.y;
    const dz = center.z - this.rain.position.z;
    this.rain.position.copy(center);
    const wrap = (n: number, span: number) => n - Math.floor(n / span + 0.5) * span;
    const count = Math.ceil(DROP_COUNT * Math.sqrt(strength));
    const fall = 23;
    const drift = 2 + 4 * wind;
    const points = this.rainPositions;
    // All drop positions advance even when only a fraction are visible.
    for (let i = 0; i < points.length; i += 6) {
      points[i] = wrap(points[i] + drift * dt - dx, RAIN_WIDTH);
      points[i + 1] = wrap(points[i + 1] - fall * dt - dy, RAIN_HEIGHT);
      points[i + 2] = wrap(points[i + 2] + drift * 0.3 * dt - dz, RAIN_WIDTH);
      points[i + 3] = points[i] - drift * 0.035;
      points[i + 4] = points[i + 1] + fall * (0.026 + (i % 17) * 0.001);
      points[i + 5] = points[i + 2] - drift * 0.01;
    }
    this.rain.geometry.setDrawRange(0, 2 * count);
    this.rain.geometry.getAttribute('position').needsUpdate = true;
    this.rain.material.opacity = 0.15 + strength * 0.42;
  }

  render(): void {
    this.sky.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }

  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };
}

const nightHorizon = new THREE.Color(0x19243b);
const dayHorizon = new THREE.Color(0xc5dbe9);
const twilightHorizon = new THREE.Color(0xeaa48e);
const stormHorizon = new THREE.Color(0x758091);
const moonColor = new THREE.Color(0xa7beef);
const warmSun = new THREE.Color(0xff9e63);
const whiteSun = new THREE.Color(0xfff4df);
const nightLight = new THREE.Color(0x657ba9);
const dayLight = new THREE.Color(0xd6e9ff);
const groundLight = new THREE.Color(0x3b4350);
