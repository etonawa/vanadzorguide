import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

export const onRequest = defineRouteMiddleware(({ locals }) => {
  const route = locals.starlightRoute;
  if (!route.toc) return;

  // Count article headings only, excluding Starlight's automatic overview link.
  const { minHeadingLevel, maxHeadingLevel } = route.toc;
  const sections = route.headings.filter(
    ({ depth }) => depth >= minHeadingLevel && depth <= maxHeadingLevel,
  );
  if (sections.length < 2) route.toc = undefined;
});
