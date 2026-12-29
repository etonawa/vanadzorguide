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
  const age = Date.now() - last?.observedAt;
  const show = age < 3 * 3600_000;
  panel.querySelector('.weather-fallback').hidden = show;
  for (const el of panel.querySelectorAll('.weather-current, .weather-details')) {
    el.hidden = !show;
  }
  time.textContent = '';
  if (!show) return;
  const [day, night, label] = icons[last.icon.slice(0, 2)] ?? ['🌡️', '🌡️', 'Температура'];
  const icon = current.querySelector('span');
  icon.textContent = last.icon.endsWith('n') ? night : day;
  icon.setAttribute('aria-label', label);
  current.querySelector('strong').textContent = degrees(last.temperature);
  panel.querySelector('[data-feels-like]').textContent = degrees(last.feelsLike);
  panel.querySelector('[data-humidity]').textContent = Math.round(last.humidity) + '%';
  time.textContent = (age >= 3600_000 ? 'Последние данные на ' : 'На ') + clock.format(last.observedAt);
}

// US AQI bands: https://www.airnow.gov/aqi/aqi-basics/
const bands = [
  [50, '#16a34a', 'Хорошее', 'Загрязнение воздуха практически не влияет на здоровье.'],
  [100, '#eab308', 'Умеренное', 'У людей, чувствительных к загрязнению воздуха, может немного ухудшиться самочувствие.'],
  [150, '#f97316', 'Вредно для чувствительных групп', 'Дети, пожилые люди и люди с болезнями сердца или лёгких могут почувствовать себя хуже.'],
  [200, '#dc2626', 'Вредное', 'Загрязнение воздуха может повлиять на всех, особенно на чувствительных людей.'],
  [300, '#9333ea', 'Очень вредное', 'Риск серьёзных последствий для здоровья повышен для всех.'],
  [Infinity, '#881337', 'Опасное', 'Воздух представляет серьёзную опасность для здоровья всех жителей.'],
];

function renderAir(last) {
  const value = panel.querySelector('.air-quality');
  const note = panel.querySelector('.air-quality-note');
  const stamp = panel.querySelector('[data-air-time]');
  const age = Date.now() - last?.observedAt;
  const show = age < 3 * 3600_000 && Number.isInteger(last.aqi) && last.aqi >= 0;
  value.hidden = !show;
  note.hidden = !show;
  if (!show) {
    stamp.removeAttribute('datetime');
    stamp.textContent = '· нет данных';
    return;
  }
  const [, color, label, explanation] = bands.find(([max]) => last.aqi <= max);
  stamp.dateTime = new Date(last.observedAt).toISOString();
  stamp.textContent = (age >= 3600_000 ? '· последние данные на ' : '· ') + clock.format(last.observedAt);
  value.style.setProperty('--aqi-color', color);
  value.textContent = label + ' · ' + last.aqi + ' AQI';
  note.textContent = explanation;
}

// Each source has its own refresh cycle and last successful observation.
function watchReading(url, render) {
  let timer, last;
  async function refresh() {
    clearTimeout(timer);
    if (document.hidden) return;
    let delay = 5 * 60_000;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
      if (response.ok) {
        const data = await response.json();
        if (Number.isFinite(data.observedAt)) {
          last = data;
          delay = 15 * 60_000;
        }
      }
    } catch {
      // Keep a recent reading if the connection drops.
    }
    render(last);
    clearTimeout(timer);
    timer = setTimeout(refresh, delay);
  }
  document.addEventListener('visibilitychange', refresh);
  refresh();
}

watchReading('/api/weather', renderWeather);
watchReading('/api/airquality', renderAir);
