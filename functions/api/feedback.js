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

export async function onRequestPost({ request, env }) {
  // Explicit opt-in only after the public form and abuse controls are ready.
  if (env.FEEDBACK_ENABLED !== 'true' || !env.TURNSTILE_SECRET_KEY) {
    return reply(503, { error: 'disabled' });
  }
  const { origin, hostname } = new URL(request.url);
  if (request.headers.get('Origin') !== origin) return reply(403, { error: 'origin' });
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
    return reply(415, { error: 'content_type' });
  }
  const size = Number(request.headers.get('Content-Length'));
  if (!size || size > 32768) return reply(413, { error: 'size' });
  const data = await request.json().catch(() => null);
  if (!valid(data)) return reply(400, { error: 'invalid' });
  try {
    const result = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: data.turnstile }),
      signal: AbortSignal.timeout(8000),
    });
    const verdict = await result.json();
    if (!result.ok || !verdict.success || verdict.hostname !== hostname || verdict.action !== 'feedback') {
      return reply(403, { error: 'verification' });
    }
    const issue = await buildIssue(env, origin, data);
    if (!issue) return reply(400, { error: 'page' });
    return reply(201, { url: await createFeedbackIssue(env, issue) });
  } catch {
    return reply(502, { error: 'unavailable' });
  }
}
