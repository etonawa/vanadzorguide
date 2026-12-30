import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { onRequestPost } from '../functions/api/feedback.js';
import { checkInstallation } from '../src/feedbackGithub.js';

const origin = 'https://staging.vanadzorguide.pages.dev';
const repo = 'etonawa/vanadzorguide';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const saved = new Map();
const env = {
  WEATHER_CACHE: {
    async get(key) { return saved.get(key); },
    async put(key, value, options) {
      assert.match(key, /^feedback:/);
      assert.equal(options.expirationTtl, value === '1' ? 60 : 3600);
      saved.set(key, value);
    },
  },
  FEEDBACK_ENABLED: 'true', TURNSTILE_SECRET_KEY: 'fixture',
  GITHUB_APP_ID: '12', GITHUB_APP_INSTALLATION_ID: '34',
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }),
  ASSETS: { fetch: async url => new Response('<link rel="canonical" href="' + url + '">', {
    headers: { 'Content-Type': 'text/html' },
  }) },
};
const input = { path: '/health/', anchor: 'clinic', turnstile: 'test', message: 'Проверить адрес' };
function post(data = input, settings = env, target = origin) {
  const body = JSON.stringify(data);
  const request = new Request(target + '/api/feedback', {
    method: 'POST', body, headers: { Origin: target, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1',
      'Content-Length': String(Buffer.byteLength(body)) },
  });
  return onRequestPost({ request, env: settings });
}

test('disabled, malformed and unverified requests never contact GitHub', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ success: false }));
  assert.equal((await post(input, { ...env, FEEDBACK_ENABLED: undefined })).status, 503);
  assert.equal((await post(input, { ...env, TURNSTILE_SECRET_KEY: undefined })).status, 503);
  for (const change of [{ path: '//example.org/' }, { message: ' ' }, { selection: 42 }]) {
    assert.equal((await post({ ...input, ...change })).status, 400);
  }
  assert.equal(mock.mock.callCount(), 0);
  assert.equal((await post()).status, 403);
  assert.equal(mock.mock.callCount(), 1);
  assert.match(mock.mock.calls[0].arguments[0], /^https:\/\/challenges.cloudflare.com\//);
});

test('check reads repository metadata only, submissions create scoped Issues without labels', async t => {
  let writes = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/siteverify')) {
      return Response.json({ success: true, hostname: new URL(origin).hostname, action: 'feedback' });
    }
    const auth = options.headers.Authorization;
    if (url === 'https://api.github.com/app/installations/34/access_tokens') {
      const [header, payload, signature] = auth.slice(7).split('.');
      assert(verify('RSA-SHA256', Buffer.from(header + '.' + payload), publicKey, Buffer.from(signature, 'base64url')));
      assert.deepEqual(JSON.parse(options.body), { repositories: ['vanadzorguide'], permissions: { issues: 'write' } });
      return Response.json({ token: 'mock', repositories: [{ full_name: repo }], permissions: { issues: 'write' } });
    }
    assert.equal(auth, 'Bearer mock');
    if (url === 'https://api.github.com/repos/' + repo) {
      assert.equal(options.method, 'GET');
      return Response.json({ full_name: repo, has_issues: true });
    }
    assert.equal(url, 'https://api.github.com/repos/' + repo + '/issues');
    assert.equal(options.method, 'POST');
    const issue = JSON.parse(options.body);
    assert.deepEqual(Object.keys(issue), ['title', 'body']);
    assert.match(issue.body, /health\/#clinic/);
    assert.doesNotMatch(issue.body, /@someone|<script>/);
    writes++;
    return Response.json({ number: 42 });
  });
  await checkInstallation(env);
  await checkInstallation({ ...env, GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  assert.equal(writes, 0);
  const response = await post({ ...input, selection: '@someone <script>' });
  assert.deepEqual(await response.json(), { url: 'https://github.com/' + repo + '/issues/42' });
  const duplicate = await post({ ...input, selection: '@someone <script>', turnstile: 'fresh' });
  assert.equal((await duplicate.json()).duplicate, true);
  assert.equal((await post({ ...input, message: 'Другое предложение' })).status, 429);
  assert.equal(writes, 1);
});

test('rejects replay, mismatched host, action and inactive deployments', async t => {
  const verdict = { success: true, hostname: new URL(origin).hostname, action: 'feedback' };
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(verdict));
  for (const change of [{ action: 'other' }, { hostname: 'localhost', action: 'feedback' },
    { hostname: new URL(origin).hostname, success: false, 'error-codes': ['timeout-or-duplicate'] }]) {
    Object.assign(verdict, change);
    assert.equal((await post()).status, 403);
  }
  for (const hostname of ['localhost', 'preview.vanadzorguide.pages.dev']) {
    const request = new Request('https://' + hostname + '/api/feedback', { method: 'POST' });
    assert.equal((await onRequestPost({ request, env })).status, 503);
  }
  assert.equal(mock.mock.callCount(), 3);
});

test('production requires explicit activation and its own Turnstile hostname', async t => {
  const production = 'https://vanadzorguide.pages.dev';
  const verify = t.mock.method(globalThis, 'fetch', async () => Response.json({
    success: true, hostname: new URL(origin).hostname, action: 'feedback',
  }));
  assert.equal((await post(input, { ...env, FEEDBACK_ENABLED: undefined }, production)).status, 503);
  assert.equal((await post(input, env, production)).status, 403);
  assert.equal(verify.mock.callCount(), 1);
});
