import type { CityData, LatLon, PoiKind, TimeOfDay, VehicleKind, WeatherKind } from '../types';
import { CITY_PRESETS, searchCityNominatim } from '../world/Geocoder';
import type { Vehicle } from '../vehicles/Vehicle';
import type { StreetViewPreview } from '../world/StreetViewService';

export interface HudCallbacks {
  onSelectCity: (name: string, origin: LatLon) => void;
  onSpawnVehicle: (kind: VehicleKind) => void;
  onSetEnvironment: (time: TimeOfDay, weather: WeatherKind) => void;
  onToggleMute: () => boolean;
  onCheckStreetView: () => void;
  onSaveMapillaryToken: (token: string) => void;
}

const POI_BADGE: Record<PoiKind, { color: string; glyph: string }> = {
  bank: { color: '#ffd166', glyph: '$' },
  shop: { color: '#00e5ff', glyph: 'S' },
  police: { color: '#3b82f6', glyph: 'P' },
  garage: { color: '#ff2e88', glyph: 'G' },
  hospital: { color: '#38e54d', glyph: '+' },
  aeroway: { color: '#a855f7', glyph: '✈' },
};

export class HudManager {
  private cityTitleEl!: HTMLElement;
  private citySubEl!: HTMLElement;
  private backendChipEl!: HTMLElement;
  private cashEl!: HTMLElement;
  private starEls: HTMLElement[] = [];
  private hpBarEl!: HTMLElement;
  private armorBarEl!: HTMLElement;
  private weaponSlotEl!: HTMLElement;
  private weaponNameEl!: HTMLElement;
  private vehicleHudEl!: HTMLElement;
  private vehicleNameEl!: HTMLElement;
  private vehicleSpeedEl!: HTMLElement;
  private promptEl!: HTMLElement;
  private bannerEl!: HTMLElement;
  private minimapWrapEl!: HTMLElement;
  private minimapCtx!: CanvasRenderingContext2D;
  private minimapCoordsEl!: HTMLElement;
  private crosshairEl!: HTMLElement;
  private modalEl!: HTMLElement;
  private loadingEl!: HTMLElement;
  private loadingTextEl!: HTMLElement;
  private wastedEl!: HTMLElement;
  private streetViewEl!: HTMLElement;
  private muteBtnEl!: HTMLButtonElement;

  private currentTime: TimeOfDay = 'sunset';
  private currentWeather: WeatherKind = 'clear';
  private bannerTimeout = 0;

  constructor(private root: HTMLElement, private cb: HudCallbacks, initialMapillaryToken: string) {
    this.renderDom(initialMapillaryToken);
  }

