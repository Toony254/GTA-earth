import * as THREE from 'three/webgpu';
import { WebGPUContext } from './renderer/WebGPUContext';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { CityBuilder } from './world/CityBuilder';
import { RoadNetwork } from './world/RoadNetwork';
import { fetchCityData } from './world/OsmFetcher';
import { CITY_PRESETS } from './world/Geocoder';
import { GeoProjection } from './world/GeoProjection';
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
  private network: RoadNetwork | null = null;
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
        onSpawnVehicle: (kind) => this.spawnSpecialVehicle(kind),
        onSetEnvironment: (time: TimeOfDay, weather: WeatherKind) => this.gfx.setEnvironment(time, weather),
        onToggleMute: () => this.sound.toggleMute(),
        onCheckStreetView: () => void this.inspectStreetView(),
        onSaveMapillaryToken: (token) => this.streetView.setToken(token),
      },
      this.streetView.getSavedToken()
    );
  }

  async start(): Promise<void> {
    this.hud.setLoading(true, 'Initializing WebGPU Renderer & Rapier3D WASM...');
    const backend = await this.gfx.init();
    this.hud.setBackend(backend);

    await this.physics.init();
    this.builder = new CityBuilder(this.gfx.scene, this.gfx.materials, this.physics);
    this.player = new PlayerController(this.gfx.scene, this.physics);
    this.npcs = new NpcManager(this.gfx.scene, this.physics);
    this.interiors = new InteriorManager(this.gfx.scene, this.physics);

    this.bindInput();

    const initial = CITY_PRESETS[0]; // Tokyo Shibuya
    await this.loadCity(initial.name, { lat: initial.lat, lon: initial.lon });

    this.gfx.renderer.setAnimationLoop(this.loop);
  }

  async loadCity(name: string, origin: LatLon): Promise<void> {
    this.hud.setLoading(true, `Streaming real OpenStreetMap vectors for ${name}...`);
    this.clearProjectiles();
    if (this.interiors.isInside) {
      this.interiors.clearRoom();
    }
    this.player.exitVehicle();
    this.npcs.clear();

    const cityData = await fetchCityData(name, origin, 580, (msg) => this.hud.setLoading(true, msg));
    this.city = cityData;
    this.projection = new GeoProjection(cityData.origin);
    this.network = new RoadNetwork(cityData.roads);

    this.builder.build(cityData);
    this.hud.setCityHeader(cityData);

    // Place player on nearest drivable street near origin
    const spawnPt = this.network.getNearestDrivablePoint(0, 0);
    this.player.teleport(spawnPt.x, 2.5, spawnPt.z);

    // Spawn starter fleet around player so cars, tank & chopper/jet are immediately accessible!
    this.npcs.populate(this.network, new THREE.Vector3(spawnPt.x, 0, spawnPt.z));
    this.npcs.spawnVehicleNear('sports', spawnPt.x + 5.5, spawnPt.z + 3, 0);
    this.npcs.spawnVehicleNear('tank', spawnPt.x - 10, spawnPt.z + 10, 0.5);
    this.npcs.spawnVehicleNear('helicopter', spawnPt.x + 15, spawnPt.z - 14, 0);

    this.hud.setLoading(false);
    this.hud.showBanner(`WELCOME TO ${cityData.cityName.toUpperCase()}`, 3400);
  }

  private spawnSpecialVehicle(kind: VehicleKind): void {
    const p = this.player.getPosition();
    const fwdX = -Math.sin(this.player.cameraYaw);
    const fwdZ = -Math.cos(this.player.cameraYaw);
    const v = this.npcs.spawnVehicleNear(kind, p.x + fwdX * 8, p.z + fwdZ * 8, this.player.cameraYaw);
    this.hud.showBanner(`${v.label.toUpperCase()} DELIVERED`);
  }

  private async inspectStreetView(): Promise<void> {
    const pos = this.player.getPosition();
    const ll = this.projection.toLatLon(pos.x, pos.z);
    const label = this.city?.cityName ?? 'Current Location';
    const preview = await this.streetView.fetchNearestStreetView(ll.lat, ll.lon, label);
    this.hud.showStreetView(preview);
  }

  private bindInput(): void {
    window.addEventListener('keydown', (e) => {
      this.sound.unlock();
      if (e.code === 'Tab') {
        e.preventDefault();
        this.hud.toggleModal();
        return;
      }

      if (this.hud.isModalOpen) return;

      this.keys.add(e.code);

      if (e.code === 'Digit1') this.player.weapon = 'fist';
      if (e.code === 'Digit2') this.player.weapon = 'pistol';
      if (e.code === 'Digit3') this.player.weapon = 'smg';
      if (e.code === 'Digit4') this.player.weapon = 'rpg';

      if (e.code === 'KeyM') {
        this.sound.toggleMute();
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
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    this.gfx.canvas.addEventListener('mousedown', (e) => {
      this.sound.unlock();
      if (this.hud.isModalOpen) return;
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
      if (this.hud.isModalOpen) return;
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
      this.hud.showBanner(nearest.label.toUpperCase(), 1600);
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
          this.hud.showBanner(res.label, 3000);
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
      this.hud.showBanner('PAY & SPRAY · REPAIRED & WANTED CLEARED', 2600);
      return;
    }

    if (nearestPoi.enterable) {
      if (this.player.currentVehicle) {
        this.player.exitVehicle();
      }
      const entryPos = this.interiors.enter(nearestPoi, pos.clone().add(new THREE.Vector3(0, 1.2, 4.5)));
      this.player.teleport(entryPos.x, entryPos.y, entryPos.z);
      this.sound.playPortal();
      this.hud.showBanner(`ENTERED ${nearestPoi.name.toUpperCase()}`, 2200);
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
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.player.wasted) {
      this.hud.setWasted(true);
      this.wastedTimer += dt;
      if (this.wastedTimer > 2.6) {
        this.wastedTimer = 0;
        this.hud.setWasted(false);
        this.npcs.clearWanted();
        if (this.interiors.isInside) this.interiors.clearRoom();
        this.player.respawn();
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
    this.gfx.updateFrame(playerPos.x, playerPos.z, dt);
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

  private updatePrompt(playerPos: THREE.Vector3): void {
    if (this.interiors.isInside) {
      if (playerPos.distanceTo(this.interiors.vaultPos) < 4.2 && !this.interiors.robbedDone) {
        this.hud.setPrompt('Press [E] to Rob Vault / Cash Register');
        return;
      }
      if (playerPos.distanceTo(this.interiors.exitPos) < 4.2) {
        this.hud.setPrompt('Press [E] to Exit to Street');
        return;
      }
      this.hud.setPrompt(null);
      return;
    }

    if (!this.player.currentVehicle) {
      for (const v of this.npcs.vehicles) {
        if (!v.destroyed && v.getPosition().distanceTo(playerPos) < 4.8) {
          const action = v.driver === 'npc' || v.driver === 'police' ? 'Carjack' : 'Enter';
          this.hud.setPrompt(`Press [F] to ${action} ${v.label}`);
          return;
        }
      }
    }

    const poi = this.findNearestPoi(playerPos, 5.5);
    if (poi) {
      if (poi.kind === 'garage') {
        this.hud.setPrompt(`Press [E] for ${poi.name} (Repair & Clear Wanted)`);
      } else if (poi.enterable) {
        this.hud.setPrompt(`Press [E] to Enter ${poi.name}`);
      }
      return;
    }

    this.hud.setPrompt(null);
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
