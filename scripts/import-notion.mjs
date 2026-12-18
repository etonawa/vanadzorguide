import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { unzipSync } from 'fflate';
import { parse } from 'csv-parse/sync';
import assert from 'node:assert/strict';
import sharp from 'sharp';

const excluded = /beta|todo\b|Sync Documentation/i;
function archive(path) {
  const entries = unzipSync(readFileSync(path), {
    filter: (e) => !excluded.test(e.name),
  });
  return Object.entries(entries).map(([path, bytes]) => ({
    path,
    bytes,
    id: path.match(/ ([a-f0-9]{32})(?:_all)?\./)?.[1],
    body: /\.(md|csv|html)$/.test(path)
      ? new TextDecoder()
          .decode(bytes)
          .replace(/\r/g, '')
          .replace(/^The-Vanadzor-Index_Bridge_Key:.*\n?/gim, '')
      : '',
  }));
}
const [mdPath, htmlPath] = process.argv.slice(2);
assert(mdPath && htmlPath, 'Pass the Markdown ZIP followed by the HTML ZIP');
const md = archive(mdPath),
  html = archive(htmlPath);
const pages = md.filter((f) => f.path.endsWith('.md'));

const page = (name) =>
  pages.find((f) => basename(f.path).startsWith(name + ' '));
const root = page('Гид по Ванадзору'),
  social = page('Инструкция как получить соцкарту в Ванадзоре');
const tour = page('Туризм work in progress'),
  changes = page('Чейнджлоги');
const full = [
  'Контакты и база знаний',
  'Маршрутки из Ванадзора',
  'Транспорт и доставка',
].map((name) =>
  md.find(
    (f) =>
      basename(f.path).startsWith(name + ' ') && f.path.endsWith('_all.csv'),
  ),
);
const rows = (f) =>
  parse(f.body, {
    columns: (cols) => cols.map((k) => (/bridge_key/i.test(k) ? false : k)),
    skip_empty_lines: true,
  });
const [contacts, buses, transport] = full.map(rows);
const cards = pages.filter((f) => f.path.split('/').length === 3);
const title = (f) => f.body.split('\n')[0].slice(2).trim();
const notes = (f) => f.body.trim().split(/\n\n/).slice(2).join('\n\n');

// This importer is intentionally specific to the December export. Stage outside the site.
const stage = 'tmp/migration';
const paths = {};
function save(path, data) {
  const file = join(stage, path);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, data);
}
const docs = 'src/content/docs/';
function article(slug, name, body) {
  const text =
    '---\ntitle: ' +
    JSON.stringify(name) +
    '\n---\n\n' +
    body
      .trim()
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n') +
    '\n';
  assert(
    !/bridge_key|\bbeta\b|\btodo\b|Sync Documentation|Untitled|[a-f0-9]{32}\.(md|csv)/i.test(
      text,
    ),
    slug,
  );
  save(docs + slug + '.md', text);
}
assert.deepEqual(
  [contacts.length, buses.length, transport.length],
  [324, 23, 70],
);
for (const f of full)
  assert.equal(
    f.body,
    html.find((g) => g.id === f.id && g.path.endsWith('.csv')).body,
  );

