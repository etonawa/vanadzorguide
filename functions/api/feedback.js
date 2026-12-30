import { createFeedbackIssue } from '../../src/feedbackGithub.js';

const reply = (status, data) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store' },
});

function valid(data) {
  const text = (value, limit) => typeof value === 'string' && value.length <= limit;
  return data && text(data.path, 160) && /^\/(?:[a-z0-9]+\/)*$/.test(data.path) &&
    text(data.message, 4000) && data.message.trim() &&
    text(data.selection ?? '', 2000) && text(data.section ?? '', 200) &&
    text(data.anchor ?? '', 250) && /^[\p{L}\p{N}_-]*$/u.test(data.anchor ?? '') &&
    text(data.turnstile, 2048) && data.turnstile;
}

// Treat visitor input as literal text, including links, mentions and Markdown.
function literal(text) {
  return '<pre>' + text.trim().replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('@', '&#64;') + '</pre>';
}

async function buildIssue(env, origin, data) {
  const page = await env.ASSETS.fetch(new URL(data.path, origin).href, { redirect: 'manual' });
  if (page.status !== 200 || !page.headers.get('content-type')?.includes('text/html')) return;
  const canonical = (await page.text()).match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  if (!canonical || new URL(canonical).pathname !== data.path) return;
  const url = new URL(data.path, 'https://vanadzorguide.pages.dev');
  if (data.anchor) url.hash = data.anchor;
  return {
    title: 'Предложение читателя · ' + data.path,
    body: [
      '[Страница гида](' + url.href + ')',
      data.section?.trim() && '**Раздел**\n\n' + literal(data.section),
      data.selection?.trim() && '**Выделенный текст**\n\n' + literal(data.selection),
      '**Предложение**\n\n' + literal(data.message),
    ].filter(Boolean).join('\n\n'),
  };
}

// Short-lived, keyed fingerprints keep addresses and reader text out of KV.
async function fingerprint(secret, parts) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', bytes.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, bytes.encode(JSON.stringify(parts)));
  return 'feedback:' + btoa(String.fromCharCode(...new Uint8Array(digest)));
}

export async function onRequestPost({ request, env }) {
  const { origin, hostname } = new URL(request.url);
  const cache = env.WEATHER_CACHE;
  if (!['vanadzorguide.pages.dev', 'staging.vanadzorguide.pages.dev'].includes(hostname) ||
      env.FEEDBACK_ENABLED !== 'true' ||
      !env.TURNSTILE_SECRET_KEY || !cache) {
    return reply(503, { error: 'disabled' });
  }
  if (request.headers.get('Origin') !== origin) return reply(403, { error: 'origin' });
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
    return reply(415, { error: 'content_type' });
  }
  const size = Number(request.headers.get('Content-Length'));
  if (!size || size > 32768) return reply(413, { error: 'size' });
  const data = await request.json().catch(() => null);
  if (!valid(data)) return reply(400, { error: 'invalid' });
  try {
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip) return reply(403, { error: 'client' });
    const result = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: data.turnstile }),
      signal: AbortSignal.timeout(8000),
    });
    const verdict = await result.json();
    if (!result.ok || verdict.success !== true || verdict.hostname !== hostname || verdict.action !== 'feedback') {
      return reply(403, { error: 'verification' });
    }
    const issue = await buildIssue(env, origin, data);
    if (!issue) return reply(400, { error: 'page' });
    // KV is eventually consistent. These checks reduce repeats, not a transactional lock.
    const limit = await fingerprint(env.TURNSTILE_SECRET_KEY, [hostname, 'limit', ip]);
    const duplicate = await fingerprint(env.TURNSTILE_SECRET_KEY, [hostname, 'issue', issue.body]);
    const [last, previous] = await Promise.all([cache.get(limit), cache.get(duplicate)]);
    if (previous) return reply(200, { url: previous, duplicate: true });
    if (last) return reply(429, { error: 'rate' });
    await cache.put(limit, '1', { expirationTtl: 60 });
    const url = await createFeedbackIssue(env, issue);
    // A successful publication must not turn into a retry if storage is unavailable.
    await cache.put(duplicate, url, { expirationTtl: 3600 }).catch(() => {});
    return reply(201, { url });
  } catch {
    return reply(502, { error: 'unavailable' });
  }
}
