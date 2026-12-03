# District data assets

## Fictional demo

The bundled [offline-district.json](offline-district.json) is generated geometry and navigation data in local metres (X east, Z south). It contains roads, building footprints, areas, points of interest, and a road-snapped spawn point. Launch it directly with `?district=offline` or choose **Offline Maps → Play Fictional Demo** in the game. This district needs no external map or elevation data.

## Monaco · Portier

Open **Offline Maps → Download Monaco District** in the game and save the file. Choose **Import Downloaded District** and select that JSON to load it in the browser. Keep the file for reuse. [Monaco district JSON](../public/offline/monaco-portier.json)

The version-1 import file contains OSM elements selected for a 580 m Portier district centred at `43.7410657, 7.429969`, plus an 88 × 88 elevation subset on a grid spaced about 13.5 m apart. It covers the Portier example, including the crossing of Boulevard du Larvotto over Avenue des Spélugues. The grid describes game terrain at a resampled resolution.

- **Map geometry.** © OpenStreetMap contributors under the Open Database License (ODbL). The source is the Monaco test PBF from Project OSRM, Git blob `63346b4ce8b8907b02563e2c9ec7813e4bbb5abd`. The importer selects features and tags used by the game. [OpenStreetMap copyright and license](https://www.openstreetmap.org/copyright) · [Monaco source PBF](https://raw.githubusercontent.com/Project-OSRM/osrm-backend/master/test/data/monaco.osm.pbf)
- **Elevation.** Mapzen Terrain Tiles from the AWS Terrarium dataset at zoom 15, resampled and clipped to the sample district. European terrain attribution includes “Produced using Copernicus data and information funded by the European Union - EU-DEM layers.” Source coverage and terms vary by region. [Dataset](https://registry.opendata.aws/terrain-tiles/) · [Terrain tile attribution and licensing](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
- **Game geometry.** OSM tags guide estimated road decks, tunnels, and building heights. The elevation grid supplies bare-earth heights. Road grades, bridge clearances, building appearance, and any synthetic points of interest are game approximations. Synthetic point IDs start with `synthetic-poi-`.

### Regenerate the public Monaco sample

Start with a local SQLite index made from the Monaco test PBF using [the hosting guide](../docs/hosting.md#serve-a-local-sqlite-index). The export uses `OSM_DB` if set, or `osm-data/world.sqlite` by default. Download and resample the terrain once, then run the export from the repository root:

```sh
npm run import:terrain
npm run export:monaco
```

The exporter requires the output path `public/offline/monaco-portier.json` to be unused. Move the previous export aside before regenerating the sample, then review the replacement. Keep the original PBF, SQLite index, working terrain cache and other local inputs in the ignored `osm-data/` directory or outside the checkout. Preserve OSM and terrain attributions if redistributing the sample.

## Export geometry for development

The geometry exporter accepts Overpass JSON obtained with `out geom`. Run it from the repository root with an unused output filename:

```sh
node scripts/generate-district.mjs osm world-assets/your-district.json 35.6595 139.7005 250 Shibuya input-overpass.json
node --test scripts/world.test.mjs
```

This command writes the projected geometry and navigation format used by the fictional fixture. The Monaco import menu expects the separate version-1 OSM-elements bundle with its geographic origin and coverage metadata. Preserve source attribution and check applicable redistribution terms when sharing real-world data.
