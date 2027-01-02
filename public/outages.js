const panel = document.querySelector('[data-outages]');
const field = name => panel.querySelector('[data-' + name + ']');
const service = field('service'), period = field('period'), zone = field('zone'), street = field('street');
const list = field('results'), stamp = field('stamp'), health = field('health');
const labels = { electricity: '⚡ Электричество', water: '💧 Вода', gas: '🔥 Газ' };
const format = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Yerevan', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
});
function add(parent, tag, text, style) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (style) node.className = style;
  parent.append(node);
  return node;
}
let data, failed = false, lastTry = 0, loading = false, previous;
function render() {
  if (!data) {
    if (failed) stamp.textContent = 'Не удалось загрузить объявления. Проверим ещё раз автоматически.';
    return;
  }
  const now = Date.now();
  const stale = failed || now - data.generated > 15 * 60000;
  const offline = new Set();
  health?.replaceChildren();
  for (const [key, label] of Object.entries(labels)) {
    const checks = data.status.filter(s => s.utility === key);
    const ok = Math.min(...checks.map(s => s.ok || 0));
    if (!checks.length || stale || checks.some(s => !s.ok || s.failures || now - s.ok > (s.interval + 10) * 60000)) {
      offline.add(key);
    }
    if (health) add(health, 'p', label + ' · ' + (ok && checks.length ? format.format(ok) : 'нет данных')
      + (offline.has(key) ? ' · данные могут быть неполными' : ''));
  }
  stamp.textContent = 'Сводка на ' + format.format(data.generated) +
    (offline.size ? '. Данные могут быть неполными — ' + [...offline].map(k => labels[k]).join(', ') : '');
  const q = street?.value.trim().toLowerCase() || '';
  const items = data.outages.filter(r => r.expires > now &&
    (!service?.value || service.value === r.utility) &&
    (!zone?.value || r.zones.includes(zone.value)) &&
    (!period?.value || period.value === (r.start > now ? 'future' : 'now')) &&
    (!q || r.streets.some(s => s.toLowerCase().includes(q))));
  const key = JSON.stringify([items, items.map(r => r.start > now), [...offline], service?.value, zone?.value, period?.value, q]);
  if (key === previous) return;
  previous = key;
  list.replaceChildren();
  for (const r of items.slice(0, service ? items.length : 3)) {
    const details = add(list, 'details', '', 'outage-item');
    const row = add(details, 'summary', '', 'outage-row');
    add(row, 'span', labels[r.utility]);
    add(row, 'span', r.zones.join(', ') || 'Ванадзор · район не указан', 'outage-area');
    add(row, 'span', (r.start > now ? 'С ' : 'Сейчас · с ') + format.format(r.start), r.start > now ? '' : 'outage-now');
    const body = add(details, 'div', '', 'outage-areas');
    const col = add(body, 'div');
    add(col, 'strong', (r.end ? 'До ' : 'Ориентировочно до ') + format.format(r.expires));
    if (r.streets.length) {
      const names = add(col, 'ul');
      for (const name of r.streets) add(names, 'li', name);
    }
    if (r.source && /^https:\/\/(www\.ena\.am|customers\.vjur\.am|armenia-am\.gazprom\.com)\//.test(r.source)) {
      const link = add(col, 'a', 'Объявления оператора ↗');
      link.href = r.source;
      link.target = '_blank';
      link.rel = 'noopener';
    }
  }
  if (!items.length) add(list, 'p', q || service?.value || zone?.value || period?.value
    ? 'По выбранным фильтрам объявлений нет.'
    : offline.size ? 'В доступных данных объявлений нет.' : 'Текущих и предстоящих отключений не объявлено.');
}
async function refresh() {
  if (document.hidden || loading) return;
  if (Date.now() - lastTry < (failed ? 60000 : 300000)) return render();
  loading = true;
  lastTry = Date.now();
  try {
    const response = await fetch('https://vanadzorguide-outages.pavel-azroyan-4d8.workers.dev/current.json', {
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw Error();
    const snapshot = await response.json();
    if (!snapshot.generated || !Array.isArray(snapshot.outages) || !snapshot.status?.length) throw Error();
    if (zone && JSON.stringify(data?.zones) !== JSON.stringify(snapshot.zones)) {
      const current = zone.value;
      zone.length = 1;
      for (const name of snapshot.zones) zone.add(new Option(name, name));
      if (snapshot.zones.includes(current)) zone.value = current;
    }
    data = snapshot;
    failed = false;
  } catch {
    failed = true;
  } finally {
    loading = false;
    render();
  }
}
for (const control of [street, zone, service, period]) control?.addEventListener('input', render);
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 30000);
refresh();
