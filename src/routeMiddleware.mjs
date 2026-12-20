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

  // Count article headings only, excluding Starlight's automatic overview link.
  const { minHeadingLevel, maxHeadingLevel } = route.toc;
  const sections = route.headings.filter(
    ({ depth }) => depth >= minHeadingLevel && depth <= maxHeadingLevel,
  );
  if (sections.length < 2) {
    route.toc = undefined;
    return;
  }

  // Keep any leading subheadings nested under the generated overview.
  route.toc.items = route.toc.items.flatMap((item) =>
    item.slug === '_top' ? item.children : [item],
  );
});
