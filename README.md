# GTA: EARTH

[简体中文](README.zh-CN.md)

GTA: EARTH is an open-source browser sandbox that turns OpenStreetMap districts into playable 3D streets. Drive or fly around real locations, explore procedural building interiors, and evade escalating police pursuits. The game uses Three.js WebGPU and TSL for rendering, with a WebGL2 fallback, and Rapier3D WASM for physics.

## Quick start

With Node.js 22.13 or later and npm installed, run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:5173> in a desktop browser with WebGPU or WebGL2 support. English is the default. Choose **简体中文** in the **Tab** menu to switch languages. The browser remembers your choice.

## Online maps

The game starts at **Monaco · Portier**, requests real map geometry from public Overpass servers, and attempts to load digital elevation data (DEM) from Mapzen Terrain Tiles. Press **Tab** to choose a city preset or enter `lat, lon`, for example `47.3769, 8.5417` for Zürich. Place-name search uses an optional local SQLite index. [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) · [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)

If the map fails to load or has no usable coverage, the game offers **Retry Online** and the offline options below. If the map loads but elevation is unavailable, the prompt also offers **Continue Without Elevation Data** to use the real map on flat ground with estimated bridge and tunnel levels.

## Offline maps

Press **Tab** and open **Offline Maps**. These modes need the game files to be available from a local server or a reachable host.

| Option | What you need |
| --- | --- |
| **Play Fictional Demo** | A bundled, generated district with no external map requests. Append `?district=offline` to the game URL to start here directly. |
| **Use Local SQLite Map** | Run the game on a host with an imported OSM index covering your chosen location. Append `?map=local` to try the local index at startup. See [local SQLite setup](docs/hosting.md#serve-a-local-sqlite-index). |
| **Download Monaco District** → **Import Downloaded District** | Save the Monaco JSON while you can reach the game host, then choose the saved file. It contains real OpenStreetMap geometry and elevation for Portier and can be imported without contacting remote map providers. See the [district asset guide](world-assets/README.md#monaco--portier). |

## Hosting

```sh
npm run build
npm run preview
```

Open <http://127.0.0.1:4173> to preview the build. Publish `dist/` on an HTTPS static host for online maps, the bundled demo, and Monaco JSON download and import. Local SQLite and place-name search require the Node server and an imported index. See the [hosting guide](docs/hosting.md) for GitHub Pages and local setup.

## Controls

| Key | Action |
| --- | --- |
| `WASD` | Walk, drive, or fly. Hold `Shift` to sprint on foot. |
| `Space` | Jump, use the handbrake, or ascend in an aircraft. |
| `Left Shift` / `Left Ctrl` | Descend in an aircraft. |
| Mouse / arrow keys | Aim or orbit the camera. Click the canvas to capture the mouse. |
| Left click / `1`–`4` | Fire or attack / select fists, pistol, SMG, or RPG. |
| `F` / `E` | Enter or exit a vehicle / interact with a building or interior. |
| `G` | Greet a nearby pedestrian. They can wave back or point toward a nearby landmark. |
| `Tab` | Open the menu for maps, vehicles, weather, time, and language. |
| `V` / `M` | Open the optional street-photo preview / toggle sound. |

## Time and weather

Time and weather are both **Auto** by default. A full in-game day takes about 20 minutes of play. The HUD shows the in-game time; the sun and shadows move with it, and streetlights and windows light up at dusk. Weather cycles between clear, cloudy, and rainy conditions. Cloud cover, fog, and rain change gradually, and streets stay wet for a while after the rain stops.

Press **Tab** to set time (day, sunset, or night) and weather (clear, cloudy, or rain) independently, or switch either one back to **Auto**. These settings work in online and offline districts. Sun direction uses the district latitude in an approximate equinox model; the clock and weather are simulated, not live local conditions.

## Coverage and attribution

- The game loads one district at a time, about 580 m around the selected point. Available roads, buildings, and points of interest depend on the source and local coverage. Public providers have usage limits. Elevation coverage and quality vary by location.
- Street details use available OSM tags for surfaces, lanes, sidewalks and crossings, with procedural details where tags are missing. Nearby buildings gain windows, trim and storefronts; pedestrians and vehicles use original animated models with distance-based detail. Façades, interiors, and untagged props are generated, not reconstructed from street photos. Road dimensions, bridge heights, and slopes remain gameplay estimates.
- Asphalt and paving use four local 512 px WebP color and normal maps adapted from Poly Haven's [Asphalt Track](https://polyhaven.com/a/asphalt_track) and [Concrete Pavement](https://polyhaven.com/a/concrete_pavement), both [CC0](https://polyhaven.com/license).
- Map data © OpenStreetMap contributors, available under the Open Database License (ODbL). Terrain uses Mapzen Terrain Tiles and regional source terms. The optional Mapillary photo preview requires a token and internet access. [OpenStreetMap copyright and license](https://www.openstreetmap.org/copyright) · [Terrain attribution and licensing](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) · [District asset guide](world-assets/README.md)
- The software is licensed under MIT. [License](LICENSE)
