const panel = document.querySelector('.weather-preview');
const current = panel.querySelector('.weather-current');
const time = panel.querySelector('[data-weather-time]');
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

function renderWeather(last) {
  const show = Boolean(last);
  panel.querySelector('.weather-fallback').hidden = show;
  for (const el of panel.querySelectorAll('.weather-current, .weather-details')) {
    el.hidden = !show;
  }
  if (!show) return;
  const [day, night, label] = icons[last.icon.slice(0, 2)] ?? ['🌡️', '🌡️', 'Температура'];
  const icon = current.querySelector('span');
  icon.textContent = last.icon.endsWith('n') ? night : day;
  icon.setAttribute('aria-label', label);
  current.querySelector('strong').textContent = degrees(last.temperature);
  panel.querySelector('[data-feels-like]').textContent = degrees(last.feelsLike);
  panel.querySelector('[data-humidity]').textContent = Math.round(last.humidity) + '%';
}

// US AQI bands: https://www.airnow.gov/aqi/aqi-basics/
const bands = [
  [50, '#16a34a', 'Хорошее', 'Загрязнение воздуха практически не влияет на здоровье.'],
  [100, '#eab308', 'Умеренное', 'У чувствительных людей может немного ухудшиться самочувствие.'],
  [150, '#f97316', 'Вредно для чувствительных групп', 'В группе риска дети, пожилые люди и люди с болезнями сердца или лёгких.'],
  [200, '#dc2626', 'Вредное', 'Загрязнение воздуха может повлиять на всех, особенно на чувствительных людей.'],
  [300, '#9333ea', 'Очень вредное', 'Риск серьёзных последствий для здоровья повышен для всех.'],
  [Infinity, '#881337', 'Опасное', 'Воздух представляет серьёзную опасность для здоровья всех жителей.'],
];

function renderAir(last) {
  const value = panel.querySelector('.air-quality');
  const details = panel.querySelector('.weather-air');
  panel.querySelector('[data-air-status]').hidden = Boolean(last);
  value.hidden = !last;
  details.hidden = !last;
  if (!last) return;
  const [, color, label, explanation] = bands.find(([max]) => last.aqi <= max);
  value.style.setProperty('--aqi-color', color);
  value.querySelector('[data-aqi]').textContent = last.aqi;
  details.querySelector('[data-air-label]').textContent = label;
  details.querySelector('.air-quality-note').textContent = explanation;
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
async function refresh() {
  clearTimeout(timer);
  if (document.hidden || refreshing) return;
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

  // Use the older displayed observation so neither looks fresher than it is.
  const oldest = Math.min(weather?.observedAt ?? Infinity, air?.observedAt ?? Infinity);
  const prefix = Date.now() - oldest >= 3600_000 ? 'Последние данные на ' : 'На ';
  time.textContent = Number.isFinite(oldest) ? prefix + clock.format(oldest) : '';
  timer = setTimeout(refresh, (nextWeather && nextAir ? 15 : 5) * 60_000);
}

document.addEventListener('visibilitychange', refresh);
refresh();
