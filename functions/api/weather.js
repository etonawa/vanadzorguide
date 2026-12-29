const minute = 60_000;
const maxAge = 180 * minute;
const cacheKey = 'vanadzor-v1';

function usable(data, now) {
  return data && Number.isFinite(data.observedAt) && data.observedAt <= now + minute &&
    now - data.observedAt < maxAge &&
    Number.isFinite(data.temperature) && Number.isFinite(data.feelsLike) &&
    Number.isFinite(data.humidity) && data.humidity >= 0 && data.humidity <= 100 &&
    typeof data.icon === 'string' && /^\d\d[dn]$/.test(data.icon);
}

async function fetchWeather(key, now) {
  const url = new URL('https://api.openweathermap.org/data/2.5/weather');
  url.search = new URLSearchParams({
    lat: '40.8112', lon: '44.4852', units: 'metric', appid: key,
  });
  const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'error' });
  if (!response.ok) throw new Error('Weather provider unavailable');
  const { main, weather, dt } = await response.json();
  const data = {
    temperature: main.temp, feelsLike: main.feels_like, humidity: main.humidity,
    icon: weather[0].icon, observedAt: dt * 1000,
  };
  if (!usable(data, now)) throw new Error('Invalid observation');
  return data;
}

export async function onRequestGet({ env }) {
  const unavailable = () => Response.json({ unavailable: true }, {
    status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '300' },
  });
  const { WEATHER_CACHE: cache, OPENWEATHER_API_KEY: key } = env;
  if (!key || !cache) return unavailable();
  const now = Date.now();
  let saved;
  try {
    saved = await cache.get(cacheKey, 'json');
  } catch {
    return unavailable();
  }
  let data = saved?.data;
  if (!saved || now >= saved.retryAt) {
    let retryAt = now + 15 * minute;
    try {
      data = await fetchWeather(key, now);
    } catch {
      // Keep the last observation and back off even if the cache was empty.
      retryAt = now + 5 * minute;
    }
    try {
      await cache.put(cacheKey, JSON.stringify({ data, retryAt }), { expirationTtl: 10800 });
    } catch {
      // Concurrent refreshes can hit KV's per-key write limit.
    }
  }
  if (!usable(data, now)) return unavailable();
  return Response.json(data, { headers: { 'Cache-Control': 'public, max-age=60' } });
}
