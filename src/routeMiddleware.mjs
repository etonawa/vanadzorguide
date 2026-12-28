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

export const onRequest = defineRouteMiddleware(async ({ locals }) => {
  const route = locals.starlightRoute;
  // Keep nested pages in the full reading order for Previous and Next.
  const links = orderedSidebar(route.sidebar, await getCollection('docs'));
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
