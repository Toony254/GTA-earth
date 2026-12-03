import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const terrainCachePath = 'osm-data/terrain/monaco.json';

function readGrid(path) {
  try {
    const grid = JSON.parse(readFileSync(path, 'utf8'));
    const { cols, rows, west, north, lonStep, latStep, heights, source } = grid;
    if (!Number.isSafeInteger(cols) || cols < 2 || !Number.isSafeInteger(rows) || rows < 2 ||
        ![west, north, lonStep, latStep].every(Number.isFinite) || lonStep <= 0 || latStep <= 0 ||
        typeof source !== 'string' || !source || !Array.isArray(heights) ||
        heights.length !== cols * rows || !heights.every(Number.isFinite)) return undefined;
    return grid;
  } catch {
    return undefined;
  }
}

export function createTerrainLookup() {
  const path = resolve(terrainCachePath);
  let grid;
  return (bounds) => {
    if (bounds.length !== 1) return undefined;
    grid ??= readGrid(path);
    if (!grid) return undefined;

    const [[east, west, north, south]] = bounds;
    const { cols, rows, lonStep, latStep, source } = grid;
    if (west < grid.west || east > grid.west + (cols - 1) * lonStep ||
        north > grid.north || south < grid.north - (rows - 1) * latStep) return undefined;

    // Round outwards so the first and last sample bracket the full district.
    const firstCol = Math.floor((west - grid.west) / lonStep);
    const lastCol = Math.min(cols - 1, Math.ceil((east - grid.west) / lonStep));
    const firstRow = Math.floor((grid.north - north) / latStep);
    const lastRow = Math.min(rows - 1, Math.ceil((grid.north - south) / latStep));
    const heights = [];
    for (let row = firstRow; row <= lastRow; row++) {
      heights.push(...grid.heights.slice(row * cols + firstCol, row * cols + lastCol + 1));
    }
    return {
      cols: lastCol - firstCol + 1,
      rows: lastRow - firstRow + 1,
      west: grid.west + firstCol * lonStep,
      north: grid.north - firstRow * latStep,
      lonStep,
      latStep,
      heights,
      source,
    };
  };
}
