import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { getCollection } from 'astro:content';

// Flatten Starlight's folder groups so order applies across the entire guide.
function flatten(entries) {
  return entries.flatMap((entry) =>
    entry.type === 'group' ? flatten(entry.entries) : [entry],
  );
}

function orderedSidebar(entries, docs) {
  const settings = new Map(
    docs.map(({ id, data }) => [id.replace(/(^|\/)index$/, ''), data.sidebar]),
  );
  const meta = (link) =>
    settings.get(decodeURI(link.href).replace(/^\/|\/$/g, ''));
  const order = (link) => meta(link)?.order ?? Infinity;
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

export const onRequest = defineRouteMiddleware(async ({ locals }) => {
  const route = locals.starlightRoute;
  route.sidebar = orderedSidebar(route.sidebar, await getCollection('docs'));
  // Starlight computes pagination before middleware, using filesystem order.
  const links = route.sidebar;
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
