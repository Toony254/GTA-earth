import type { TimeOfDay, WeatherKind } from '../types';

export const DAY_SECONDS = 20 * 60;
const WEATHER_SECONDS = 22;
const HOURS: Record<Exclude<TimeOfDay, 'auto'>, number> = { day: 12, sunset: 17.8, night: 0 };
type Weather = Exclude<WeatherKind, 'auto'>;
const PROFILES = {
  clear: { clouds: 0.29, rain: 0, haze: 0.0013, wind: 0.38 },
  cloudy: { clouds: 0.72, rain: 0, haze: 0.0021, wind: 0.68 },
  rain: { clouds: 0.96, rain: 1, haze: 0.0039, wind: 1 },
} satisfies Record<Weather, { clouds: number; rain: number; haze: number; wind: number }>;
type Profile = { clouds: number; rain: number; haze: number; wind: number };

export function smoothRange(min: number, max: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

// Equinox approximation in local *solar* hours (no time zone required). World axes: east, up, south.
// Outside ±75°, keep a playable day/night arc instead of modeling polar seasons.
export function solarDirection(latitude: number, hour: number): [number, number, number] {
  const phi = Math.max(-75, Math.min(75, latitude)) * Math.PI / 180;
  const angle = (hour - 12) * Math.PI / 12;
  const c = Math.cos(angle);
  return [-Math.sin(angle), Math.cos(phi) * c, Math.sin(phi) * c];
}

export class EnvironmentCycle {
  hour = 16.5;
  timeMode: TimeOfDay = 'auto';
  weatherMode: WeatherKind = 'auto';
  readonly weather: Profile = { ...PROFILES.clear };
  wetness = 0;
  cloudTravel = 0;
  private target: Weather = 'clear';
  private from: Profile = { ...PROFILES.clear };
  private blendTime = WEATHER_SECONDS;
  private hold = 48;
  private drying = false;
  private seed: number;

  constructor(seed = Math.floor(Math.random() * 0x100000000)) {
    this.seed = seed >>> 0;
  }

  setTime(mode: TimeOfDay): void {
    this.timeMode = mode;
    if (mode !== 'auto') this.hour = HOURS[mode];
  }

  setWeather(mode: WeatherKind): void {
    if (this.weatherMode === mode) return;
    this.weatherMode = mode;
    if (mode !== 'auto') this.transitionTo(mode);
    else {
      this.drying = this.target === 'rain';
      this.hold = 16;
    }
  }

  advance(seconds: number): void {
    if (seconds <= 0) return;
    if (this.timeMode === 'auto') this.hour = (this.hour + seconds * 24 / DAY_SECONDS) % 24;
    // Substeps preserve staged transitions and drying through different frame rates.
    while (seconds > 0) {
      const dt = Math.min(seconds, 0.1);
      seconds -= dt;
      if (this.weatherMode === 'auto' && this.blendTime >= WEATHER_SECONDS && (this.hold -= dt) <= 0) {
        if (this.target === 'clear') this.transitionTo('cloudy');
        else if (this.target === 'rain') {
          this.drying = true;
          this.transitionTo('cloudy');
        } else {
          this.transitionTo(this.drying ? 'clear' : 'rain');
          this.drying = false;
        }
        this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
        this.hold = (this.target === 'clear' ? 65 : this.target === 'rain' ? 33 : 18) + this.seed / 0x100000000 * 20;
      }
      this.blendTime = Math.min(this.blendTime + dt, WEATHER_SECONDS);
      const t = smoothRange(0, WEATHER_SECONDS, this.blendTime);
      const target = PROFILES[this.target];
      this.weather.clouds = this.from.clouds + (target.clouds - this.from.clouds) * t;
      this.weather.rain = this.from.rain + (target.rain - this.from.rain) * t;
      this.weather.haze = this.from.haze + (target.haze - this.from.haze) * t;
      this.weather.wind = this.from.wind + (target.wind - this.from.wind) * t;
      const moisture = Math.min(1, 1.3 * this.weather.rain);
      this.wetness += (moisture - this.wetness) * (1 - Math.exp(-dt / (moisture > this.wetness ? 9 : 55)));
      this.cloudTravel += dt * this.weather.wind;
    }
  }

  private transitionTo(target: Weather): void {
    if (target === this.target) return;
    this.from = { ...this.weather };
    this.target = target;
    this.blendTime = 0;
  }
}