const directory = [];
const carriers = [];
const records = new Map();
function bind(index, table) {
  const folder = basename(full[index].path).split(' ' + full[index].id)[0];
  const files = cards.filter((f) => f.path.split('/')[1] === folder);
  for (const [i, r] of table.entries()) {
    const name = (r.Заголовок || r.Name).trim();
    const group = index === 2 ? 'transport/directory' : 'contacts';
    const anchor = (index === 2 ? 'service-' : 'contact-') + (i + 1);
    const url = '/' + group + '/#' + anchor;
    const item = { r, name, anchor, url };
    (index === 2 ? carriers : directory).push(item);
    let matches = files.filter((f) => title(f) === name);
    if (matches.length > 1)
      matches = matches.filter((f) =>
        ['Категория', 'Подкатегория', 'Телефон', 'Локация'].every(
          (k) => !r[k] || f.body.includes(k + ': ' + r[k]),
        ),
      );
    assert(matches.length <= 1, name);
    if (matches.length) {
      const f = matches[0];
      assert(!records.has(f.id), name);
      item.file = f.path;
      records.set(f.id, item);
      paths[f.path] = url;
      item.note = notes(f);
    }
  }
  for (const f of files) assert(records.has(f.id), f.path);
}
bind(0, contacts);
bind(2, transport);
const sections = [
  'moving',
  'city',
  'community',
  'housing',
  'utilities',
  'documents',
  'health',
  'children',
  'pets',
  'leisure',
  'shopping',
  'services',
  'transport',
  'help',
  'contacts',
];
const targets = new Map([
  [social.id, '/documents/social-card/'],
  [tour.id, '/tourism/'],
  [changes.id, '/changes/'],
  [full[0].id, '/contacts/'],
  [full[1].id, '/transport/minibuses/'],
  [full[2].id, '/transport/directory/'],
]);
for (const f of md) if (targets.has(f.id)) paths[f.path] = targets.get(f.id);
paths[root.path] = '/';
for (const f of cards)
  if (!records.has(f.id)) paths[f.path] = '/transport/minibuses/';

const rootLinks = {
  'разделе транспорта': 'transport',
  инструкция: 'utilities/#leaves',
  'учиться читать': 'leisure',
  'информацией для родителей': 'children',
  'раздел аренды': 'housing',
  'раздел грузоперевозок': 'transport/directory',
  'список отелей': 'housing/#hotels',
  'междугородних сборных такси': 'transport/directory',
  'теннисная академия': 'leisure',
  ссылка: 'housing',
  'раздел контактов мастеров по ремонту': 'services',
  'адрес для открытия ИП': 'documents',
  'таблица контактов': 'contacts',
};
const [intro, ...parts] = root.body.split(/^## /m);
assert.equal(parts.length, sections.length);
const views = new Map();
const occurrences = new Map();
const used = new Set();
let placements = 0;
for (const f of md.filter((f) => basename(f.path).startsWith('Untitled '))) {
  const source = [root, tour].find((g) => g.body.includes(f.id));
  const uuid = f.id.replace(/^(.{8})(....)(....)(....)(.*)$/, '$1-$2-$3-$4-$5');
  const table = html
    .find((g) => g.id === source.id)
    .body.split(uuid)[1]
    .split('</table>')[0];
  const ids = [...table.matchAll(/data-notion-page-id="([^"]+)"/g)].map((x) =>
    x[1].replaceAll('-', ''),
  );
  const list = rows(f);
  assert.equal(ids.length, list.length);
  const slug =
    source === tour
      ? 'tourism'
      : sections[parts.findIndex((part) => part.includes(f.id))];
  assert(slug, f.path);
  views.set(
    f.id,
    ids.map((id, i) => {
      const item = records.get(id);
      assert.equal(item.name, list[i].Заголовок.trim());
      // Resolve every destination before rendering cross-references in notes.
      if (!used.has(id)) {
        item.url = '/' + slug + '/#' + item.anchor;
        paths[item.file] = item.url;
        used.add(id);
      }
      const key = slug + '/' + item.anchor;
      const n = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, n);
      placements++;
      return { item, anchor: item.anchor + (n === 1 ? '' : '-' + n) };
    }),
  );
}
assert.deepEqual([views.size, placements, used.size], [22, 297, 272]);
const pointer = directory.find(
  (item) =>
    item.r.Категория === 'Транспорт' && item.r.Ссылка.includes(full[2].id),
);
assert(pointer?.file);
pointer.url = paths[pointer.file] = '/transport/directory/';
const remaining = directory.filter((item) => item.url.startsWith('/contacts/'));
assert.equal(remaining.length, 51);

