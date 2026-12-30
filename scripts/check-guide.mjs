import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { parse } from 'parse5';
import assert from 'node:assert/strict';

const pages = new Map(),
  links = [],
  images = [],
  external = new Set();
const services = new Set();
const listingCounts = new Map(
  ['dining', 'entertainment', 'fitness', 'tourism'].map(
    (slug) => [`/leisure/${slug}/`, 0],
  ),
);
const accommodations = [];
const directory = readFileSync('src/content/docs/carriers.md', 'utf8');
const directoryEntries = directory.match(/^### /gm)?.length ?? 0;
const transportLinks = new Set();
const housing = readFileSync('src/content/docs/housing.md', 'utf8').split('id="hotels"')[1];
const expected = [...housing.matchAll(/^#### (.+)$/gm)].map(match => match[1]);
let placements = 0,
  routes = 0;
const origin = 'https://guide.invalid';
const sitemap = readFileSync('dist/sitemap-0.xml', 'utf8');
const descriptions = new Set();
const preview = !!process.env.CF_PAGES_BRANCH && process.env.CF_PAGES_BRANCH !== 'main';
for (const file of readdirSync('dist', { recursive: true })) {
  if (!file.endsWith('index.html')) continue;
  const path = '/' + file.replaceAll('\\', '/').slice(0, -10);
  const ids = new Set();
  pages.set(path, ids);
  const html = readFileSync('dist/' + file, 'utf8');
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  assert(canonical && new URL(canonical).pathname === path, 'Canonical URL: ' + path);
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert(description && !descriptions.has(description), 'Missing or duplicate description: ' + path);
  descriptions.add(description);
  assert(html.includes(`property="og:description" content="${description}"`), path);
  assert(html.includes(`property="og:url" content="${canonical}"`), path);
  assert(html.includes(`property="og:image" content="${new URL('/vanadzor.jpg', canonical)}"`), path);
  const schema = JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)?.[1] ?? 'null');
  assert.equal(schema?.['@type'], path === '/' ? 'WebSite' : 'BreadcrumbList', path);
  assert.equal(sitemap.includes(`<loc>${canonical}</loc>`), path !== '/adterms/', path);
  assert.equal(html.includes('name="robots" content="noindex"'), preview || path === '/adterms/', path);
  assert(
    !/Bridge_Key|\(beta\)|Sync Documentation|3e42f9074e57807ab48bfb1d24203e3f|3b22f9074e5780eaa66ce180e9fe17e1|Untitled%20/i.test(
      html,
    ),
    path,
  );
  function visit(node) {
    const attrs = Object.fromEntries(
      (node.attrs ?? []).map((a) => [a.name, a.value]),
    );
    if (path === '/housing/' && ids.has('hotels') && node.tagName === 'h4') {
      assert(attrs.id && !ids.has(attrs.id), 'Missing or duplicate accommodation anchor');
      accommodations.push(node.childNodes[0].value);
      placements++;
    }
    if (path === '/leisure/tourism/' && node.tagName === 'li' &&
        node.parentNode.parentNode?.tagName !== 'li' &&
        node.childNodes.some(child => child.tagName === 'a' &&
          child.attrs.some(attr => attr.name === 'href' && attr.value.startsWith('https://yandex.com/maps/')))) {
      listingCounts.set(path, listingCounts.get(path) + 1);
      placements++;
    } else if (listingCounts.has(path) && node.tagName === 'h4') {
      assert(attrs.id && !ids.has(attrs.id), path + ' missing or duplicate listing anchor');
      listingCounts.set(path, listingCounts.get(path) + 1);
      placements++;
    }
    if (attrs.id) {
      if (path === '/carriers/' && node.tagName === 'h3') {
        assert(!ids.has(attrs.id), attrs.id);
        services.add(attrs.id);
      }
      assert(!/^contact-\d+(-\d+)?$/.test(attrs.id), path + ' obsolete contact anchor');
      ids.add(attrs.id);
    }
    if (node.tagName === 'html') assert.equal(attrs.lang, 'ru');
    if (node.tagName === 'a' && attrs.href) {
      const url = new URL(attrs.href, origin + path);
      if (path === '/transport/') transportLinks.add(url.href);
      if (url.origin === origin) links.push({ path, url });
      else if (/notion\.(site|so|com)$/.test(url.hostname)) external.add(path);
    }
    if (node.tagName === 'img') images.push(attrs.src);
    // Count scheduled departures, including the unnumbered route to Tbilisi.
    if (path === '/transport/' && node.tagName === 'strong' &&
        node.childNodes[0]?.value?.startsWith('Выезд')) routes++;
    for (const child of node.childNodes ?? []) visit(child);
  }
  visit(parse(html));
}
for (const { path, url } of links) {
  const ids = pages.get(url.pathname);
  assert(
    ids && (!url.hash || ids.has(decodeURIComponent(url.hash.slice(1)))),
    path + ' → ' + url.pathname + url.hash,
  );
}
for (const src of images)
  assert(src.startsWith('/') && existsSync('dist' + src), src);
const index = JSON.parse(
  readFileSync('dist/pagefind/pagefind-entry.json', 'utf8'),
);
assert.equal(index.languages.ru.page_count, pages.size);
assert.deepEqual(accommodations, expected);
assert(transportLinks.has('https://play.google.com/store/apps/details?id=com.poputi.share4car'));
assert(transportLinks.has('https://apps.apple.com/am/app/poputi-ridesharing-app/id6478853444'));
assert(transportLinks.has('https://poputi.am/'), 'Missing Poputi homepage');
for (const [path, count] of listingCounts) {
  const source = readFileSync('src/content/docs' + path.slice(0, -1) + '.md', 'utf8');
  const pattern = path === '/leisure/tourism/' ? /^- /gm : /^#### /gm;
  assert(count > 0 && count === source.match(pattern)?.length, path + ' missing listings');
}
assert(
  accommodations.length > 0 &&
    pages.get('/pets/').has('zoo-market') &&
    pages.get('/children/').has('mamurr-pottery--гончарная-студия') &&
    pages.get('/health/').has('медцентр-вардананц') &&
    pages.get('/utilities/').has('notaries') &&
    pages.has('/leaves/') &&
    pages.get('/auto/').has('автошколы') &&
    services.size > 0 && services.size === directoryEntries &&
    pages.get('/directory/rentals/').has('boo-mountain-bike-park') &&
    pages.get('/shopping/').has('сдэк') &&
    pages.get('/shopping/').has('амтранс') &&
    pages.get('/transport/').has('arpi-taxi') &&
    routes >= 21 &&
    images.length >= 2,
  'Missing directory records, schedule rows or images',
);
console.log({
  pages: pages.size,
  localLinks: links.length,
  placements,
  accommodations: accommodations.length,
  listings: Object.fromEntries(listingCounts),
  services: services.size,
  routes,
  images: images.length,
});
if (external.size) console.warn('External Notion references:', [...external]);

// Opt in after credential rotation. Regular guide builds run offline.
if (process.env.CF_PAGES_BRANCH === 'staging' && process.env.CHECK_FEEDBACK_APP === 'true') {
  const { checkInstallation } = await import('../src/feedbackGithub.js');
  try {
    if (!process.env.GITHUB_APP_PRIVATE_KEY) throw new Error('Missing secret');
    await checkInstallation(process.env);
    console.log('Feedback installation verified: scoped Issues access and repository metadata.');
  } catch (error) {
    const reason = /^(Missing secret|Missing App IDs|GitHub HTTP \d+|Unexpected installation access|Issues unavailable)$/.test(error.message)
      ? error.message : 'Authentication or network failure';
    console.error('Feedback check:', reason);
    process.exitCode = 1;
  }
}
