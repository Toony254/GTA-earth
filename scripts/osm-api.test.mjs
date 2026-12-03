import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createOsmApi } from './osm-api.mjs';

async function withApi(path, run) {
  const api = createOsmApi(path);
  const server = createServer((req, res) => {
    if (!api.handle(req, res)) res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await run((route, options) => fetch(`http://127.0.0.1:${server.address().port}${route}`, options));
  } finally {
    await new Promise(resolve => server.close(resolve));
    api.close();
  }
}

test('serves matching local geometry and literal place prefixes from the index', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gta-osm-api-'));
  try {
    const file = join(dir, 'map.sqlite');
    const db = new DatabaseSync(file);
    db.exec(`
      PRAGMA user_version = 1;
      CREATE TABLE features(id INTEGER PRIMARY KEY, element TEXT NOT NULL);
      CREATE VIRTUAL TABLE feature_bounds USING rtree(entry_id, min_lon, max_lon, min_lat, max_lat, +feature_id);
      CREATE TABLE places(name TEXT COLLATE NOCASE NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL);
      INSERT INTO features VALUES (1, '{"type":"way","id":7,"nodes":[1,2]}'), (2, '{"type":"node","id":8}');
      INSERT INTO feature_bounds VALUES (1,179.997,180,0,0,1), (2,-180,-179.997,0,0,1), (3,0,0,0,0,2);
      INSERT INTO places VALUES ('Test_Quarter', 0, 179.999), ('Testville', 0, 0);
    `);
    db.close();

    await withApi(file, async (request) => {
      const district = '/api/osm/district?lat=0&lon=179.999&radius=580';
      assert.equal((await request(district, { method: 'POST' })).status, 405);
      assert.equal((await request('/api/osm/district?lat=&lon=0&radius=580')).status, 400);
      assert.deepEqual(await (await request(district)).json(), { elements: [{ type: 'way', id: 7, nodes: [1, 2] }] });
      assert.deepEqual(await (await request('/api/osm/district?lat=40&lon=0&radius=580')).json(), { elements: [] });
      assert.deepEqual(await (await request('/api/osm/places?q=test_')).json(), [{ displayName: 'Test_Quarter', lat: 0, lon: 179.999 }]);
    });
    await withApi(join(dir, 'missing.sqlite'), async (request) => {
      assert.equal((await request('/api/osm/places?q=test')).status, 503);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
