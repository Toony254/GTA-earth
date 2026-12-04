import type { CityData, LatLon, PoiKind, TimeOfDay, VehicleKind, WeatherKind } from '../types';
import { CITY_PRESETS, searchLocalPlaces } from '../world/Geocoder';
import type { Vehicle } from '../vehicles/Vehicle';
import type { StreetViewPreview } from '../world/StreetViewService';
import { cityDisplayName, getLocale, onLocaleChange, setLocale, t, vehicleDisplayName, type MessageKey } from './i18n';

export interface MapFailure {
  reason: 'osm' | 'dem' | 'options';
  onRetry: () => void;
  onUseEmbedded: () => void;
  onDownload: () => void;
  onUseDownloaded: (file: File) => void;
  onUseLocal?: () => void;
  onContinue?: () => void;
}

type Text = string | (() => string);
const resolveText = (text: Text): string => typeof text === 'function' ? text() : text;
const localeSelect = `<select class="btn-pill hud-language" data-i18n-label="language">
  <option value="en" lang="en">English</option><option value="zh-CN" lang="zh-CN">简体中文</option>
</select>`;

export interface HudCallbacks {
  onSelectCity: (name: string, origin: LatLon) => void;
  onSpawnVehicle: (kind: VehicleKind) => void;
  onSetEnvironment: (time: TimeOfDay, weather: WeatherKind) => void;
  onToggleMute: () => boolean;
  onCheckStreetView: () => void;
  onSaveMapillaryToken: (token: string) => void;
  onOfflineOptions?: () => void;
}

const controlsMarkup = `
      <span><kbd>WASD</kbd> <span data-i18n="move"></span></span>
      <span><kbd>Space</kbd> <span data-i18n="jump"></span></span>
      <span><kbd>Shift</kbd> <span data-i18n="sprint"></span></span>
      <span><kbd>F</kbd> <span data-i18n="vehicleAction"></span></span>
      <span><kbd>E</kbd> <span data-i18n="buildingAction"></span></span>
      <span><kbd>G</kbd> <span data-i18n="greetAction"></span></span>
      <span><kbd data-i18n="clickKey"></kbd> <span data-i18n="aim"></span></span>
      <span><kbd>1–4</kbd> <span data-i18n="weapons"></span></span>
      <span><kbd>Tab</kbd> <span data-i18n="menuAction"></span></span>`;

const POI_BADGE: Record<PoiKind, { color: string; glyph: string }> = {
  bank: { color: '#ffd166', glyph: '$' },
  shop: { color: '#00e5ff', glyph: 'S' },
  police: { color: '#3b82f6', glyph: 'P' },
  garage: { color: '#ff2e88', glyph: 'G' },
  hospital: { color: '#38e54d', glyph: '+' },
  aeroway: { color: '#a855f7', glyph: '✈' },
};

