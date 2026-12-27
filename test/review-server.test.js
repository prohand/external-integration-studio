// Regressions found while reviewing the GitHub client, the settings and the accounts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitHub } from '../src/github.js';
import { GithubCache } from '../src/github-cache.js';
import { startApp } from './helpers.js';
import { HEADERS } from './world.js';

const A = `github_pat_${'A'.repeat(30)}`;
const B = `github_pat_${'B'.repeat(30)}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs `fn(url)` with a small HTTP server answering with `handler`. */
async function withServer(handler, fn) {
  const server = createServer(async (req, res) => {
    req.resume();
    await handler(req, res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

const caller = (app) => async (method, path, body) => {
  const res = await fetch(`${app.base}/api/${path}`, { method, headers: HEADERS, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

test('a GET sent before a write is not shared with who reads after it', () => {
  let state = 'open';
  return withServer(async (req, res) => {
    if (req.method === 'PATCH') {
      state = 'closed';
      return res.end('{}');
    }
    const seen = state;
    await wait(150);
    return res.end(JSON.stringify({ state: seen }));
  }, async (url) => {
    const gh = new GitHub({ apiUrl: url, token: 't' });
    const early = gh.get('/repos/o/gladys-x/pulls/1');
    await wait(50);
    await gh.patch('/repos/o/gladys-x/pulls/1', { state: 'closed' });
    assert.equal((await gh.get('/repos/o/gladys-x/pulls/1')).state, 'closed');
    await early;
  });
});

test('a 404 read during the write that creates the file is not remembered', () => {
  let exists = false;
  return withServer(async (req, res) => {
    if (req.method === 'PUT') {
      await wait(120);
      exists = true;
      return res.end('{}');
    }
    res.writeHead(exists ? 200 : 404);
    return res.end('{}');
  }, async (url) => {
    const gh = new GitHub({ apiUrl: url, token: 't' });
    const options = { allow: [404], missFor: 600_000 };
    const writing = gh.put('/repos/o/gladys-x/contents/manifest', {});
    await wait(30);
    assert.equal((await gh.request('GET', '/repos/o/gladys-x/manifest', options)).status, 404);
    await writing;
    assert.equal((await gh.request('GET', '/repos/o/gladys-x/manifest', options)).status, 200);
  });
});

test('an answer cut in the middle is said as GitHub out of reach', () =>
  withServer((req, res) => {
    res.writeHead(200, { 'content-length': 100 });
    res.write('{"a"');
    setTimeout(() => res.socket.destroy(), 20);
  }, async (url) => {
    await assert.rejects(new GitHub({ apiUrl: url, token: 't' }).get('/user'), (err) => err.name === 'GitHubError' && !/terminated/.test(err.message));
  }));

test('the reset of a quota window stays the same when GitHub gives it a second apart', () => {
  let reset = Math.floor(Date.now() / 1000) + 3000;
  return withServer((req, res) => {
    res.writeHead(200, { 'x-ratelimit-resource': 'core', 'x-ratelimit-remaining': '400', 'x-ratelimit-limit': '5000', 'x-ratelimit-reset': String(reset) });
    res.end('{}');
  }, async (url) => {
    const gh = new GitHub({ apiUrl: url, token: 't' });
    const seen = new Set();
    for (const shift of [0, 1, -1, 0]) {
      reset += shift;
      await gh.get(`/x${shift}`);
      seen.add(gh.quota().resetAt);
    }
    assert.equal(seen.size, 1);
  });
});

test('answers kept on disk: those of a person not seen since a restart stay, until the account is deleted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghcache-'));
  const client = (token) => new GitHub({ apiUrl: 'http://127.0.0.1:9', token });
  const restart = (keep) => new GithubCache(dir, keep ? { keep } : {});
  try {
    let cache = restart();
    const [a, b] = [client('ta'), client('tb')];
    cache.attach('a', a);
    cache.attach('b', b);
    a.etags.set('u1', 'e', 'x');
    b.etags.set('u2', 'e', 'y');
    await cache.save();

    // Restart: only « a » comes back.
    const onlyA = async (keep, url) => {
      cache = restart(keep);
      const again = client('ta');
      cache.attach('a', again);
      again.etags.set(url, 'e', 'z');
      await cache.save();
    };
    const entriesOfB = () => {
      const again = client('tb');
      restart().attach('b', again);
      return again.etags.size;
    };
    await onlyA(null, 'u3');
    assert.equal(entriesOfB(), 1);
    await onlyA((key) => key !== 'b', 'u4');
    assert.equal(entriesOfB(), 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Réglages: a new token and a repository only it can read, saved together; the account shown is the one of the new token', () => {
  let slow = 0;
  return withServer(async (req, res) => {
    const old = req.headers.authorization === `Bearer ${A}`;
    if (req.url === '/user') {
      if (old) await wait(slow);
      return res.end(JSON.stringify({ login: old ? 'old-account' : 'new-account' }));
    }
    res.writeHead(old ? 401 : 200);
    return res.end('{}');
  }, async (url) => {
    const app = await startApp({ GITHUB_API_URL: url }, { githubToken: A });
    const call = caller(app);
    try {
      slow = 300;
      const late = call('GET', 'status');
      await wait(80);
      const saved = await call('PUT', 'settings', { githubToken: B, referenceRepo: 'me/gladys-ref' });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      await late;
      assert.equal((await call('GET', 'status')).body.owner, 'new-account');
    } finally {
      await app.close();
    }
  });
});

test('an administrator does not reset their own password: they would be locked out before reading the new one', async () => {
  const app = await startApp({ NO_PASSWORD: '', APP_PASSWORD: 'a-long-enough-pass' });
  try {
    await app.db.update((s) => { s.security = { requireMfa: false }; });
    const login = () => fetch(`${app.base}/api/auth/login`, { method: 'POST', headers: HEADERS, body: JSON.stringify({ username: 'admin', password: 'a-long-enough-pass' }) });
    const cookie = (await login()).headers.get('set-cookie').split(';')[0];
    const { id } = app.db.state.users[0];
    const res = await fetch(`${app.base}/api/users/${id}/password`, { method: 'POST', headers: { ...HEADERS, cookie }, body: '{}' });
    assert.equal(res.status, 409);
    assert.equal((await login()).status, 200, 'the password still works');
  } finally {
    await app.close();
  }
});
