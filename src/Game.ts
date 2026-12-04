import * as THREE from 'three/webgpu';
import { WebGPUContext } from './renderer/WebGPUContext';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { CityBuilder } from './world/CityBuilder';
import { RoadNetwork } from './world/RoadNetwork';
import { buildRoadProfiles } from './world/RoadElevation';
import { fetchCityData } from './world/OsmFetcher';
import { loadDemo, monacoPackUrl, readOfflineDistrict } from './world/OfflineDistrict';
import { cityDisplayName, vehicleDisplayName } from './ui/i18n';
import { gameText, poiDisplayName } from './gameText';
import { CITY_PRESETS } from './world/Geocoder';
import { GeoProjection } from './world/GeoProjection';
import { DistrictTerrain } from './world/Terrain';
import { StreetViewService } from './world/StreetViewService';
import { PlayerController, Projectile, ExplosionVfx } from './player/PlayerController';
import { NpcManager } from './ai/NpcManager';
import { InteriorManager } from './interiors/InteriorManager';
import { SoundEngine } from './audio/SoundEngine';
import { HudManager } from './ui/HudManager';
import { CityMaterials } from './renderer/CityMaterials';
import type { CityData, LatLon, PoiData, TimeOfDay, VehicleKind, WeaponKind, WeatherKind } from './types';

export class Game {
  private gfx: WebGPUContext;
  private physics = new PhysicsWorld();
  private builder!: CityBuilder;
  private player!: PlayerController;
  private npcs!: NpcManager;
  private interiors!: InteriorManager;
  private sound = new SoundEngine();
  private streetView = new StreetViewService();
  private hud: HudManager;

  private city: CityData | null = null;
  private cityLoad?: AbortController;
  private readonly mapSource = new URLSearchParams(location.search).get('map') === 'local' ? 'local' : 'online';
  private network: RoadNetwork | null = null;
  private spawnPoint = { x: 0, y: 0, z: 0 };
  private projection = new GeoProjection({ lat: CITY_PRESETS[0].lat, lon: CITY_PRESETS[0].lon });

