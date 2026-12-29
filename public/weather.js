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

let last;
function render() {
  const age = Date.now() - last?.observedAt;
  const show = age < 3 * 3600_000;
  panel.querySelector('.weather-fallback').hidden = show;
  for (const el of panel.querySelectorAll('.weather-current, .weather-details, .weather-credit')) {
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

let timer;
async function refresh() {
  clearTimeout(timer);
  if (document.hidden) return;
  let delay = 5 * 60_000;
  try {
    const response = await fetch('/api/weather', { signal: AbortSignal.timeout(9000) });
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
  render();
  clearTimeout(timer);
  timer = setTimeout(refresh, delay);
}
document.addEventListener('visibilitychange', refresh);
refresh();
