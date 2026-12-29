import { cachedReading } from '../../src/cachedReading.js';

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

export function onRequestGet({ env }) {
  const key = env.OPENWEATHER_API_KEY;
  return cachedReading(key && env.WEATHER_CACHE, cacheKey, now => fetchWeather(key, now), usable);
}