  private keys = new Set<string>();
  private mouseDown = false;
  private projectiles: Projectile[] = [];
  private explosions: ExplosionVfx[] = [];
  private lastTime = performance.now();
  private wastedTimer = 0;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    this.gfx = new WebGPUContext(canvas);
    this.hud = new HudManager(
      hudRoot,
      {
        onSelectCity: (name, origin) => void this.loadCity(name, origin),
        onOfflineOptions: () => this.showOfflineOptions('options'),
        onSpawnVehicle: (kind) => this.spawnSpecialVehicle(kind),
        onSetEnvironment: (time: TimeOfDay, weather: WeatherKind) => this.gfx.setEnvironment(time, weather),
        onToggleMute: () => this.sound.toggleMute(),
        onCheckStreetView: () => void this.inspectStreetView(),
        onSaveMapillaryToken: (token) => this.streetView.setToken(token),
      },
      this.streetView.getSavedToken()
    );
  }

  async start(initialDistrict?: CityData): Promise<void> {
    this.hud.setLoading(true, () => gameText('init'));
    const backend = await this.gfx.init();
    this.hud.setBackend(backend);

    await this.physics.init();
    this.builder = new CityBuilder(this.gfx.scene, this.gfx.materials, this.physics);
    this.player = new PlayerController(this.gfx.scene, this.physics);
    this.npcs = new NpcManager(this.gfx.scene, this.physics);
    this.interiors = new InteriorManager(this.gfx.scene, this.physics);

    this.bindInput();

    const initial = CITY_PRESETS[0];
    if (initialDistrict) {
      this.applyCity(initialDistrict);
    } else {
      await this.loadCity(initial.name, { lat: initial.lat, lon: initial.lon });
    }

    this.gfx.renderer.setAnimationLoop(this.loop);
  }

  async loadCity(name: string, origin: LatLon, source: 'online' | 'local' = this.mapSource): Promise<void> {
    this.cityLoad?.abort();
    const { signal } = this.cityLoad = new AbortController();
    this.hud.setMapFailure(null);
    this.hud.setLoading(true, () => gameText('load', cityDisplayName(name)));
    try {
      const city = await fetchCityData(name, origin, 580, { signal, source });
      if (signal.aborted) return;
      if (!city.terrain && source === 'online') {
        this.showOfflineOptions('dem', name, origin, city);
      } else {
        this.replaceCity(city);
      }
    } catch (error) {
      if (signal.aborted) return;
      console.warn('District load failed:', error);
      this.showOfflineOptions(source === 'online' ? 'osm' : 'options', name, origin);
      if (source === 'local') this.hud.setMapStatus(() => gameText('localUnavailable'));
    }
  }

  private showOfflineOptions(reason: 'osm' | 'dem' | 'options', name = this.city?.cityName ?? CITY_PRESETS[0].name,
      origin = this.city?.origin ?? CITY_PRESETS[0], flatCity?: CityData): void {
    this.keys.clear();
    this.mouseDown = false;
    this.hud.setLoading(false);
    this.hud.setMapFailure({
      reason,
      onRetry: () => void this.loadCity(name, origin, 'online'),
      onUseEmbedded: () => void this.openOfflineDistrict(loadDemo),
      onDownload: () => {
        const link = document.createElement('a');
        link.href = monacoPackUrl;
        link.download = 'monaco-portier.json';
        link.click();
      },
      onUseDownloaded: file => void this.openOfflineDistrict(() => readOfflineDistrict(file)),
      onUseLocal: () => void this.loadCity(name, origin, 'local'),
      onContinue: flatCity ? () => this.replaceCity(flatCity)
        : this.city ? () => this.hud.setMapFailure(null) : undefined,
    });
  }

  private async openOfflineDistrict(load: () => Promise<CityData>): Promise<void> {
    this.cityLoad?.abort();
    const { signal } = this.cityLoad = new AbortController();
    this.hud.setMapStatus(null);
    try {
      const city = await load();
      if (!signal.aborted) this.replaceCity(city);
    } catch {
      if (!signal.aborted) this.hud.setMapStatus(() => gameText('invalidPack'));
    }
  }

  private replaceCity(city: CityData): void {
    this.hud.setMapFailure(null);
    this.clearProjectiles();
    if (this.interiors.isInside) this.interiors.clearRoom();
    this.player.exitVehicle();
    this.npcs.clear();
    this.applyCity(city);
  }

  private applyCity(cityData: CityData): void {
    this.city = cityData;
    this.projection = new GeoProjection(cityData.origin);
    this.gfx.setLatitude(cityData.origin.lat);
    const terrain = cityData.terrain ? new DistrictTerrain(cityData.terrain, cityData.origin) : undefined;
    const profiles = buildRoadProfiles(cityData.roads, terrain?.height);
    this.network = new RoadNetwork(cityData.roads, profiles);

    this.builder.build(cityData, profiles, terrain);
    this.hud.setCityHeader(cityData);

    // Place player on nearest drivable street near origin
    const spawnPt = this.network.getNearestDrivablePoint(0, 0, terrain?.height(0, 0) ?? 0);
    this.spawnPoint = spawnPt;
    this.player.teleport(spawnPt.x, spawnPt.y + 1.2, spawnPt.z);

    this.npcs.populate(this.network, new THREE.Vector3(spawnPt.x, spawnPt.y, spawnPt.z));
    const starterHeight = (x: number, z: number): number => {
      const distance = this.physics.castStaticRay({ x, y: spawnPt.y + 3, z }, { x: 0, y: -1, z: 0 }, 8);
      return distance === undefined ? terrain?.height(x, z) ?? spawnPt.y : spawnPt.y + 3 - distance;
    };
    const { x, z } = spawnPt;
    this.npcs.spawnVehicleNear('sports', x + 5.5, z + 3, 0, starterHeight(x + 5.5, z + 3));
    this.npcs.spawnVehicleNear('tank', x - 10, z + 10, 0.5, starterHeight(x - 10, z + 10));
    this.npcs.spawnVehicleNear('helicopter', x + 15, z - 14, 0, starterHeight(x + 15, z - 14));

    this.hud.setLoading(false);
    this.hud.showBanner(() => gameText('welcome', cityDisplayName(cityData.cityName)), 3400);
  }

  private spawnSpecialVehicle(kind: VehicleKind): void {
    if (!this.city) return;
    const p = this.player.getPosition();
    const fwdX = -Math.sin(this.player.cameraYaw);
    const fwdZ = -Math.cos(this.player.cameraYaw);
    this.npcs.spawnVehicleNear(kind, p.x + fwdX * 8, p.z + fwdZ * 8, this.player.cameraYaw, p.y - 0.9);
    this.hud.showBanner(() => gameText('delivered', vehicleDisplayName(kind)));
  }

  private async inspectStreetView(): Promise<void> {
    if (!this.city) return;
    const pos = this.player.getPosition();
    const ll = this.projection.toLatLon(pos.x, pos.z);
    const city = this.city;
    const preview = await this.streetView.fetchNearestStreetView(ll.lat, ll.lon);
    if (city !== this.city) return;
    this.hud.showStreetView(() => ({
      ...preview,
      title: cityDisplayName(city.cityName),
      subtitle: preview.id ? gameText('streetImage', preview.id) : gameText(
        preview.needsToken ? 'streetToken' : 'streetMissing', ll.lat.toFixed(5), ll.lon.toFixed(5)),
    }));
  }

  private bindInput(): void {
    window.addEventListener('keydown', (e) => {
      this.sound.unlock();
      if (this.hud.isMapFailureOpen) return;
      if (this.hud.isModalOpen) {
        if (e.code === 'Escape') this.hud.toggleModal(false);
        return;
      }
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest('select, input, textarea, [contenteditable]')) return;
      if ((e.code === 'Tab' || e.code === 'Space') && target?.closest('button, a')) return;
      if (e.code === 'Tab' && !e.shiftKey && !e.repeat) {
        e.preventDefault();
        this.hud.toggleModal(true);
        return;
      }
      if (!this.city) return;

      this.keys.add(e.code);

      if (e.code === 'Digit1') this.player.weapon = 'fist';
      if (e.code === 'Digit2') this.player.weapon = 'pistol';
      if (e.code === 'Digit3') this.player.weapon = 'smg';
      if (e.code === 'Digit4') this.player.weapon = 'rpg';

      if (e.code === 'KeyM') {
        this.hud.setMuted(this.sound.toggleMute());
      }
      if (e.code === 'KeyV') {
        void this.inspectStreetView();
      }
      if (e.code === 'KeyF') {
        this.handleVehicleToggle();
      }
      if (e.code === 'KeyE') {
        this.handlePoiInteract();
      }
      if (e.code === 'KeyG' && !e.repeat) {
        this.greetPedestrian();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    this.gfx.canvas.addEventListener('mousedown', (e) => {
      this.sound.unlock();
      if (this.hud.isModalOpen || this.hud.isMapFailureOpen || !this.city) return;
      if (e.button === 0) {
        this.mouseDown = true;
        if (!document.pointerLockElement && document.activeElement === document.body) {
          this.gfx.canvas.requestPointerLock?.();
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.hud.isModalOpen || this.hud.isMapFailureOpen || !this.city) return;
      const locked = document.pointerLockElement === this.gfx.canvas;
      if (locked || e.buttons === 2 || e.buttons === 1) {
        this.player.cameraYaw -= e.movementX * 0.0028;
        this.player.cameraPitch = THREE.MathUtils.clamp(
          this.player.cameraPitch + e.movementY * 0.0022,
          -0.25,
          0.95
        );
      }
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private handleVehicleToggle(): void {
    if (this.interiors.isInside) return;
    if (this.player.currentVehicle) {
      this.player.exitVehicle();
      return;
    }

    const pos = this.player.getPosition();
    let nearest = null;
    let bestDist = 5.5;
    for (const v of this.npcs.vehicles) {
      if (v.destroyed) continue;
      const d = v.getPosition().distanceTo(pos);
      if (d < bestDist) {
        bestDist = d;
        nearest = v;
      }
    }

    if (nearest) {
      if (nearest.driver === 'npc' || nearest.driver === 'police') {
        this.npcs.carjackVehicle(nearest);
      }
      this.player.enterVehicle(nearest);
      this.hud.showBanner(() => vehicleDisplayName(nearest.kind), 1600);
    }
  }

  private handlePoiInteract(): void {
    const pos = this.player.getPosition();

    if (this.interiors.isInside) {
      if (pos.distanceTo(this.interiors.vaultPos) < 4.2 && !this.interiors.robbedDone) {
        const res = this.interiors.tryRobObjective();
        if (res) {
          this.player.cash += res.reward;
          if (this.interiors.activePoi?.kind === 'police') {
            this.player.ammo.pistol += 60;
            this.player.ammo.smg += 120;
            this.player.ammo.rpg += 4;
          }
          this.npcs.addCrime(res.wantedGain * 85);
          this.sound.playCash();
          const kind = this.interiors.activePoi?.kind;
          const message = kind === 'bank' ? 'bankReward' : kind === 'police' ? 'policeReward' : 'shopReward';
          this.hud.showBanner(() => gameText(message, `$${res.reward.toLocaleString('en-US')}`), 3000);
        }
        return;
      }
      if (pos.distanceTo(this.interiors.exitPos) < 4.2) {
        const streetPos = this.interiors.exit();
        this.player.teleport(streetPos.x, streetPos.y, streetPos.z);
        this.sound.playPortal();
        return;
      }
      return;
    }

    if (!this.city) return;
    const nearestPoi = this.findNearestPoi(pos, 5.5);
    if (!nearestPoi) return;

    if (nearestPoi.kind === 'garage') {
      if (this.player.currentVehicle) {
        this.player.currentVehicle.hp = 140;
      }
      this.player.hp = 100;
      this.player.armor = 100;
      this.npcs.clearWanted();
      this.sound.playCash();
      this.hud.showBanner(() => gameText('repaired'), 2600);
      return;
    }

    if (nearestPoi.enterable) {
      if (this.player.currentVehicle) {
        this.player.exitVehicle();
      }
      const entryPos = this.interiors.enter(nearestPoi, pos.clone().add(new THREE.Vector3(0, 1.2, 4.5)));
      this.player.teleport(entryPos.x, entryPos.y, entryPos.z);
      this.sound.playPortal();
      this.hud.showBanner(() => gameText('entered', poiDisplayName(nearestPoi)), 2200);
    }
  }

  private findNearestPoi(pos: THREE.Vector3, maxDist: number): PoiData | null {
    if (!this.city) return null;
    let best: PoiData | null = null;
    let bestD = maxDist;
    for (const p of this.city.pois) {
      const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private loop = (): void => {
    const now = performance.now();
    const elapsed = (now - this.lastTime) / 1000;
    const dt = Math.min(0.05, elapsed);
    this.lastTime = now;

    if (!this.city) {
      this.gfx.render();
      return;
    }

    if (this.hud.isModalOpen || this.hud.isMapFailureOpen) {
      this.keys.clear();
      this.mouseDown = false;
    }

    if (this.player.wasted) {
      this.hud.setWasted(true);
      this.wastedTimer += dt;
      if (this.wastedTimer > 2.6) {
        this.wastedTimer = 0;
        this.hud.setWasted(false);
        this.npcs.clearWanted();
        if (this.interiors.isInside) this.interiors.clearRoom();
        const { x, y, z } = this.spawnPoint;
        this.player.respawn(x, y + 1.2, z);
      }
      this.gfx.render();
      return;
    }

    // Arrow key camera fallback when pointer isn't locked
    if (this.keys.has('ArrowLeft')) this.player.cameraYaw += 1.9 * dt;
    if (this.keys.has('ArrowRight')) this.player.cameraYaw -= 1.9 * dt;
    if (this.keys.has('ArrowUp')) this.player.cameraPitch = Math.max(-0.2, this.player.cameraPitch - 1.2 * dt);
    if (this.keys.has('ArrowDown')) this.player.cameraPitch = Math.min(0.95, this.player.cameraPitch + 1.2 * dt);

    // 1. Player Movement / Vehicle Control
    if (this.player.currentVehicle) {
      const v = this.player.currentVehicle;
      const throttle = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
      const steer = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
      const ascend = (this.keys.has('Space') ? 1 : 0) - (this.keys.has('ShiftLeft') || this.keys.has('ControlLeft') ? 1 : 0);

      v.updateControl(
        {
          throttle,
          steer,
          handbrake: this.keys.has('Space'),
          ascend,
          aimYaw: this.player.cameraYaw + Math.PI,
          aimPitch: this.player.cameraPitch,
        },
        dt
      );

      this.sound.updateEngine(true, v.speed / 35, v.kind === 'tank' || v.kind === 'plane' || v.kind === 'helicopter');

      // Tank / Jet / Chopper firing!
      if (this.mouseDown && v.fireCooldown <= 0 && (v.kind === 'tank' || v.kind === 'plane' || v.kind === 'helicopter')) {
        const isTank = v.kind === 'tank';
        v.fireCooldown = isTank ? 1.05 : 0.14;
        const muzzle = v.getMuzzlePosition();
        const dir = isTank
          ? v.getTurretWorldDirection()
          : new THREE.Vector3(0, 0, 1).applyQuaternion(v.getQuaternion()).normalize();

        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(isTank ? 0.28 : 0.14, 8, 8),
          CityMaterials.makeGlowNodeMaterial(isTank ? 0xff7b29 : 0x00e5ff, 2.6)
        );
        mesh.position.copy(muzzle);
        this.gfx.scene.add(mesh);
        this.projectiles.push({
          mesh,
          pos: muzzle,
          vel: dir.multiplyScalar(isTank ? 95 : 135),
          life: 2.6,
          damage: isTank ? 220 : 40,
          explosiveRadius: isTank ? 13 : 3.5,
          fromPlayer: true,
        });
        this.sound.playShot(isTank ? 'cannon' : 'smg');
        this.npcs.triggerPanicNear(this.player.getPosition(), 55);
        this.npcs.addCrime(isTank ? 80 : 35);
      }
    } else {
      this.sound.updateEngine(false, 0, false);
      this.player.updateOnFoot(this.keys, dt);
      if (this.mouseDown) {
        const fired = this.player.tryFireOnFoot(this.projectiles, (kind) => {
          if (kind === 'fist') {
            this.handleMeleePunch();
          } else {
            this.sound.playShot(kind);
            this.npcs.triggerPanicNear(this.player.getPosition(), 42);
          }
        });
        if (fired && this.player.weapon === 'rpg') {
          this.npcs.addCrime(65);
        }
      }
    }

    // 2. Step Physics & AI
    this.physics.step(dt);

    const playerPos = this.player.getPosition();
    if (this.network) {
      this.npcs.update(
        dt,
        this.network,
        playerPos,
        this.interiors.isInside,
        this.projectiles,
        (dmg) => this.player.takeDamage(dmg),
        (isCop, pedPos) => {
          this.player.cash += isCop ? 150 : 65;
          this.sound.playCash();
          this.spawnExplosion(pedPos, 1.4, false);
        }
      );
    }

    // 3. Projectiles & Explosions
    this.updateProjectiles(dt);
    this.updateExplosions(dt);

    // 4. Camera, Portals, Rain & Audio Siren
    this.player.updateCamera(this.gfx.camera, dt);
    this.builder.animatePortals(now / 1000);
    if (!this.interiors.isInside) this.builder.updateDetail(playerPos.x, playerPos.z);
    this.gfx.updateFrame(playerPos.x, playerPos.z, Math.min(0.25, elapsed), playerPos.y, this.interiors.isInside);
    this.hud.setClock(this.gfx.environment.hour);
    this.sound.updateSiren(this.npcs.wantedStars > 0 && !this.interiors.isInside, dt);

    // 5. Update Context Prompt & HUD
    this.updatePrompt(playerPos);
    const slotMap: Record<WeaponKind, number> = { fist: 1, pistol: 2, smg: 3, rpg: 4 };
    this.hud.setCrosshair(!this.player.currentVehicle || this.player.currentVehicle.kind === 'tank');
    this.hud.updateStats({
      cash: this.player.cash,
      hp: this.player.hp,
      armor: this.player.armor,
      wantedStars: this.npcs.wantedStars,
      isEvading: this.npcs.isEvading,
      weaponSlot: slotMap[this.player.weapon],
      weaponLabel: this.player.weaponLabel,
      ammo: this.player.ammo[this.player.weapon],
      vehicle: this.player.currentVehicle,
    });

    const ll = this.projection.toLatLon(playerPos.x, playerPos.z);
    this.hud.updateMinimap(
      this.city,
      playerPos.x,
      playerPos.z,
      this.player.cameraYaw,
      ll.lat,
      ll.lon,
      this.npcs.vehicles,
      this.npcs.wantedStars
    );

    this.gfx.render();
  };

  private handleMeleePunch(): void {
    const pos = this.player.getPosition();
    for (const p of this.npcs.pedestrians) {
      if (!p.alive) continue;
      if (p.pos.distanceTo(pos) < 2.4) {
        p.hp -= 45;
        if (p.hp <= 0) {
          p.alive = false;
          this.player.cash += p.isCop ? 150 : 60;
          this.sound.playCash();
          this.npcs.addCrime(p.isCop ? 95 : 50);
        }
        break;
      }
    }
  }

  private greetPedestrian(): void {
    if (this.player.currentVehicle || this.player.wasted || this.interiors.isInside) return;
    const pedestrian = this.npcs.findGreetingTarget(this.player.getPosition());
    if (!pedestrian) return;
    let destination: PoiData | undefined;
    let distance = 65;
    for (const poi of this.city?.pois ?? []) {
      const nearby = Math.hypot(pedestrian.pos.x - poi.x, pedestrian.pos.z - poi.z);
      if (nearby < 5 || nearby >= distance) continue;
      destination = poi;
      distance = nearby;
    }
    this.player.greetAt(pedestrian.pos);
    this.npcs.greet(pedestrian, destination);
    this.hud.showBanner(() => destination ? gameText('directions', poiDisplayName(destination)) : gameText('greeting'), 2400);
  }

  private updatePrompt(playerPos: THREE.Vector3): void {
    if (this.interiors.isInside) {
      if (playerPos.distanceTo(this.interiors.vaultPos) < 4.2 && !this.interiors.robbedDone) {
        this.hud.setPrompt(() => gameText('rob'));
        return;
      }
      if (playerPos.distanceTo(this.interiors.exitPos) < 4.2) {
        this.hud.setPrompt(() => gameText('exit'));
        return;
      }
      this.hud.setPrompt(null);
      return;
    }

    if (!this.player.currentVehicle) {
      for (const v of this.npcs.vehicles) {
        if (!v.destroyed && v.getPosition().distanceTo(playerPos) < 4.8) {
          const action = v.driver === 'npc' || v.driver === 'police' ? 'takeVehicle' : 'enterVehicle';
          this.hud.setPrompt(() => gameText(action, vehicleDisplayName(v.kind)));
          return;
        }
      }
    }

    const poi = this.findNearestPoi(playerPos, 5.5);
    if (poi) {
      if (poi.kind === 'garage') {
        this.hud.setPrompt(() => gameText('garage', poiDisplayName(poi)));
      } else if (poi.enterable) {
        this.hud.setPrompt(() => gameText('poi', poiDisplayName(poi)));
      } else {
        this.hud.setPrompt(null);
      }
      return;
    }

    this.hud.setPrompt(!this.player.currentVehicle && !this.player.wasted && this.npcs.findGreetingTarget(playerPos)
      ? () => gameText('greet') : null);
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      pr.pos.addScaledVector(pr.vel, dt);
      pr.mesh.position.copy(pr.pos);

      let hit = pr.life <= 0 || pr.pos.y <= 0.1;

      if (!hit && pr.fromPlayer) {
        // Hit pedestrians
        for (const ped of this.npcs.pedestrians) {
          if (!ped.alive) continue;
          if (Math.hypot(ped.pos.x - pr.pos.x, ped.pos.z - pr.pos.z) < 1.1 && pr.pos.y < 2.2) {
            ped.hp -= pr.damage;
            hit = true;
            if (ped.hp <= 0) {
              ped.alive = false;
              this.player.cash += ped.isCop ? 150 : 65;
              this.sound.playCash();
              this.npcs.addCrime(ped.isCop ? 100 : 55);
            }
            break;
          }
        }
        // Hit vehicles
        if (!hit) {
          for (const v of this.npcs.vehicles) {
            if (v.driver === 'player' || v.destroyed) continue;
            if (v.getPosition().distanceTo(pr.pos) < 2.4) {
              hit = true;
              const blewUp = v.damage(pr.damage);
              this.npcs.addCrime(45);
              if (blewUp) {
                this.spawnExplosion(v.getPosition(), 8, true);
              }
              break;
            }
          }
        }
      } else if (!hit && !pr.fromPlayer) {
        if (pr.pos.distanceTo(this.player.getPosition()) < 1.8) {
          hit = true;
          this.player.takeDamage(pr.damage);
        }
      }

      if (hit) {
        if (pr.explosiveRadius > 0) {
          this.spawnExplosion(pr.pos, pr.explosiveRadius, true);
        }
        this.gfx.scene.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private spawnExplosion(pos: THREE.Vector3, radius: number, damageArea: boolean): void {
    if (damageArea) {
      this.sound.playExplosion();
      this.npcs.triggerPanicNear(pos, radius * 4);

      for (const ped of this.npcs.pedestrians) {
        if (ped.alive && ped.pos.distanceTo(pos) < radius) {
          ped.hp = 0;
          ped.alive = false;
          this.player.cash += ped.isCop ? 150 : 65;
          this.npcs.addCrime(ped.isCop ? 100 : 60);
        }
      }

      for (const v of this.npcs.vehicles) {
        const vp = v.getPosition();
        const d = vp.distanceTo(pos);
        if (d < radius && v.driver !== 'player') {
          const impulse = vp.clone().sub(pos).normalize().multiplyScalar(14000);
          impulse.y = 9500;
          v.body.applyImpulse(impulse, true);
          v.damage(110);
        }
      }
    }

    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(0.8, radius * 0.4), 12, 12),
      CityMaterials.makeGlowNodeMaterial(damageArea ? 0xff6b2c : 0xff2e4c, 2.8)
    );
    sphere.position.copy(pos);
    this.gfx.scene.add(sphere);
    this.explosions.push({ mesh: sphere, age: 0, maxAge: 0.42 });
  }

  private updateExplosions(dt: number): void {
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.age += dt;
      const t = ex.age / ex.maxAge;
      const s = 1 + t * 2.5;
      ex.mesh.scale.set(s, s, s);
      if (ex.age >= ex.maxAge) {
        this.gfx.scene.remove(ex.mesh);
        ex.mesh.geometry.dispose();
        this.explosions.splice(i, 1);
      }
    }
  }

  private clearProjectiles(): void {
    for (const p of this.projectiles) {
      this.gfx.scene.remove(p.mesh);
    }
    this.projectiles = [];
  }
}