const PRESET_TAGLINES_ZH: Record<string, string> = {
  portier: '拉沃托大道与斯佩吕格大道交汇', shibuya: '霓虹十字路口与密集街巷',
  'times-square': '方格街道与摩天大楼', lujiazui: '超高层建筑与黄浦江滨',
  miami: '海滨沙滩与林荫大道', paris: '奥斯曼式大道与环岛',
  london: '老街巷与历史广场', luxembourg: '桥梁与欧洲老城',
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

  private promptEl!: HTMLElement;
  private bannerEl!: HTMLElement;
  private minimapWrapEl!: HTMLElement;
  private minimapCtx!: CanvasRenderingContext2D;
  private minimapCoordsEl!: HTMLElement;
  private crosshairEl!: HTMLElement;
  private modalEl!: HTMLDialogElement;
  private offlineEl!: HTMLDialogElement;
  private loadingEl!: HTMLElement;
  private loadingTextEl!: HTMLElement;
  private wastedEl!: HTMLElement;
  private streetViewEl!: HTMLElement;
  private muteBtnEl!: HTMLButtonElement;

  private currentTime: TimeOfDay = 'auto';
  private currentWeather: WeatherKind = 'auto';
  private clockMinute = -1;
  private bannerTimeout = 0;
  private city: CityData | null = null;
  private loadingText: Text = () => t('initializing');
  private promptText: Text | null = null;
  private bannerText: Text = '';
  private muted = false;
  private mapFailure: MapFailure | null = null;
  private mapStatus: Text | null = null;
  private streetView: StreetViewPreview | (() => StreetViewPreview) | null = null;
  private searchStatus: MessageKey | null = null;
  private searchCandidates: Awaited<ReturnType<typeof searchLocalPlaces>> = [];
  private latestSearch = 0;
  private stats: Parameters<HudManager['updateStats']>[0] | null = null;
  private tokenSaved = false;

  constructor(private root: HTMLElement, private cb: HudCallbacks, initialMapillaryToken: string) {
    this.renderDom(initialMapillaryToken);
    this.refreshLanguage();
    onLocaleChange(() => this.refreshLanguage());
  }

  private renderDom(initialToken: string): void {
    this.root.innerHTML = `
      <div id="crosshair"></div>

      <div class="hud-top"><div class="hud-city-pill">
        <div>
          <div class="city-badge-title" id="hud-city-title" data-i18n="gameName"></div>
          <div class="city-badge-sub" id="hud-city-sub" data-i18n="loadingWorld"></div>
          <a class="city-badge-sub" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" data-i18n="attribution"></a>
        </div>
        <div class="hud-header-actions"><span class="backend-chip" id="hud-backend">WebGPU</span>
        <button class="btn-pill" id="btn-open-city" data-i18n-title="cityMenuTitle" data-i18n="cityMenu"></button>
        <button class="btn-pill" id="btn-streetview" data-i18n-title="streetTitle" data-i18n="street"></button>
        <button class="btn-pill" id="btn-mute">🔊</button>${localeSelect}</div>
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
            <span class="bar-label" data-i18n="health"></span>
            <div class="bar-track"><div class="bar-fill hp" id="bar-hp" style="width:100%"></div></div>
          </div>
          <div class="bar-row">
            <span class="bar-label" data-i18n="armor"></span>
            <div class="bar-track"><div class="bar-fill armor" id="bar-armor" style="width:60%"></div></div>
          </div>
        </div>
        <div class="hud-weapon">
          <span class="hud-weapon-slot" id="hud-weapon-slot">[2]</span>
          <span id="hud-weapon-name"><span data-i18n="weaponPistol"></span> · 120</span>
        </div>
      </div>

      </div><div class="mission-banner" id="mission-banner" role="status"></div><div class="hud-bottom"><div class="minimap-wrap" id="minimap-wrap">
        <canvas id="minimap-canvas" width="210" height="210"></canvas>
        <div class="minimap-label">
          <span id="minimap-coords">0.0000, 0.0000</span>
          <span data-i18n="north"></span>
        </div>
      </div>

      <div class="hud-bottom-center">
        <div class="action-prompt" id="action-prompt"></div>
        <div class="controls-hint">${controlsMarkup}</div>
      </div>
      <div class="hud-bottom-right">
        <div class="streetview-toast" id="streetview-toast">
          <div class="streetview-heading"><strong id="streetview-title"></strong><button class="btn-pill" id="close-sv" data-i18n-label="close">✕</button></div>
          <div id="streetview-subtitle"></div>
          <img id="streetview-image" data-i18n-alt="streetPhoto" hidden />
        </div>
        <div class="vehicle-hud" id="vehicle-hud">
          <div class="vehicle-name" id="vehicle-name"></div>
          <div class="vehicle-speed" id="vehicle-speed"><b id="speed-value">0</b> <span id="speed-unit"></span></div>
        </div>
      </div>
      </div>
      <div class="wasted-overlay" id="wasted-overlay">
        <div class="wasted-text" data-i18n="wasted"></div>
        <div style="color:#ffd1d6;font-size:14px;" data-i18n="respawn"></div>
      </div>

      <div class="loading-overlay" id="loading-overlay">
        <div class="spinner"></div>
        <div style="font-family:'Bebas Neue',sans-serif;font-size:28px;letter-spacing:2px;" data-i18n="buildingCity"></div>
        <div id="loading-text" style="font-size:13px;color:#9aa8c2;" data-i18n="initializing"></div>
      </div>

      <dialog class="city-modal" id="city-modal" aria-labelledby="city-dialog-title">
        <div>
          <div class="modal-header">
            <div class="modal-title" id="city-dialog-title" data-i18n="cityDialog"></div>
            <div class="toolbar-row">${localeSelect}<button class="btn-pill" id="btn-close-modal" data-i18n="close"></button></div>
          </div>

          <div class="modal-section-label" data-i18n="placeSearch"></div>
          <div class="search-row">
            <input class="search-input" id="city-search-input" data-i18n-placeholder="placePlaceholder" data-i18n-label="placeSearch" />
            <button class="btn-primary" id="btn-city-search" data-i18n="search"></button>
          </div>
          <div class="search-results" id="city-search-results" aria-live="polite"></div>${this.cb.onOfflineOptions ? '<button class="btn-pill" id="btn-offline-options" data-i18n="offlineOptions"></button>' : ''}

          <div class="modal-section-label" data-i18n="featuredCities"></div>
          <div class="preset-grid" id="preset-grid"></div>

          <div class="modal-section-label" data-i18n="spawn"></div>
          <div class="toolbar-row">
            <button class="btn-pill" data-spawn="sports" data-i18n="spawnSports"></button>
            <button class="btn-pill" data-spawn="police" data-i18n="spawnPolice"></button>
            <button class="btn-pill" data-spawn="tank" data-i18n="spawnTank"></button>
            <button class="btn-pill" data-spawn="plane" data-i18n="spawnPlane"></button>
            <button class="btn-pill" data-spawn="helicopter" data-i18n="spawnHelicopter"></button>
          </div>

          <div class="modal-section-label"><span id="time-mode-label" data-i18n="timeOfDay"></span> · <time id="game-clock" datetime="16:30">16:30</time></div>
          <div class="toolbar-row" role="group" aria-labelledby="time-mode-label">
            <button class="btn-pill" data-time="auto" data-i18n="autoTime" aria-pressed="true"></button>
            <button class="btn-pill" data-time="day" data-i18n="day" aria-pressed="false"></button>
            <button class="btn-pill" data-time="sunset" data-i18n="sunset" aria-pressed="false"></button>
            <button class="btn-pill" data-time="night" data-i18n="night" aria-pressed="false"></button>
          </div>
          <div class="modal-section-label" id="weather-mode-label" data-i18n="weather"></div>
          <div class="toolbar-row" role="group" aria-labelledby="weather-mode-label">
            <button class="btn-pill" data-weather="auto" data-i18n="autoWeather" aria-pressed="true"></button>
            <button class="btn-pill" data-weather="clear" data-i18n="clear" aria-pressed="false"></button>
            <button class="btn-pill" data-weather="cloudy" data-i18n="cloudy" aria-pressed="false"></button>
            <button class="btn-pill" data-weather="rain" data-i18n="rain" aria-pressed="false"></button>
          </div>

          <div class="modal-section-label" data-i18n="tokenLabel"></div>
          <div class="search-row" style="margin-bottom:0;">
            <input class="search-input" id="mapillary-token-input" data-i18n-placeholder="tokenPlaceholder" data-i18n-label="tokenLabel" />
            <button class="btn-pill" id="btn-save-token" data-i18n="saveToken"></button>
          </div>
          <div id="token-status" class="search-status" role="status"></div><details class="menu-controls"><summary data-i18n="controls"></summary><div class="controls-hint">${controlsMarkup}</div></details>
        </div>
      </dialog>
      <dialog class="city-modal offline-modal" id="offline-modal" aria-labelledby="offline-title" aria-describedby="offline-description">
        <div class="modal-header"><h2 class="modal-title" id="offline-title"></h2>${localeSelect}</div>
        <p id="offline-description"></p>
        <div class="offline-actions">
          <button class="btn-primary" id="offline-retry" data-i18n="retryOnline"></button>
          <button class="btn-pill" id="offline-continue"></button>
          <button class="btn-pill" id="offline-demo" data-i18n="useDemo"></button>
          <button class="btn-pill" id="offline-local" data-i18n="useLocal"></button>
          <button class="btn-pill" id="offline-download" data-i18n="downloadDistrict"></button>
          <button class="btn-pill" id="offline-import" data-i18n="importDistrict"></button>
          <input id="offline-file" type="file" accept=".json,application/json" hidden />
        </div>
        <p id="offline-status" class="search-error" role="status"></p>
      </dialog>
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

    this.promptEl = document.getElementById('action-prompt')!;
    this.bannerEl = document.getElementById('mission-banner')!;
    this.minimapWrapEl = document.getElementById('minimap-wrap')!;
    this.minimapCtx = (document.getElementById('minimap-canvas') as HTMLCanvasElement).getContext('2d')!;
    this.minimapCoordsEl = document.getElementById('minimap-coords')!;
    this.crosshairEl = document.getElementById('crosshair')!;
    this.modalEl = document.querySelector<HTMLDialogElement>('#city-modal')!;
    this.offlineEl = document.querySelector<HTMLDialogElement>('#offline-modal')!;
    document.querySelector<HTMLInputElement>('#mapillary-token-input')!.value = initialToken;
    this.loadingEl = document.getElementById('loading-overlay')!;
    this.loadingTextEl = document.getElementById('loading-text')!;
    this.wastedEl = document.getElementById('wasted-overlay')!;
    this.streetViewEl = document.getElementById('streetview-toast')!;
    this.muteBtnEl = document.getElementById('btn-mute') as HTMLButtonElement;

    this.bindEvents();
  }

  private bindEvents(): void {
    const el = (id: string) => document.getElementById(id)!;
    this.root.querySelectorAll<HTMLSelectElement>('.hud-language').forEach((select) => {
      select.addEventListener('change', () => setLocale(select.value === 'zh-CN' ? 'zh-CN' : 'en'));
    });
    el('btn-offline-options')?.addEventListener('click', () => {
      this.toggleModal(false);
      this.cb.onOfflineOptions?.();
    });
    el('offline-retry').addEventListener('click', () => this.mapFailure?.onRetry());
    el('offline-demo').addEventListener('click', () => this.mapFailure?.onUseEmbedded());
    el('offline-local').addEventListener('click', () => this.mapFailure?.onUseLocal?.());
    el('offline-download').addEventListener('click', () => this.mapFailure?.onDownload());
    el('offline-continue').addEventListener('click', () => this.mapFailure?.onContinue?.());
    const fileInput = el('offline-file') as HTMLInputElement;
    el('offline-import').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (file) this.mapFailure?.onUseDownloaded(file);
    });
    this.offlineEl.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (this.mapFailure?.reason !== 'dem') this.mapFailure?.onContinue?.();
    });
    el('close-sv').addEventListener('click', () => {
      this.streetView = null;
      this.renderStreetView();
      el('btn-streetview').focus();
    });
    const presetGrid = document.getElementById('preset-grid')!;
    for (const preset of CITY_PRESETS) {
      const btn = document.createElement('button');
      btn.className = 'preset-card';
      btn.append(document.createElement('strong'), document.createElement('span'));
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
      this.setMuted(this.cb.onToggleMute());
    });

    const input = document.getElementById('city-search-input') as HTMLInputElement;
    const runSearch = async () => {
      const query = input.value.trim();
      if (!query) return;
      const request = ++this.latestSearch;
      this.searchCandidates = [];
      this.searchStatus = 'searching';
      this.renderSearch();
      try {
        const candidates = await searchLocalPlaces(query);
        if (request !== this.latestSearch) return;
        this.searchCandidates = candidates;
        this.searchStatus = candidates.length ? null : 'noPlace';
      } catch {
        if (request !== this.latestSearch) return;
        this.searchStatus = 'searchUnavailable';
      }
      this.renderSearch();
    };

    document.getElementById('btn-city-search')!.addEventListener('click', runSearch);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) void runSearch();
    });

    document.querySelectorAll<HTMLButtonElement>('[data-spawn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.spawn as VehicleKind;
        this.toggleModal(false);
        this.cb.onSpawnVehicle(kind);
      });
    });

    for (const mode of ['time', 'weather'] as const) {
      const buttons = this.root.querySelectorAll<HTMLButtonElement>('[data-' + mode + ']');
      for (const btn of buttons) btn.addEventListener('click', () => {
        if (mode === 'time') this.currentTime = btn.dataset.time as TimeOfDay;
        else this.currentWeather = btn.dataset.weather as WeatherKind;
        for (const other of buttons) other.setAttribute('aria-pressed', String(other === btn));
        this.cb.onSetEnvironment(this.currentTime, this.currentWeather);
      });
    }

    document.getElementById('btn-save-token')!.addEventListener('click', () => {
      const tokenInput = document.getElementById('mapillary-token-input') as HTMLInputElement;
      this.cb.onSaveMapillaryToken(tokenInput.value);
      this.tokenSaved = true;
      this.renderTokenStatus();
    });
  }

  setClock(hour: number): void {
    const minute = Math.floor(hour * 60);
    if (minute === this.clockMinute) return;
    this.clockMinute = minute;
    const time = this.root.querySelector<HTMLTimeElement>('#game-clock')!;
    const text = String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
    time.dateTime = text;
    time.textContent = text;
  }

  get isModalOpen(): boolean {
    return this.modalEl.open;
  }

  toggleModal(force?: boolean): boolean {
    const next = force ?? !this.isModalOpen;
    if (next && !this.modalEl.open && !this.offlineEl.open) {
      if (document.pointerLockElement) document.exitPointerLock();
      this.modalEl.showModal();
    } else if (!next && this.modalEl.open) {
      this.modalEl.close();
    }
    return this.modalEl.open;
  }

  get isMapFailureOpen(): boolean {
    return this.offlineEl.open;
  }

  setMapFailure(failure: MapFailure | null): void {
    this.mapFailure = failure;
    this.setMapStatus(null);
    this.renderMapFailure();
    if (failure && !this.offlineEl.open) {
      this.toggleModal(false);
      if (document.pointerLockElement) document.exitPointerLock();
      this.offlineEl.showModal();
    } else if (!failure && this.offlineEl.open) {
      this.offlineEl.close();
    }
  }

  setMapStatus(text: Text | null): void {
    this.mapStatus = text;
    document.getElementById('offline-status')!.textContent = text ? resolveText(text) : '';
  }

  private renderMapFailure(): void {
    if (!this.mapFailure) return;
    const { reason, onContinue, onUseLocal } = this.mapFailure;
    const title = reason === 'osm' ? 'osmFailureTitle' : reason === 'dem' ? 'demFailureTitle' : 'offlineOptions';
    const body = reason === 'osm' ? 'osmFailureBody' : reason === 'dem' ? 'demFailureBody' : 'offlineBody';
    document.getElementById('offline-title')!.textContent = t(title);
    document.getElementById('offline-description')!.textContent = t(body);
    const next = document.getElementById('offline-continue')!;
    next.hidden = !onContinue;
    next.textContent = t(reason === 'dem' ? 'continueFlat' : 'close');
    document.getElementById('offline-local')!.hidden = !onUseLocal;
    this.setMapStatus(this.mapStatus);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.muteBtnEl.textContent = muted ? '🔇' : '🔊';
    this.muteBtnEl.title = t(muted ? 'unmute' : 'mute');
    this.muteBtnEl.setAttribute('aria-label', this.muteBtnEl.title);
  }

  private refreshLanguage(): void {
    const attributes = [['title', 'i18nTitle'], ['aria-label', 'i18nLabel'], ['placeholder', 'i18nPlaceholder'], ['alt', 'i18nAlt']];
    this.root.querySelectorAll<HTMLElement>('[data-i18n], [data-i18n-title], [data-i18n-label], [data-i18n-placeholder], [data-i18n-alt]').forEach((el) => {
      if (el.dataset.i18n) el.textContent = t(el.dataset.i18n as MessageKey);
      for (const [attribute, field] of attributes) {
        if (el.dataset[field]) el.setAttribute(attribute, t(el.dataset[field] as MessageKey));
      }
    });
    this.root.querySelectorAll<HTMLSelectElement>('.hud-language').forEach((select) => { select.value = getLocale(); });
    const cards = document.getElementById('preset-grid')!.children;
    CITY_PRESETS.forEach((preset, index) => {
      cards[index].children[0].textContent = cityDisplayName(preset.name);
      cards[index].children[1].textContent = getLocale() === 'zh-CN' ? (PRESET_TAGLINES_ZH[preset.id] ?? preset.tagline) : preset.tagline;
    });
    if (this.city) this.setCityHeader(this.city);
    if (this.stats) this.updateStats(this.stats);
    this.setMuted(this.muted);
    this.loadingTextEl.textContent = resolveText(this.loadingText);
    this.bannerEl.textContent = resolveText(this.bannerText);
    this.setPrompt(this.promptText);
    this.renderMapFailure();
    this.renderStreetView();
    this.renderSearch();
    this.renderTokenStatus();
  }

  private renderSearch(): void {
    const box = document.getElementById('city-search-results')!;
    box.replaceChildren();
    if (this.searchStatus) {
      const status = document.createElement('div');
      status.className = this.searchStatus === 'searching' ? 'search-status' : 'search-error';
      status.textContent = t(this.searchStatus);
      box.append(status);
    }
    for (const candidate of this.searchCandidates) {
      const item = document.createElement('button');
      item.className = 'search-result-item';
      const label = cityDisplayName(candidate.displayName);
      const coords = `${candidate.lat.toFixed(4)}, ${candidate.lon.toFixed(4)}`;
      item.textContent = candidate.displayName.startsWith('Custom Coordinates (') ? label : `${label} (${coords})`;
      item.addEventListener('click', () => {
        this.toggleModal(false);
        this.searchCandidates = [];
        this.renderSearch();
        this.cb.onSelectCity(candidate.displayName, { lat: candidate.lat, lon: candidate.lon });
      });
      box.append(item);
    }
  }

  private renderTokenStatus(): void {
    document.getElementById('token-status')!.textContent = this.tokenSaved ? t('tokenSaved') : '';
  }

  setBackend(backend: 'WebGPU' | 'WebGL2'): void {
    this.backendChipEl.textContent = backend;
    this.backendChipEl.classList.toggle('webgl', backend === 'WebGL2');
  }

  setCityHeader(city: CityData): void {
    this.city = city;
    this.cityTitleEl.textContent = cityDisplayName(city.cityName);
    const source = city.source === 'osm-online' ? 'osmOnline'
      : city.source === 'osm' ? 'osmLocal' : city.source === 'cache' ? 'osmCached' : 'procedural';
    const terrain = city.terrain ? ` · ${t('elevation')}` : '';
    const buildings = t('buildingCount', { count: city.buildings.length.toLocaleString(getLocale()) });
    this.citySubEl.textContent = `${city.origin.lat.toFixed(4)}, ${city.origin.lon.toFixed(4)} · ${t(source)}${terrain} (${buildings})`;
  }

  setLoading(visible: boolean, msg: Text = () => t('loading')): void {
    this.loadingText = msg;
    this.loadingEl.classList.toggle('visible', visible);
    this.loadingTextEl.textContent = resolveText(msg);
  }

  setWasted(visible: boolean): void {
    this.wastedEl.classList.toggle('visible', visible);
  }

  setCrosshair(active: boolean): void {
    this.crosshairEl.classList.toggle('active', active);
  }

  setPrompt(text: Text | null): void {
    this.promptText = text;
    const label = text ? resolveText(text) : '';
    if (this.promptEl.textContent !== label) this.promptEl.textContent = label;
    this.promptEl.classList.toggle('visible', !!label);
  }

  showBanner(text: Text, durationMs = 2800): void {
    this.bannerText = text;
    this.bannerEl.textContent = resolveText(text);
    this.bannerEl.classList.add('visible');
    window.clearTimeout(this.bannerTimeout);
    this.bannerTimeout = window.setTimeout(() => {
      this.bannerEl.classList.remove('visible');
      this.bannerText = '';
    }, durationMs);
  }

  showStreetView(preview: StreetViewPreview | (() => StreetViewPreview)): void {
    this.streetView = preview;
    this.renderStreetView();
  }

  private renderStreetView(): void {
    const preview = typeof this.streetView === 'function' ? this.streetView() : this.streetView;
    this.streetViewEl.classList.toggle('visible', !!preview);
    if (!preview) return;
    document.getElementById('streetview-title')!.textContent = preview.title;
    document.getElementById('streetview-subtitle')!.textContent = preview.subtitle;
    const image = document.getElementById('streetview-image') as HTMLImageElement;
    image.hidden = !preview.imageUrl;
    if (preview.imageUrl) image.src = preview.imageUrl;
    else image.removeAttribute('src');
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
    this.stats = opts;
    this.cashEl.textContent = `$${opts.cash.toLocaleString(getLocale())}`;
    this.hpBarEl.style.width = `${Math.max(0, Math.min(100, opts.hp))}%`;
    this.armorBarEl.style.width = `${Math.max(0, Math.min(100, opts.armor))}%`;
    this.weaponSlotEl.textContent = `[${opts.weaponSlot}]`;
    const key = (['weaponFist', 'weaponPistol', 'weaponSmg', 'weaponRpg'] as const)[opts.weaponSlot - 1];
    const weapon = key ? t(key) : opts.weaponLabel;
    this.weaponNameEl.textContent =
      opts.ammo === Infinity ? weapon : `${weapon} · ${opts.ammo}`;

    this.starEls.forEach((el, idx) => {
      const lit = idx < opts.wantedStars;
      el.classList.toggle('lit', lit);
      el.classList.toggle('evading', lit && opts.isEvading);
    });
    this.minimapWrapEl.classList.toggle('wanted-flash', opts.wantedStars > 0);

    if (opts.vehicle) {
      this.vehicleHudEl.classList.add('visible');
      this.vehicleNameEl.textContent = vehicleDisplayName(opts.vehicle.kind);
      const kmh = Math.round(Math.abs(opts.vehicle.speed) * 3.6);
      const alt = Math.round(Math.max(0, opts.vehicle.getPosition().y - 1));
      const altText =
        opts.vehicle.kind === 'plane' || opts.vehicle.kind === 'helicopter'
          ? ` · ${t('altitude', { meters: alt })}`
          : '';
      document.getElementById('speed-value')!.textContent = String(kmh);
      document.getElementById('speed-unit')!.textContent = `${t('speed')}${altText}`;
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