function rewrite(text, slug) {
  return text.replace(
    /(!?)\[([^\]\n]*)\]\(((?:[^()\n]|\([^()\n]*\))+)\)/g,
    (original, image, label, target) => {
      if (/^(https?:|tel:|\/)/.test(target)) return original;
      if (image)
        return '![Терминал электронной очереди](../../../assets/queue.png)';
      const id = decodeURIComponent(target).match(
        /([a-f0-9]{32})\.(?:md|csv)/,
      )?.[1];
      if (views.has(id)) {
        paths[md.find((f) => f.id === id).path] =
          slug === 'index' ? '/' : '/' + slug + '/';
        const list = views
          .get(id)
          .map(({ item, anchor }) => entry(item, slug, anchor))
          .join('\n\n');
        return slug === 'housing'
          ? '<div id="hotels"></div>\n\n## Гостиницы\n\n' + list
          : list;
      }
      let url = targets.get(id) || records.get(id)?.url;
      if (id === root.id) {
        const section =
          label === 'информация'
            ? text.includes('валюты')
              ? 'documents'
              : 'utilities'
            : rootLinks[label];
        assert(section, label);
        url = '/' + section + (section.includes('#') ? '' : '/');
      }
      assert(url, original);
      return '[' + (id === tour.id ? 'Туризм' : label) + '](' + url + ')';
    },
  );
}
function field(label, value) {
  if (!value) return '';
  if (value.includes('etonawa.notion.site/')) return '';
  if (/^https?:\/\/\S+$/.test(value))
    return label === 'Ссылка' ? '<' + value + '>' : '[' + label + '](<' + value + '>)';
  if (/^\+?\d{6,}$/.test(value)) return '[' + value + '](tel:' + value + ')';
  return value.trim();
}
function details({ r, note }, slug) {
  const info = [
    r.Адрес,
    field('На карте', r.Локация),
    field('Ссылка', r.Ссылка),
    field('Android', r.Android),
    field('iOS', r.iOS),
    ...Object.keys(r)
      .filter((k) => k.startsWith('Телефон'))
      .map((k) => field(k, r[k])),
  ];
  return [
    info.filter(Boolean).join(' · '),
    r.Детали,
    r.Цены,
    note && rewrite(note, slug),
  ].filter(Boolean);
}
function entry(item, slug, anchor = item.anchor) {
  const { r, name } = item;
  const tags = [
    r.Подкатегория,
    r.Метки,
    r['Для туристов'] === 'Yes' && 'Для туристов',
  ].filter(Boolean);
  const heading =
    '<span id="' +
    anchor +
    '"></span>**' +
    name +
    '**' +
    (tags.length ? ' — ' + tags.join(' · ') : '');
  const [info, ...extra] = details(item, slug);
  const content = [heading, info, ...extra].filter(Boolean).join('\n\n');
  return '- ' + content.replace(/\n(?=.)/g, '\n  ');
}
const otherContacts = [
  'Здесь собраны дополнительные контакты, которые не вошли в тематические разделы гида.',
];
for (const [category, items] of Map.groupBy(
  remaining,
  (item) => item.r.Категория,
)) {
  otherContacts.push(
    '## ' + category,
    items.map((item) => entry(item, 'contacts')).join('\n\n'),
  );
}
const transportSections = [];
for (const [category, items] of Map.groupBy(
  carriers,
  (item) => item.r.Категория.split(', ')[0],
)) {
  const blocks = items.map((item) =>
    [
      '<div id="' + item.anchor + '"></div>\n\n**' + item.name + '**',
      item.r.Категория.split(', ').slice(1).join(', '),
      ...details(item, 'transport/directory'),
    ]
      .filter(Boolean)
      .join('\n\n'),
  );
  transportSections.push('## ' + category, blocks.join('\n\n---\n\n'));
}
article(
  'transport/directory',
  'Транспорт и доставка',
  transportSections.join('\n\n'),
);
const cols = [
  'Направление',
  'Время выезда',
  'Цена',
  'Номер',
  'Контакт водителя',
  'Дополнения',
];
const tableRow = (values) =>
  '| ' +
  values
    .map((x) => x.replaceAll('|', '\\|').replaceAll('\n', '<br>'))
    .join(' | ') +
  ' |';
