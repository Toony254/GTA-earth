import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['src/renderer/EnvironmentCycle.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm',
});
const { EnvironmentCycle, DAY_SECONDS, solarDirection } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
);

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('solar direction follows local solar hours and flips across hemispheres', () => {
  const [east, horizon] = solarDirection(44, 6);
  const [west, evening] = solarDirection(44, 18);
  close(east, 1); close(horizon, 0); close(west, -1); close(evening, 0);
  const north = solarDirection(44, 12);
  const south = solarDirection(-44, 12);
  close(north[1], south[1]);
  assert.ok(north[2] > 0 && south[2] < 0);
  assert.ok(solarDirection(44, 0)[1] < 0);
  for (const lat of [-90, 0, 44, 90]) close(Math.hypot(...solarDirection(lat, 17.8)), 1);
});

test('automatic time wraps at midnight and manual time and weather are independent', () => {
  const cycle = new EnvironmentCycle(7);
  cycle.advance(DAY_SECONDS * 8 / 24);
  close(cycle.hour, 0.5);
  cycle.setWeather('rain');
  assert.equal(cycle.timeMode, 'auto');
  cycle.setTime('night');
  cycle.advance(22);
  close(cycle.hour, 0);
  close(cycle.weather.rain, 1);
  cycle.setTime('auto');
  cycle.advance(50);
  close(cycle.hour, 1);
  assert.equal(cycle.weatherMode, 'rain');
  close(cycle.weather.rain, 1);
});

test('weather ramps from its current value and the surface stays wet after rain', () => {
  const cycle = new EnvironmentCycle(7);
  cycle.setWeather('rain');
  close(cycle.weather.rain, 0);
  cycle.advance(11);
  close(cycle.weather.rain, 0.5);
  assert.ok(cycle.weather.clouds > 0.29 && cycle.weather.haze > 0.0013);
  const partial = { ...cycle.weather };
  cycle.setWeather('cloudy');
  assert.deepEqual(cycle.weather, partial);
  cycle.advance(11);
  close(cycle.weather.rain, 0.25);
  cycle.setWeather('rain');
  cycle.advance(55);
  assert.ok(cycle.wetness > 0.95);
  const wet = cycle.wetness;
  cycle.setWeather('clear');
  cycle.advance(22);
  close(cycle.weather.rain, 0);
  assert.ok(cycle.wetness < wet && cycle.wetness > 0.6);
  cycle.advance(110);
  assert.ok(cycle.wetness < 0.15);
});

test('automatic weather builds cloud cover before rain and dries through overcast', () => {
  const cycle = new EnvironmentCycle(7);
  cycle.advance(70);
  close(cycle.weather.clouds, 0.72);
  close(cycle.weather.rain, 0);
  let sawRain = false, sawOvercastAfterRain = false, sawClearAgain = false;
  for (let t = 70; t < 320; t++) {
    cycle.advance(1);
    const { clouds, rain } = cycle.weather;
    sawRain ||= rain > 0.99;
    sawOvercastAfterRain ||= sawRain && clouds > 0.7 && clouds < 0.73 && rain < 0.001;
    sawClearAgain ||= sawOvercastAfterRain && clouds < 0.3;
  }
  assert.ok(sawClearAgain);
});
