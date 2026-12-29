import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { getCollection } from 'astro:content';

// Flatten Starlight's folder groups so order applies across the entire guide.
function flatten(entries) {
  return entries.flatMap((entry) =>
    entry.type === 'group' ? flatten(entry.entries) : [entry],
  );
}

function pageId(link) {
  return decodeURI(link.href).replace(/^\/|\/$/g, '');
}

function orderedSidebar(entries, docs) {
  const settings = new Map(
    docs.map(({ id, data }) => [id.replace(/(^|\/)index$/, ''), data.sidebar]),
  );
  const order = (link) => settings.get(pageId(link))?.order ?? Infinity;
  return flatten(entries).sort(
    (a, b) => order(a) - order(b) || a.label.localeCompare(b.label, 'ru'),
  );
}

function simplifyToc(items) {
  return items.map((item) => {
    const children = simplifyToc(item.children);
    // Skip a single subheading but keep any branches below it accessible.
    return { ...item, children: children.length === 1 ? children[0].children : children };
  });
}

function setMetadata({ head, entry }, docs) {
  const canonical = head.find(tag => tag.attrs?.rel === 'canonical')?.attrs.href;
  if (!canonical) return;
  const url = new URL(canonical);
  const home = url.pathname === '/';
  const meta = key => head.find(tag => tag.attrs?.property === key).attrs;
  const name = meta('og:site_name').content;
  const title = head.find(tag => tag.tag === 'title');
  if (home) {
    title.content = name;
    meta('og:type').content = 'website';
  }
  meta('og:title').content = title.content;
  meta('og:locale').content = 'ru_RU';
  if (entry.id === '404' || url.pathname.startsWith('/404')) {
    if (!head.some(tag => tag.attrs?.name === 'robots')) {
      head.push({ tag: 'meta', attrs: { name: 'robots', content: 'noindex' } });
    }
    return;
  }
  const image = new URL('/vanadzor.jpg', url).href;
  const properties = {
    'og:image': image,
    'og:image:width': '1200',
    'og:image:height': '630',
    'og:image:alt': 'Панорама Ванадзора',
  };
  for (const [property, content] of Object.entries(properties)) {
    head.push({ tag: 'meta', attrs: { property, content } });
  }
  head.push({ tag: 'meta', attrs: { name: 'twitter:image', content: image } });

  const crumbs = [{ name, item: url.origin + '/' }];
  const parent = docs.find(doc => doc.id === entry.id.split('/')[0]);
  if (parent && parent.id !== entry.id) {
    crumbs.push({ name: parent.data.title, item: new URL('/' + parent.id + '/', url).href });
  }
  crumbs.push({ name: entry.data.title, item: canonical });
  const schema = home
    ? { '@type': 'WebSite', name, url: canonical, inLanguage: 'ru' }
    : {
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map((crumb, i) => ({
          '@type': 'ListItem', position: i + 1, ...crumb,
        })),
      };
  head.push({
    tag: 'script',
    attrs: { type: 'application/ld+json' },
    content: JSON.stringify({ '@context': 'https://schema.org', ...schema }).replaceAll('<', '\\u003c'),
  });
}

export const onRequest = defineRouteMiddleware(async ({ locals }) => {
  const route = locals.starlightRoute;
  const docs = await getCollection('docs');
  setMetadata(route, docs);
  // Keep nested pages in the full reading order for Previous and Next.
  const links = orderedSidebar(route.sidebar, docs);
  const current = links.findIndex((link) => link.isCurrent);
  if (current !== -1) {
    for (const [key, offset] of [
      ['prev', -1],
      ['next', 1],
    ]) {
      const setting = route.entry.data[key];
      if (setting === undefined || setting === true) {
        route.pagination[key] = links[current + offset];
      }
    }
  }

  // Show only top-level sections and highlight the current page's section.
  const section = route.entry.id.split('/')[0];
  route.sidebar = links
    .filter((link) => !pageId(link).includes('/'))
    .map((link) => pageId(link) === section ? { ...link, isCurrent: true } : link);

  if (!route.toc) return;

  // Treat headings before the first section as top-level links.
  const sections = route.toc.items.flatMap((item) =>
    item.slug === '_top' ? item.children : [item],
  );
  const items = simplifyToc(sections);
  if (!items.length || (items.length === 1 && !items[0].children.length)) {
    route.toc = undefined;
  } else {
    route.toc.items = items;
  }
});
