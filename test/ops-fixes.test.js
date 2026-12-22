// Alerts, notifications, tokens and settings: cases that went wrong before.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Alerts } from '../src/ops/alerts.js';
import { expiryView } from '../src/ops/token-expiry.js';
import { GitHub } from '../src/github.js';
import { startApp } from './helpers.js';

const HEADERS = { 'content-type': 'application/json', 'x-requested-with': 'integration-studio' };
const DEVICE = (userId) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${userId}`, userId, keys: {} });

test('tokens: « tomorrow morning » is one day away, even in less than 24 hours', () => {
  const evening = new Date(2026, 11, 5, 20).getTime();
  assert.equal(expiryView(new Date(2026, 11, 6, 9).getTime(), evening).days, 1);
  assert.equal(expiryView(new Date(2026, 11, 5, 23).getTime(), evening).days, 0);
  assert.equal(expiryView(new Date(2026, 11, 5, 19).getTime(), evening).days, -1, 'over, even today');
});

test('alerts: an address that was down gets the alert later, the devices only once', async () => {
  const db = { state: {}, async update(fn) { fn(this.state); } };
  let devices = 0;
  const push = { has: () => true, send: async () => { devices += 1; return 1; } };
  const alerts = new Alerts({ db, target: () => ({ url: 'http://hook.invalid', format: 'json', token: '' }), push });
  let up = false;
  let hooks = 0;
  alerts.send = async () => { if (!up) throw new Error('503'); hooks += 1; };
  const alert = { title: 'T', message: 'M' };
  assert.equal(await alerts.notify('k', alert), true);
  assert.equal(await alerts.notify('k', alert), false, 'still down');
  up = true;
  assert.equal(await alerts.notify('k', alert), true);
  assert.equal(await alerts.notify('k', alert), false, 'said everywhere: once a day');
  assert.deepEqual([devices, hooks], [1, 1]);
});

test('notifications: a disabled or deleted account gets none, and its devices leave with it', async () => {
  const app = await startApp({ NO_PASSWORD: 'false', APP_USER: 'boss', APP_PASSWORD: 'correct horse battery' });
  try {
    const bob = await app.auth.createUser({ username: 'bob', password: 'another long passphrase', role: 'member' });
    const boss = app.auth.findByName('boss');
    await app.db.update((s) => {
      s.push = { publicKey: 'x', subscriptions: [DEVICE(bob.id)] };
      s.hiddenIdeas = { [bob.id]: ['idea'] };
    });
    const told = [];
    app.push.has = (ids) => { told.push([...ids]); return false; };
    const integ = { id: 'i1', displayName: 'X', owner: 'a', repoName: 'gladys-x', launchedBy: { id: bob.id } };
    await app.autopilot.onOutcome(integ, 'claude-stopped');
    await app.auth.updateRoleOrStatus(bob.id, { disabled: true }, boss, { ip: '10.0.0.9' });
    await app.autopilot.onOutcome(integ, 'claude-stopped');
    assert.deepEqual(told, [[bob.id, boss.id], [boss.id]]);
    await app.auth.deleteUser(bob.id, boss, { ip: '10.0.0.9' });
    await app.db.flush();
    assert.deepEqual(app.db.state.push.subscriptions, []);
    assert.deepEqual(app.db.state.hiddenIdeas, {});
    assert.deepEqual(app.db.state.audit.slice(0, 2).map((e) => e.ip), ['10.0.0.9', '10.0.0.9'], 'the address is in the journal');
  } finally {
    await app.close();
  }
});

test('login: an address already blocked, or asking many times at once, does not hold up the others', async () => {
  const app = await startApp({ NO_PASSWORD: 'false', APP_USER: 'boss', APP_PASSWORD: 'correct horse battery' });
  try {
    for (let i = 0; i < 100; i += 1) app.auth.limiter.fail(`ip:10.1.${i}.1`);
    for (let i = 0; i < 10; i += 1) app.auth.limiter.fail('ip:6.6.6.6');
    const flood = (ip) => Array.from({ length: 15 }, () => app.auth.passwordLogin({ username: 'boss', password: 'wrong' }, { ip }).then(() => 200, (e) => e.status));
    const blocked = await Promise.all(flood('6.6.6.6'));
    assert.ok(blocked.every((s) => s === 429));
    const many = flood('7.7.7.7');
    const start = Date.now();
    const { user } = await app.auth.passwordLogin({ username: 'boss', password: 'correct horse battery' }, { ip: '8.8.8.8' });
    assert.equal(user.username, 'boss');
    assert.ok(Date.now() - start < 8000, 'after 3 places of the other address, not 15');
    assert.equal((await Promise.all(many)).filter((s) => s === 401).length, 3);
    assert.equal(app.auth.busyWaiting.size, 0);
  } finally {
    await app.close();
  }
});

test('settings: an empty account is « none », not « null »; the remembered GitHub answers survive a save', async () => {
  const app = await startApp({}, { githubToken: 'ghp_first0123456789abcdefghij' });
  const put = (body) => fetch(`${app.base}/api/settings`, { method: 'PUT', headers: HEADERS, body: JSON.stringify(body) });
  try {
    app.github.etags.set('https://api.github.com/x', '"1"', '{}');
    assert.equal((await put({ owner: null, claudeEffort: 'high' })).status, 200);
    assert.equal(app.db.state.settings.owner, '');
    assert.equal(app.github.etags.size, 1, 'no token changed');
    assert.equal((await put({ githubToken: 'ghp_second0123456789abcdefghi' })).status, 200);
    assert.equal(app.github.etags.size, 0, 'another token: read again');
  } finally {
    await app.close();
  }
});

test('GitHub guard: a path that climbs to another repository is refused', async () => {
  const gh = new GitHub({ apiUrl: 'http://127.0.0.1:9', token: 't', onlyGladys: true });
  for (const path of ['/repos/a/gladys-x/git/refs/heads/../../../../private', '/repos/a/gladys-x/%2e%2e/private', '/repos/a/gladys-x\\..\\private', '/repos/a/gladys-x/.\n./private']) {
    assert.throws(() => gh.guard('DELETE', path), /adresse GitHub invalide/, path);
  }
  gh.guard('GET', '/repos/a/gladys-x/contents/.github/workflows/ci.yml?ref=a..b');
});
