import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet } from '../functions/api/airquality.js';

test('Vanadzor city AQI uses its own cache, accepts zero and expires stale readings', async t => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now });
  const reading = { slug: 'vanadzor', measurement_time: new Date(now).toISOString(), aqi: 0 };
  const provider = t.mock.method(globalThis, 'fetch', async () => Response.json(reading));
  const storage = new Map();
  const env = { WEATHER_CACHE: {
    async get(key) { return storage.get(key); },
    async put(key, value) { storage.set(key, JSON.parse(value)); },
  } };
  const get = () => onRequestGet({ env });
  const first = await (await get()).json();
  assert.deepEqual(first, { aqi: 0, observedAt: now });
  assert.equal(provider.mock.calls[0].arguments[0], 'https://airquality.am/ru/air-quality-app/v1/region/vanadzor.json');
  await get();
  assert.equal(provider.mock.callCount(), 1);
  t.mock.timers.tick(15 * 60000);
  reading.aqi = null;
  assert.deepEqual(await (await get()).json(), first);
  assert.equal(provider.mock.callCount(), 2);
  t.mock.timers.tick(3 * 3600000);
  reading.aqi = 103;
  assert.equal((await get()).status, 503);
  storage.clear();
  reading.measurement_time = new Date().toISOString();
  reading.slug = 'yerevan';
  assert.equal((await get()).status, 503);
  t.mock.timers.tick(5 * 60000);
  reading.slug = 'vanadzor';
  assert.equal((await (await get()).json()).aqi, 103);
});
