import type { LatLon } from '../types';

const METERS_PER_LAT = 111320;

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
    const x = (lon - this.originLon) * this.cosLat * METERS_PER_LAT;
    const z = -(lat - this.originLat) * METERS_PER_LAT;
    return [x, z];
  }

  toLatLon(x: number, z: number): LatLon {
    const lat = this.originLat - z / METERS_PER_LAT;
    const lon = this.originLon + x / (this.cosLat * METERS_PER_LAT);
    return { lat, lon };
  }
}
