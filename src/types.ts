export type TimeOfDay = 'auto' | 'day' | 'sunset' | 'night';
export type WeatherKind = 'auto' | 'clear' | 'cloudy' | 'rain';
export type VehicleKind = 'sports' | 'sedan' | 'police' | 'tank' | 'plane' | 'helicopter';
export type WeaponKind = 'fist' | 'pistol' | 'smg' | 'rpg';
export type PoiKind = 'bank' | 'shop' | 'police' | 'garage' | 'hospital' | 'aeroway';

export interface LatLon {
  lat: number;
  lon: number;
}

export interface CityPreset {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  tagline: string;
}

export interface BuildingData {
  id: string;
  polygon: Array<[number, number]>; // [x, z] in local meters
  center: [number, number];
  width: number;
  depth: number;
  height: number;
  heightSource?: 'osm-height' | 'osm-levels-estimate' | 'procedural';
  levels: number;
  colorSeed: number;
  name?: string;
  amenity?: string;
  shop?: string;
  poiKind?: PoiKind;
  buildingType?: string;
  facadeMaterial?: string;
  roofShape?: string;
  roofMaterial?: string;
  facadeColor?: string;
  roofColor?: string;
}

export interface RoadData {
  id: string;
  points: Array<[number, number]>;
  nodeIds?: number[];
  width: number;
  widthSource?: 'osm-width' | 'class-estimate' | 'procedural';
  layer?: number;
  bridge?: boolean;
  tunnel?: boolean;
  kind: 'motorway' | 'primary' | 'secondary' | 'residential' | 'footway';
  oneway: boolean;
  name?: string;
  highway?: string;
  surface?: string;
  lanes?: number;
  laneMarkings?: boolean;
  lit?: boolean;
  sidewalk?: 'left' | 'right' | 'both' | 'none';
  footAccess?: boolean;
  junction?: string;
}

export interface StreetFeature {
  id: number;
  kind: 'crossing' | 'signal' | 'lamp' | 'tree' | 'bench' | 'bin' | 'bollard';
  x: number;
  z: number;
  marked?: boolean;
}

export interface AreaData {
  id: string;
  polygon: Array<[number, number]>;
  kind: 'water' | 'park';
}

export interface PoiData {
  id: string;
  kind: PoiKind;
  name: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  lat: number;
  lon: number;
  enterable: boolean;
}

export interface TerrainGrid {
  cols: number;
  rows: number;
  west: number;
  north: number;
  lonStep: number;
  latStep: number;
  heights: number[];
  source: string;
}

export interface CityData {
  cityName: string;
  origin: LatLon;
  radiusMeters: number;
  source: 'osm' | 'osm-online' | 'cache' | 'procedural';
  terrain?: TerrainGrid;
  buildings: BuildingData[];
  roads: RoadData[];
  areas: AreaData[];
  pois: PoiData[];
  streetFeatures?: StreetFeature[];
}