  private renderDom(initialToken: string): void {
    this.root.innerHTML = `
      <div id="crosshair"></div>

      <div class="hud-city-pill">
        <div>
          <div class="city-badge-title" id="hud-city-title">GTA: EARTH</div>
          <div class="city-badge-sub" id="hud-city-sub">Loading world...</div>
        </div>
        <span class="backend-chip" id="hud-backend">WebGPU</span>
        <button class="btn-pill" id="btn-open-city" title="Change City / Spawn (Tab)">🌍 City / Menu [Tab]</button>
        <button class="btn-pill" id="btn-streetview" title="Inspect Street View (V)">📷 Street [V]</button>
        <button class="btn-pill" id="btn-mute" title="Mute Audio (M)">🔊</button>
      </div>

      <div class="hud-stats">
        <div class="hud-cash" id="hud-cash">$1,250</div>
        <div class="hud-stars" id="hud-stars">
          <span class="hud-star">★</span>
          <span class="hud-star">★</span>
          <span class="hud-star">★</span>
          <span class="hud-star">★</span>
          <span class="hud-star">★</span>
        </div>
        <div class="hud-bars">
          <div class="bar-row">
            <span class="bar-label">HP</span>
            <div class="bar-track"><div class="bar-fill hp" id="bar-hp" style="width:100%"></div></div>
          </div>
          <div class="bar-row">
            <span class="bar-label">ARM</span>
            <div class="bar-track"><div class="bar-fill armor" id="bar-armor" style="width:60%"></div></div>
          </div>
        </div>
        <div class="hud-weapon">
          <span class="hud-weapon-slot" id="hud-weapon-slot">[2]</span>
          <span id="hud-weapon-name">9mm Pistol · 120</span>
        </div>
      </div>

      <div class="minimap-wrap" id="minimap-wrap">
        <canvas id="minimap-canvas" width="210" height="210"></canvas>
        <div class="minimap-label">
          <span id="minimap-coords">0.0000, 0.0000</span>
          <span>N ▲</span>
        </div>
      </div>

      <div class="controls-hint">
        <kbd>WASD</kbd> Move / Drive &nbsp;·&nbsp; <kbd>Space</kbd> Jump / Drift / Ascend &nbsp;·&nbsp; <kbd>Shift</kbd> Sprint / Descend<br/>
        <kbd>F</kbd> Enter / Carjack Vehicle &nbsp;·&nbsp; <kbd>E</kbd> Enter / Rob Building &nbsp;·&nbsp; <kbd>Click</kbd> Aim & Fire &nbsp;·&nbsp; <kbd>1-4</kbd> Weapons &nbsp;·&nbsp; <kbd>Tab</kbd> City & Spawn
      </div>

      <div class="vehicle-hud" id="vehicle-hud">
        <div class="vehicle-name" id="vehicle-name">VIPER GT</div>
        <div class="vehicle-speed" id="vehicle-speed">0 <span>KM/H</span></div>
      </div>

      <div class="action-prompt" id="action-prompt"></div>
      <div class="mission-banner" id="mission-banner"></div>

      <div class="streetview-toast" id="streetview-toast"></div>

      <div class="wasted-overlay" id="wasted-overlay">
        <div class="wasted-text">WASTED</div>
        <div style="color:#ffd1d6;font-size:14px;">Respawning at city center...</div>
      </div>

      <div class="loading-overlay" id="loading-overlay">
        <div class="spinner"></div>
        <div style="font-family:'Bebas Neue',sans-serif;font-size:28px;letter-spacing:2px;">BUILDING REAL-WORLD CITY</div>
        <div id="loading-text" style="font-size:13px;color:#9aa8c2;">Initializing WebGPU & Physics...</div>
      </div>

      <div class="modal-backdrop" id="city-modal">
        <div class="city-modal">
          <div class="modal-header">
            <div class="modal-title">GTA: EARTH · ANY CITY SANDBOX</div>
            <button class="btn-pill" id="btn-close-modal">✕ Close [Tab]</button>
          </div>

          <div class="modal-section-label">Teleport to Any Real City or Coordinates (lat, lon)</div>
          <div class="search-row">
            <input class="search-input" id="city-search-input" placeholder="Try: Seoul Gangnam, Rio Copacabana, Berlin, or 35.6595, 139.7004" />
            <button class="btn-primary" id="btn-city-search">Search & Go</button>
          </div>
          <div class="search-results" id="city-search-results"></div>

          <div class="modal-section-label">Featured World Cities</div>
          <div class="preset-grid" id="preset-grid"></div>

          <div class="modal-section-label">Quick Vehicle Drop (Near Player)</div>
          <div class="toolbar-row">
            <button class="btn-pill" data-spawn="sports">🏎️ Sports Car</button>
            <button class="btn-pill" data-spawn="police">🚓 Police Cruiser</button>
            <button class="btn-pill" data-spawn="tank">🛡️ Rhino Tank</button>
            <button class="btn-pill" data-spawn="plane">✈️ Strike Jet</button>
            <button class="btn-pill" data-spawn="helicopter">🚁 Attack Heli</button>
          </div>

          <div class="modal-section-label">WebGPU Atmosphere & Weather (TSL Shaders)</div>
          <div class="toolbar-row">
            <button class="btn-pill" data-time="day">☀️ Day</button>
            <button class="btn-pill" data-time="sunset">🌇 Vice Sunset</button>
            <button class="btn-pill" data-time="night">🌃 Neon Night</button>
            <button class="btn-pill" data-weather="clear">🌤️ Clear</button>
            <button class="btn-pill" data-weather="rain">🌧️ Wet Rain</button>
          </div>

          <div class="modal-section-label">Optional Mapillary Street View Token (For Real Street Photos)</div>
          <div class="search-row" style="margin-bottom:0;">
            <input class="search-input" id="mapillary-token-input" placeholder="Paste Mapillary client token (optional)" value="${initialToken}" />
            <button class="btn-pill" id="btn-save-token">Save Token</button>
          </div>
        </div>
      </div>
    `;

    this.cityTitleEl = document.getElementById('hud-city-title')!;
    this.citySubEl = document.getElementById('hud-city-sub')!;
    this.backendChipEl = document.getElementById('hud-backend')!;
    this.cashEl = document.getElementById('hud-cash')!;
    this.starEls = Array.from(document.querySelectorAll('#hud-stars .hud-star'));
    this.hpBarEl = document.getElementById('bar-hp')!;
    this.armorBarEl = document.getElementById('bar-armor')!;
    this.weaponSlotEl = document.getElementById('hud-weapon-slot')!;
    this.weaponNameEl = document.getElementById('hud-weapon-name')!;
    this.vehicleHudEl = document.getElementById('vehicle-hud')!;
    this.vehicleNameEl = document.getElementById('vehicle-name')!;
    this.vehicleSpeedEl = document.getElementById('vehicle-speed')!;
    this.promptEl = document.getElementById('action-prompt')!;
    this.bannerEl = document.getElementById('mission-banner')!;
    this.minimapWrapEl = document.getElementById('minimap-wrap')!;
    this.minimapCtx = (document.getElementById('minimap-canvas') as HTMLCanvasElement).getContext('2d')!;
    this.minimapCoordsEl = document.getElementById('minimap-coords')!;
    this.crosshairEl = document.getElementById('crosshair')!;
    this.modalEl = document.getElementById('city-modal')!;
    this.loadingEl = document.getElementById('loading-overlay')!;
    this.loadingTextEl = document.getElementById('loading-text')!;
    this.wastedEl = document.getElementById('wasted-overlay')!;
    this.streetViewEl = document.getElementById('streetview-toast')!;
    this.muteBtnEl = document.getElementById('btn-mute') as HTMLButtonElement;

    this.bindEvents();
  }

