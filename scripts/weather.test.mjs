import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet } from '../functions/api/weather.js';

test('Vanadzor weather is cached, retried and retired without exposing provider data', async t => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now });
  const provider = t.mock.method(globalThis, 'fetch', async () => Response.json({
    dt: Math.floor(now / 1000), main: { temp: 0, feels_like: -2, humidity: 65 },
    weather: [{ icon: '01n' }], extra: 'private',
  }));
  let saved;
  const cache = {
    async get() { return saved; },
    async put(key, json) { saved = JSON.parse(json); },
  };
  const env = { WEATHER_CACHE: cache, OPENWEATHER_API_KEY: 'test' };
  const get = () => onRequestGet({ env });
  assert.equal((await onRequestGet({ env: {} })).status, 503);
  const first = await (await get()).json();
  assert.deepEqual(first, {
    observedAt: Math.floor(now / 1000) * 1000, temperature: 0,
    feelsLike: -2, humidity: 65, icon: '01n',
  });
  t.mock.timers.tick(14 * 60000);
  await get();
  assert.equal(provider.mock.callCount(), 1);
  t.mock.timers.tick(60000);
  provider.mock.mockImplementation(async () => Response.json({ message: 'test' }, { status: 401 }));
  assert.deepEqual(await (await get()).json(), first);
  assert.equal(saved.failure, 'HTTP 401');
  await get();
  assert.equal(provider.mock.callCount(), 2);
  t.mock.timers.tick(3 * 3600000);
  assert.equal((await get()).status, 503);
  saved = undefined;
  provider.mock.mockImplementation(async () => Response.json({ main: {} }));
  assert.deepEqual(await (await get()).json(), { unavailable: true });
});
