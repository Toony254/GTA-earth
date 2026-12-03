import type { LatLon } from '../types';

const METERS_PER_LAT = 111320;

function wrapLongitude(degrees: number): number {
  return ((degrees + 180) % 360 + 360) % 360 - 180;
}

export class GeoProjection {
  readonly originLat: number;
  readonly originLon: number;
  private readonly cosLat: number;

  constructor(origin: LatLon) {
    this.originLat = origin.lat;
    this.originLon = origin.lon;
    this.cosLat = Math.cos((origin.lat * Math.PI) / 180);
  }

  toLocal(lat: number, lon: number): [number, number] {
    const x = wrapLongitude(lon - this.originLon) * this.cosLat * METERS_PER_LAT;
    const z = -(lat - this.originLat) * METERS_PER_LAT;
    return [x, z];
  }

  toLatLon(x: number, z: number): LatLon {
    const lat = this.originLat - z / METERS_PER_LAT;
    const lon = wrapLongitude(this.originLon + x / (this.cosLat * METERS_PER_LAT));
    return { lat, lon };
  }
}
