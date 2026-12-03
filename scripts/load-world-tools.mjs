import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

export async function loadWorldTools() {
  const result = await build({
    stdin: {
      contents: `export { fetchCityData, generateProceduralCity, parseOverpassJson } from './src/world/OsmFetcher';
export { RoadNetwork } from './src/world/RoadNetwork';
export { readOfflineDistrict } from './src/world/OfflineDistrict';
export { buildRoadProfiles, inferRoadLevel } from './src/world/RoadElevation';`,
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
  });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
}
