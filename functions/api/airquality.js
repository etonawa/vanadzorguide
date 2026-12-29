import { cachedReading } from '../../src/cachedReading.js';

const region = 'https://airquality.am/ru/air-quality-app/v1/region/vanadzor.json';

function usable(data, now) {
  return data && Number.isInteger(data.aqi) && data.aqi >= 0 &&
    Number.isFinite(data.observedAt) && data.observedAt <= now + 60_000 &&
    now - data.observedAt < 3 * 3600_000;
}

async function fetchAirQuality(now) {
  const response = await fetch(region, { signal: AbortSignal.timeout(5000), redirect: 'error' });
  if (!response.ok) return { failure: 'HTTP ' + response.status };
  const reading = await response.json();
  // AirQuality.am already aggregates the city stations and calculates US AQI.
  const data = { aqi: reading.aqi, observedAt: Date.parse(reading.measurement_time) };
  if (reading.slug !== 'vanadzor' || !usable(data, now)) {
    return { failure: 'Invalid or outdated observation' };
  }
  return { data };
}

export function onRequestGet({ env }) {
  return cachedReading(env.WEATHER_CACHE, 'vanadzor-air-v1', fetchAirQuality, usable);
}
