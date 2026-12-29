const minute = 60_000;
const maxAge = 180 * minute;
const cacheKey = 'vanadzor-v2';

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
  if (!response.ok) return { failure: 'HTTP ' + response.status };
  const { main, weather, dt } = await response.json();
  const data = {
    temperature: main.temp, feelsLike: main.feels_like, humidity: main.humidity,
    icon: weather[0].icon, observedAt: dt * 1000,
  };
  if (!usable(data, now)) return { failure: 'Invalid or outdated observation', observedAt: data.observedAt };
  return { data };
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
    // Keep only a safe diagnostic in KV. Fetch errors can contain the URL and key.
    const result = await fetchWeather(key, now).catch(() => ({ failure: 'Request failed' }));
    data = result.data ?? data;
    const retryAt = now + (result.failure ? 5 : 15) * minute;
    try {
      await cache.put(cacheKey, JSON.stringify({ ...result, data, retryAt }), { expirationTtl: 10800 });
    } catch {
      // Concurrent refreshes can hit KV's per-key write limit.
    }
  }
  if (!usable(data, now)) return unavailable();
  return Response.json(data, { headers: { 'Cache-Control': 'public, max-age=60' } });
}