  private bindEvents(): void {
    const presetGrid = document.getElementById('preset-grid')!;
    for (const preset of CITY_PRESETS) {
      const btn = document.createElement('button');
      btn.className = 'preset-card';
      btn.innerHTML = `<strong>${preset.name}</strong><span>${preset.tagline}</span>`;
      btn.addEventListener('click', () => {
        this.toggleModal(false);
        this.cb.onSelectCity(preset.name, { lat: preset.lat, lon: preset.lon });
      });
      presetGrid.appendChild(btn);
    }

    document.getElementById('btn-open-city')!.addEventListener('click', () => this.toggleModal(true));
    document.getElementById('btn-close-modal')!.addEventListener('click', () => this.toggleModal(false));
    document.getElementById('btn-streetview')!.addEventListener('click', () => this.cb.onCheckStreetView());
    this.muteBtnEl.addEventListener('click', () => {
      const muted = this.cb.onToggleMute();
      this.muteBtnEl.textContent = muted ? '🔇' : '🔊';
    });

    const input = document.getElementById('city-search-input') as HTMLInputElement;
    const resultsBox = document.getElementById('city-search-results')!;
    const runSearch = async () => {
      const q = input.value.trim();
      if (!q) return;
      resultsBox.innerHTML = `<div style="font-size:12px;color:#9aa8c2;">Searching OpenStreetMap Nominatim...</div>`;
      try {
        const candidates = await searchCityNominatim(q);
        if (candidates.length === 0) {
          resultsBox.innerHTML = `<div style="font-size:12px;color:#ff8a8a;">No location found. Try "Paris" or "35.6595, 139.7004".</div>`;
          return;
        }
        resultsBox.innerHTML = '';
        for (const c of candidates) {
          const item = document.createElement('button');
          item.className = 'search-result-item';
          item.textContent = `${c.displayName} (${c.lat.toFixed(4)}, ${c.lon.toFixed(4)})`;
          item.addEventListener('click', () => {
            this.toggleModal(false);
            resultsBox.innerHTML = '';
            this.cb.onSelectCity(c.displayName.split(',')[0], { lat: c.lat, lon: c.lon });
          });
          resultsBox.appendChild(item);
        }
      } catch {
        resultsBox.innerHTML = `<div style="font-size:12px;color:#ff8a8a;">Search unavailable offline. Enter raw lat, lon coordinates (e.g. 35.6595, 139.7004).</div>`;
      }
    };

    document.getElementById('btn-city-search')!.addEventListener('click', runSearch);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void runSearch();
    });

    document.querySelectorAll<HTMLButtonElement>('[data-spawn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.spawn as VehicleKind;
        this.toggleModal(false);
        this.cb.onSpawnVehicle(kind);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-time]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.currentTime = btn.dataset.time as TimeOfDay;
        this.cb.onSetEnvironment(this.currentTime, this.currentWeather);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.currentWeather = btn.dataset.weather as WeatherKind;
        this.cb.onSetEnvironment(this.currentTime, this.currentWeather);
      });
    });

    document.getElementById('btn-save-token')!.addEventListener('click', () => {
      const tokenInput = document.getElementById('mapillary-token-input') as HTMLInputElement;
      this.cb.onSaveMapillaryToken(tokenInput.value);
      this.showBanner('MAPILLARY TOKEN SAVED');
    });
  }

  get isModalOpen(): boolean {
    return this.modalEl.classList.contains('open');
  }

  toggleModal(force?: boolean): boolean {
    const next = force ?? !this.isModalOpen;
    this.modalEl.classList.toggle('open', next);
    if (next && document.pointerLockElement) {
      document.exitPointerLock();
    }
    return next;
  }

  setBackend(backend: 'WebGPU' | 'WebGL2'): void {
    this.backendChipEl.textContent = backend;
    this.backendChipEl.classList.toggle('webgl', backend === 'WebGL2');
  }

  setCityHeader(city: CityData): void {
    this.cityTitleEl.textContent = city.cityName;
    const srcLabel = city.source === 'osm' ? 'OSM LIVE' : city.source === 'cache' ? 'OSM CACHED' : 'PROCEDURAL';
    this.citySubEl.textContent = `${city.origin.lat.toFixed(4)}, ${city.origin.lon.toFixed(4)} · ${srcLabel} (${city.buildings.length} bldgs)`;
  }

  setLoading(visible: boolean, msg = 'Loading...'): void {
    this.loadingEl.classList.toggle('visible', visible);
    this.loadingTextEl.textContent = msg;
  }

  setWasted(visible: boolean): void {
    this.wastedEl.classList.toggle('visible', visible);
  }

  setCrosshair(active: boolean): void {
    this.crosshairEl.classList.toggle('active', active);
  }

  setPrompt(text: string | null): void {
    if (text) {
      this.promptEl.textContent = text;
      this.promptEl.classList.add('visible');
    } else {
      this.promptEl.classList.remove('visible');
    }
  }

  showBanner(text: string, durationMs = 2800): void {
    this.bannerEl.textContent = text;
    this.bannerEl.classList.add('visible');
    window.clearTimeout(this.bannerTimeout);
    this.bannerTimeout = window.setTimeout(() => {
      this.bannerEl.classList.remove('visible');
    }, durationMs);
  }

  showStreetView(preview: StreetViewPreview): void {
    this.streetViewEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="font-size:12px;color:#00e5ff;">${preview.title}</strong>
        <button id="close-sv" style="background:none;border:none;color:#aaa;cursor:pointer;">✕</button>
      </div>
      <div style="font-size:11px;color:#c7d2e6;margin-top:3px;">${preview.subtitle}</div>
      ${preview.imageUrl ? `<img src="${preview.imageUrl}" alt="Street View" />` : ''}
    `;
    this.streetViewEl.classList.add('visible');
    document.getElementById('close-sv')?.addEventListener('click', () => {
      this.streetViewEl.classList.remove('visible');
    });
  }

  updateStats(opts: {
    cash: number;
    hp: number;
    armor: number;
    wantedStars: number;
    isEvading: boolean;
    weaponSlot: number;
    weaponLabel: string;
    ammo: number;
    vehicle: Vehicle | null;
  }): void {
    this.cashEl.textContent = `$${opts.cash.toLocaleString()}`;
    this.hpBarEl.style.width = `${Math.max(0, Math.min(100, opts.hp))}%`;
    this.armorBarEl.style.width = `${Math.max(0, Math.min(100, opts.armor))}%`;
    this.weaponSlotEl.textContent = `[${opts.weaponSlot}]`;
    this.weaponNameEl.textContent =
      opts.ammo === Infinity ? opts.weaponLabel : `${opts.weaponLabel} · ${opts.ammo}`;

    this.starEls.forEach((el, idx) => {
      const lit = idx < opts.wantedStars;
      el.classList.toggle('lit', lit);
      el.classList.toggle('evading', lit && opts.isEvading);
    });
    this.minimapWrapEl.classList.toggle('wanted-flash', opts.wantedStars > 0);

    if (opts.vehicle) {
      this.vehicleHudEl.classList.add('visible');
      this.vehicleNameEl.textContent = opts.vehicle.label;
      const kmh = Math.round(Math.abs(opts.vehicle.speed) * 3.6);
      const alt = Math.round(Math.max(0, opts.vehicle.getPosition().y - 1));
      const altText =
        opts.vehicle.kind === 'plane' || opts.vehicle.kind === 'helicopter'
          ? ` · ALT ${alt}m`
          : '';
      this.vehicleSpeedEl.innerHTML = `${kmh} <span>KM/H${altText}</span>`;
    } else {
      this.vehicleHudEl.classList.remove('visible');
    }
  }

  updateMinimap(
    city: CityData | null,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    lat: number,
    lon: number,
    vehicles: Vehicle[],
    wantedStars: number
  ): void {
    this.minimapCoordsEl.textContent = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    const ctx = this.minimapCtx;
    const size = 210;
    const half = size / 2;
    const scale = 0.45; // pixels per meter

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0c1320';
    ctx.fillRect(0, 0, size, size);

    if (!city) return;

    const toMini = (wx: number, wz: number): [number, number] => [
      half + (wx - playerX) * scale,
      half + (wz - playerZ) * scale,
    ];

    // Areas
    for (const a of city.areas) {
      if (a.polygon.length < 3) continue;
      ctx.fillStyle = a.kind === 'water' ? '#103b5e' : '#193b29';
      ctx.beginPath();
      const [sx, sy] = toMini(a.polygon[0][0], a.polygon[0][1]);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < a.polygon.length; i++) {
        const [px, py] = toMini(a.polygon[i][0], a.polygon[i][1]);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Roads
    ctx.strokeStyle = '#334155';
    for (const r of city.roads) {
      if (r.points.length < 2) continue;
      ctx.lineWidth = Math.max(1.5, r.width * scale * 0.65);
      ctx.beginPath();
      const [sx, sy] = toMini(r.points[0][0], r.points[0][1]);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < r.points.length; i++) {
        const [px, py] = toMini(r.points[i][0], r.points[i][1]);
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Nearby buildings
    ctx.fillStyle = '#1f293b';
    for (const b of city.buildings) {
      if (Math.abs(b.center[0] - playerX) > 250 || Math.abs(b.center[1] - playerZ) > 250) continue;
      const [bx, by] = toMini(b.center[0], b.center[1]);
      const bw = Math.max(3, b.width * scale);
      const bd = Math.max(3, b.depth * scale);
      ctx.fillRect(bx - bw / 2, by - bd / 2, bw, bd);
    }

    // POIs
    ctx.font = 'bold 10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const poi of city.pois) {
      const [px, py] = toMini(poi.x, poi.z);
      if (px < -10 || px > size + 10 || py < -10 || py > size + 10) continue;
      const badge = POI_BADGE[poi.kind];
      ctx.fillStyle = badge.color;
      ctx.beginPath();
      ctx.arc(px, py, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#070a10';
      ctx.fillText(badge.glyph, px, py + 0.5);
    }

    // Vehicles & Police Blips
    const pulseBlue = Math.floor(performance.now() / 250) % 2 === 0;
    for (const v of vehicles) {
      if (v.destroyed || v.driver === 'player') continue;
      const vp = v.getPosition();
      const [vx, vy] = toMini(vp.x, vp.z);
      if (vx < 0 || vx > size || vy < 0 || vy > size) continue;
      if (v.driver === 'police' && wantedStars > 0) {
        ctx.fillStyle = pulseBlue ? '#3b82f6' : '#ff3b3b';
        ctx.beginPath();
        ctx.arc(vx, vy, 4.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = v.kind === 'tank' || v.kind === 'plane' || v.kind === 'helicopter' ? '#f59e0b' : '#94a3b8';
        ctx.fillRect(vx - 2, vy - 2, 4, 4);
      }
    }

    // Player Arrow
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-playerYaw + Math.PI);
    ctx.fillStyle = '#00e5ff';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
