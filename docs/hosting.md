# Hosting GTA: EARTH

Run these commands from the repository root with Node.js 22.13 or later and npm.

## Serve a local copy

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. The development server watches source files. To check the production bundle instead, run:

```sh
npm run build
npm run preview
```

Open <http://127.0.0.1:4173>. Both commands bind to `127.0.0.1`. Set the `PORT` environment variable before launching a server to change its port.

For a quick check without map-provider access, open <http://127.0.0.1:4173/?district=offline> while the preview server is running. Open **Offline Maps** from the **Tab** menu and use **Download Monaco District**, then **Import Downloaded District** to open the downloaded JSON. The download comes from the same host as the game. Save it before losing access to that host, or run the application locally. Offline modes avoid remote map and elevation requests once the app and any required district file are available.

## Publish a static build

Run `npm ci` and `npm run build`, then publish the contents of `dist/` on an HTTPS static host. Keep the relative layout of `index.html`, `assets/`, and `offline/monaco-portier.json` intact, including when hosting under a repository subpath. Open the site over HTTP(S) instead of opening `index.html` from disk.

For GitHub Pages, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. The deploy workflow builds on pushes to `main` or when manually dispatched, then uploads `dist/`. [.github/workflows/deploy.yml](../.github/workflows/deploy.yml)

Static hosting supports online coordinate and preset selection, the fictional demo, and downloading and importing the Monaco JSON. Online play queries public Overpass and Mapzen Terrain Tiles from the browser. A static deployment has no local SQLite endpoints, so use coordinates or presets in place of place-name search. [OpenStreetMap Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) · [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)

## Serve a local SQLite index

With a region snapshot saved to `osm-data/region.osm.pbf`, use Python with SQLite R*Tree support and install PyOsmium. Run the importer from the repository root:

```sh
python -m pip install osmium
python scripts/import-osm.py osm-data/region.osm.pbf osm-data/world.sqlite --location-index sparse_file_array
npm run dev
```

The importer accepts `.osm.pbf` or `.osm` snapshots and requires an unused output path in an existing directory. Keep snapshots, SQLite indexes and terrain caches under the ignored `osm-data/` directory or outside the checkout. For a planet snapshot, verify the publisher's checksum, use the default `dense_file_array` index, and budget disk space for the download, SQLite output and temporary index. If the Python extension cannot run on the game host, import elsewhere and move the finished SQLite index. [OSM data downloads](https://wiki.openstreetmap.org/wiki/Downloading_data)

The development and preview servers both read `OSM_DB`, which defaults to `osm-data/world.sqlite`. Relative values are resolved from the server's working directory. The server opens the index read-only. The input region determines map and place-name coverage. In the **Tab** menu select **Offline Maps → Use Local SQLite Map** to load the current location from the index, or append `?map=local` to the launch URL. Pick coordinates or a preset inside the region. Place-name search also uses this index. The default launch uses the online map path even when a database is present.

| Local GET route | What it serves |
| --- | --- |
| `/api/osm/places?q=Monaco` | Up to eight matching place names and coordinates. |
| `/api/osm/district?lat=43.7410657&lon=7.429969&radius=580` | OSM elements for the district and a terrain grid when the local cache covers it. |

A `503` from these endpoints indicates an unreadable, missing or incompatible index. If a query returns no useful map data, check that the selected coordinates are in the snapshot. To add local elevation coverage around Monaco, run `npm run import:terrain` once with network access. The default cache is `osm-data/terrain/monaco.json`. The optional Mapillary street-photo preview requires a token and internet access in every map mode. [District assets and attribution](../world-assets/README.md)
