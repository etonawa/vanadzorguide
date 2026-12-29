const panel = document.querySelector('.weather-pair');
const clock = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Yerevan', hour: '2-digit', minute: '2-digit',
});
const icons = {
  '01': ['☀️', '🌙', 'Ясно'],
  '02': ['🌤️', '☁️', 'Малооблачно'],
  '03': ['⛅', '☁️', 'Переменная облачность'],
  '04': ['☁️', '☁️', 'Пасмурно'],
  '09': ['🌧️', '🌧️', 'Ливень'],
  '10': ['🌦️', '🌧️', 'Дождь'],
  '11': ['⛈️', '⛈️', 'Гроза'],
  '13': ['🌨️', '🌨️', 'Снег'],
  '50': ['🌫️', '🌫️', 'Дымка или туман'],
};
const degrees = value => {
  const rounded = Math.round(value);
  return (rounded > 0 ? '+' : '') + rounded + '°C';
};

function renderTime(element, reading) {
  const stale = reading && Date.now() - reading.observedAt >= 3600_000;
  element.hidden = !stale;
  if (!stale) return;
  element.dateTime = new Date(reading.observedAt).toISOString();
  element.textContent = 'Данные на ' + clock.format(reading.observedAt);
}

function renderWeather(last) {
  renderTime(panel.querySelector('[data-weather-time]'), last);
  panel.querySelector('[data-weather-status]').hidden = Boolean(last);
  panel.querySelector('.weather-readings').hidden = !last;
  if (!last) return;
  const [day, night, label] = icons[last.icon.slice(0, 2)] ?? ['🌡️', '🌡️', 'Температура'];
  const current = panel.querySelector('.weather-current');
  const icon = current.querySelector('span');
  icon.textContent = last.icon.endsWith('n') ? night : day;
  icon.setAttribute('aria-label', label);
  current.querySelector('strong').textContent = degrees(last.temperature);
  panel.querySelector('[data-feels-like]').textContent = degrees(last.feelsLike);
  panel.querySelector('[data-humidity]').textContent = Math.round(last.humidity) + '%';
}

// US AQI bands: https://www.airnow.gov/aqi/aqi-basics/
const bands = [
  [50, '#16a34a', 'Хорошее'],
  [100, '#eab308', 'Небольшое загрязнение'],
  [150, '#f97316', 'Опасно для чувствительных групп'],
  [200, '#dc2626', 'Вредный воздух'],
  [300, '#9333ea', 'Очень вредный воздух'],
  [Infinity, '#881337', 'Опасный для здоровья воздух'],
];

function renderAir(last) {
  renderTime(panel.querySelector('[data-air-time]'), last);
  const value = panel.querySelector('.air-quality');
  const title = panel.querySelector('[data-air-label]');
  panel.querySelector('[data-air-status]').hidden = Boolean(last);
  value.hidden = !last;
  title.hidden = !last;
  if (!last) return;
  const [, color, label] = bands.find(([max]) => last.aqi <= max);
  value.style.setProperty('--aqi-color', color);
  value.textContent = last.aqi + ' AQI';
  title.textContent = label;
}

function recent(reading) {
  return Number.isFinite(reading?.observedAt) && Date.now() - reading.observedAt < 3 * 3600_000;
}

async function read(url, valid) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
    if (!response.ok) return;
    const data = await response.json();
    if (recent(data) && valid(data)) return data;
  } catch {
    // A failed request shouldn't discard the other source's reading.
  }
}

let weather, air, timer, refreshing = false;
let nextCheckAt = 0;

async function refresh() {
  clearTimeout(timer);
  if (document.hidden || refreshing) return;
  // Switching tabs should resume the existing interval, including shorter retries.
  const remaining = nextCheckAt - Date.now();
  if (remaining > 0) {
    timer = setTimeout(refresh, remaining);
    return;
  }
  refreshing = true;
  const [nextWeather, nextAir] = await Promise.all([
    read('/api/weather', data => typeof data.icon === 'string' &&
      [data.temperature, data.feelsLike, data.humidity].every(Number.isFinite)),
    read('/api/airquality', data => Number.isInteger(data.aqi) && data.aqi >= 0),
  ]);
  refreshing = false;
  weather = nextWeather ?? (recent(weather) ? weather : undefined);
  air = nextAir ?? (recent(air) ? air : undefined);

  renderWeather(weather);
  renderAir(air);
  const delay = (nextWeather && nextAir ? 15 : 5) * 60_000;
  nextCheckAt = Date.now() + delay;
  if (!document.hidden) timer = setTimeout(refresh, delay);
}

document.addEventListener('visibilitychange', refresh);
refresh();
