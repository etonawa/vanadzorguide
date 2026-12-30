import githubAppJwt from 'universal-github-app-jwt';

const repository = 'etonawa/vanadzorguide';

// GitHub downloads RSA keys as PKCS#1. WebCrypto expects the same key
// in a PKCS#8 envelope. Only the server-side secret passes through here.
function webCryptoPem(raw) {
  const pem = raw.trim().replaceAll('\\n', '\n');
  if (pem.startsWith('-----BEGIN PRIVATE KEY-----')) return pem;
  const match = /^-----BEGIN RSA PRIVATE KEY-----([\s\S]+)-----END RSA PRIVATE KEY-----$/.exec(pem);
  if (!match) throw new Error('Unexpected key format');
  const key = atob(match[1].replace(/\s/g, ''));
  if (key.length < 256 || key.length > 16384) throw new Error('Unexpected key size');
  const length = n => String.fromCharCode(0x82, n >> 8, n & 255);
  const rsa = atob('AgEAMA0GCSqGSIb3DQEBAQUA');
  const info = rsa + '\x04' + length(key.length) + key;
  return '-----BEGIN PRIVATE KEY-----\n' + btoa('\x30' + length(info.length) + info) + '\n-----END PRIVATE KEY-----';
}

async function github(path, token, body) {
  const response = await fetch('https://api.github.com' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'User-Agent': 'vanadzorguide-feedback',
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('GitHub HTTP ' + response.status);
  return response.json();
}

async function installationToken(env) {
  const { GITHUB_APP_ID: id, GITHUB_APP_INSTALLATION_ID: installation } = env;
  if (![id, installation].every(n => /^[1-9]\d*$/.test(n))) throw new Error('Missing App IDs');
  const jwt = await githubAppJwt({ id, privateKey: webCryptoPem(env.GITHUB_APP_PRIVATE_KEY) });
  const grant = await github('/app/installations/' + installation + '/access_tokens', jwt.token, {
    repositories: ['vanadzorguide'],
    permissions: { issues: 'write' },
  });
  if (!grant.token || grant.permissions?.issues !== 'write' ||
      grant.repositories?.length !== 1 || grant.repositories[0].full_name !== repository) {
    throw new Error('Unexpected installation access');
  }
  return grant.token;
}

// Validate the scoped grant without creating a test Issue.
export async function checkInstallation(env) {
  const token = await installationToken(env);
  const repo = await github('/repos/' + repository, token);
  if (repo.full_name !== repository || !repo.has_issues) throw new Error('Issues unavailable');
}

export async function createFeedbackIssue(env, { title, body }) {
  const token = await installationToken(env);
  const issue = await github('/repos/' + repository + '/issues', token, { title, body });
  if (!Number.isSafeInteger(issue.number)) throw new Error('Unexpected Issue response');
  return 'https://github.com/' + repository + '/issues/' + issue.number;
}
