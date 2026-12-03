# GTA: EARTH

An open-source, browser-based **any-city GTA sandbox** powered by **Three.js WebGPU (`WebGPURenderer` & TSL)**, **Rapier3D WASM physics**, and **OpenStreetMap** real-world urban vector data.

## Features

- **Play in Any Real City on Earth**: Search any city, neighborhood, or `lat, lon` coordinate via OpenStreetMap Nominatim + Overpass API, with local **IndexedDB** caching and automatic procedural city fallback when offline.
- **Next-Gen WebGPU + TSL Rendering**: `WebGPURenderer` with automatic `WebGL2` fallback, TSL procedural architectural facades (dynamic dusk/night interior windows), wet-reactive rain asphalt reflections, and animated water.
- **Multi-Vehicle Sandbox (`F` to enter / carjack)**:
  - **Sports Cars & Sedans**: Arcade-sim physics with `Space` handbrake drifting.
  - **Police Cruisers**: Flashing red/blue lightbars and pursuit AI.
  - **Battle Tank**: Independent mouse-aimed rotating turret, elevating cannon, and explosive shells.
  - **Strike Jet & Attack Helicopter**: Aerodynamic flight, vertical takeoff, and aerial cannons.
- **Enterable POI Buildings (`E` to enter / rob)**: Real OSM Banks, Shops, Police Stations, and Garages spawn glowing portals leading to procedural 3D interiors sized to each building's footprint—rob vaults/registers or raid armories, or visit **Pay & Spray** garages to repair and clear your Wanted Level.
- **Living City AI & 1–5 Star Wanted System**: Road-network AI traffic, reactive pedestrians, carjacking, 4 weapons (`1` Fist, `2` Pistol, `3` SMG, `4` RPG-7), and escalating Police Cruisers → Armed Officers → Helicopter → Military Tank pursuits.
- **Street View Integration (`V`)**: Optional Mapillary token support to preview real street-level photography at your current GPS coordinates.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173` in a WebGPU-capable browser (Chrome/Edge 113+ or WebGL2 fallback).

### Production Build

```bash
npm run build
npm run preview
```

## Controls

- `WASD` — Walk / Sprint (`Shift`) / Drive / Fly
- `Space` — Jump / Handbrake Drift / Ascend (Plane & Heli)
- `Shift` / `Ctrl` — Descend (Plane & Heli)
- `Mouse` / `Arrow Keys` — Aim & Orbit Camera (Click canvas for Pointer Lock)
- `Left Click` — Shoot / Fire Tank Cannon / Fire Jet Cannons
- `1–4` — Switch Weapons (`Fist`, `Pistol`, `SMG`, `RPG-7`)
- `F` — Enter / Exit / Carjack Nearest Vehicle
- `E` — Enter / Exit Building / Rob Vault / Use Pay & Spray Garage
- `Tab` — Open City Teleport, Vehicle Drop & Weather/Time Menu
- `V` — Inspect Street View at current GPS coordinates
- `M` — Toggle Synthesized Audio

## Attribution

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL).