article(
  'transport/minibuses',
  'Маршрутки из Ванадзора',
  [
    tableRow(cols),
    tableRow(cols.map(() => '---')),
    ...buses.map((r) => tableRow(cols.map((k) => r[k]))),
  ].join('\n'),
);
const queue = md.find((f) => f.path.endsWith('.png'));
const cover = html.find((f) => f.path.endsWith('DJI_0621.jpg'));
save(
  'src/assets/queue.png',
  await sharp(queue.bytes).autoOrient().png().toBuffer(),
);
save(
  'src/assets/vanadzor.jpg',
  await sharp(cover.bytes)
    .autoOrient()
    .resize({ width: 1440, withoutEnlargement: true })
    .jpeg({ quality: 86 })
    .toBuffer(),
);
paths[queue.path] = 'src/assets/queue.png';
paths[cover.path] = 'src/assets/vanadzor.jpg';
article(
  'documents/social-card',
  title(social),
  rewrite(
    social.body
      .slice(social.body.indexOf('\n'))
      .replace(/^\[(?=Почта|Паспортный)/gm, '   - ['),
    'documents/social-card',
  ),
);

article(
  'changes',
  'История изменений',
  changes.body
    .split('\n')
    .slice(1)
    .map((line) => rewrite(line, 'changes'))
    .join('\n')
    .replace('Добавлена [ссылка](/housing/) на чат по поиску коливинга', 'На странице [/housing/](/housing/) добавлена ссылка на чат по поиску коливинга'),
);
const tourism = tour.body
  .split('\n')
  .slice(1)
  .join('\n')
  .replace(/\*тут ещё.*\*/, ':::note\nРаздел о туризме ещё в работе.\n:::')
  .replace(
    /1\. достопримечательности[\s\S]*?(?=\[Untitled\])/,
    '## Места для туристов\n\n',
  )
  .replace('вне Ванадзора', '## Вне Ванадзора');
article('tourism', 'Туризм', rewrite(tourism, 'tourism'));
const nav = [];
for (const [i, part] of parts.entries()) {
  const slug = sections[i];
  const name =
    slug === 'contacts'
      ? 'Справочник'
      : part.split('\n')[0].replace('🚧 ', '').trim();
  nav.push('- [' + name + '](/' + slug + '/)');
  let content = part
    .slice(part.indexOf('\n'))
    .split('- Здесь мы проверяем')[0]
    .replace(/^#### /gm, '## ')
    .replace(
      /^(Контакты служб|Учреждения|Электронные услуги|Клиники и врачи|Аптеки|Стоматология|Анализы|Кафе, рестораны|Досуг|Фитнес|Обучение|Услуги|Еда на заказ|Ремонт|Уход за собой|Магазины|Клининг)\s*$/gm,
      '## $1\n',
    )
    .replace('<aside>', ':::note[Расписание и контакты]')
    .replace('</aside>', ':::');
  if (slug === 'utilities')
    content = content
      .replace(
        /(\| Вода .*?\|)\n\| --- \| --- \|/,
        '| Услуга | Тариф |\n| --- | --- |\n$1',
      )
      .replace(/^\| Электричество [\s\S]*?квартире\) \|/m, (s) =>
        s.replace(/\n(?!\|)/g, '<br>'),
      )
      .replace(
        '## Что делать, если сжигают листья',
        '<div id="leaves"></div>\n\n## Что делать, если сжигают листья',
      );
  if (slug === 'contacts') {
    article(slug, name, otherContacts.join('\n\n'));
    continue;
  }
  if (slug === 'help') content = content.replace(/^https?:/gm, '- $&');
  article(slug, name, rewrite(content, slug));
}
const welcome = intro
  .split('<aside>')[1]
  .split('</aside>')[0]
  .replace('💡', '')
  .replace(/^\[todo\].*$/gim, '');
const [about, credits, license] = intro
  .split('</aside>')[1]
  .trim()
  .split('\n\n');
article(
  'index',
  title(root),
  [
    '![Панорама Ванадзора](../../assets/vanadzor.jpg)',
    about,
    '## Разделы гида',
    nav.join('\n'),
    '## Обновления',
    rewrite(welcome.trim(), 'index'),
    '## Авторы и лицензия',
    credits.replace(
      'один из чатов, указанных ниже',
      'один из [городских чатов](/community/)',
    ),
    license,
  ].join('\n\n'),
);
for (const f of md) assert(paths[f.path], f.path);
save('paths.json', JSON.stringify(paths, null, 2));
console.log(
  'Staged in ' +
    stage +
    ': ' +
    records.size +
    ' linked cards, ' +
    placements +
    ' placements, ' +
    buses.length +
    ' departures.',
);
