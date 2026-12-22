// Restore of a backup, end of the tokens, notifications of the app (Web Push), planned
// batches, statistics, actions behind the reference, « Demander à Claude » on an issue.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, readdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { Backups, isState } from '../src/ops/backup.js';
import { Push, cleanSubscription, encryptPayload, isPushEndpoint, newVapidKeys, vapidHeader } from '../src/ops/push.js';
import { claudeTokenEnd, expiryText, expiryView } from '../src/ops/token-expiry.js';
import { parseTokenExpiration } from '../src/github.js';
import { actionsBehind, isNewer, usedActions, wantedVersions, withWantedVersions } from '../src/live/actions.js';
import { computeStats } from '../src/stats.js';
import { startApp } from './helpers.js';
import { FORM, HEADERS, startWorld } from './world.js';

const DAY = 24 * 3600_000;
const call = (app) => async (method, path, body) => {
  const res = await fetch(`${app.base}/api/${path}`, { method, headers: method === 'GET' ? {} : HEADERS, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

// --- backups: restore -----------------------------------------------------------------

test('backup: a backup is read back, anything else is refused, the state before a restoration is kept', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ic-restore-'));
  try {
    const day = new Date(2026, 10, 1, 12, 30, 5);
    const backups = new Backups({ dataDir: dir, keep: 3, now: () => day });
    const state = { version: 1, settings: { owner: 'alice' }, secrets: {}, integrations: [{ id: 'a' }] };
    await writeFile(join(dir, 'state.json'), JSON.stringify(state));
    await backups.run();
    assert.deepEqual(await backups.read('state-2026-11-01.json.gz'), state);
    await assert.rejects(backups.read('../state.json'), /inconnu/);
    await assert.rejects(backups.read('state-2026-01-01.json.gz'), /introuvable/);
    await writeFile(join(dir, 'backups', 'state-2026-10-30.json.gz'), gzipSync('{"hello":1}'));
    await assert.rejects(backups.read('state-2026-10-30.json.gz'), /pas un état/);
    await writeFile(join(dir, 'backups', 'state-2026-10-29.json.gz'), 'not gzip');
    await assert.rejects(backups.read('state-2026-10-29.json.gz'), /illisible/);
    assert.equal(isState({ integrations: [], settings: {}, secrets: {} }), true);
    assert.equal(isState([]), false);

    assert.equal(await backups.safetyCopy(), 'avant-restauration-2026-11-01-123005.json.gz');
    const list = await backups.details();
    assert.deepEqual(list.map((b) => b.kind).sort(), ['daily', 'daily', 'daily', 'safety']);
    // The daily rotation never counts (or removes) the copies made before a restoration.
    assert.deepEqual(await backups.list(), ['state-2026-10-29.json.gz', 'state-2026-10-30.json.gz', 'state-2026-11-01.json.gz']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('« Restaurer »: state.json goes back to the backup, the state of before is copied first', async () => {
  const app = await startApp();
  const api = call(app);
  try {
    await app.db.update((s) => {
      s.settings.owner = 'before';
      s.integrations.push({ id: 'old', displayName: 'Old', simulate: true, steps: {} });
    });
    await app.runBackup();
    const { body: list } = await api('GET', 'backups');
    assert.equal(list.items.length, 1);
    assert.equal(list.items[0].kind, 'daily');

    await app.db.update((s) => {
      s.settings.owner = 'after';
      s.integrations = [];
    });
    const refused = await api('POST', 'backups/restore', { name: 'state-1999-01-01.json.gz' });
    assert.equal(refused.status, 400);
    assert.equal(app.db.state.settings.owner, 'after', 'nothing changed');

    const { status, body } = await api('POST', 'backups/restore', { name: list.items[0].name });
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.integrations, 1);
    assert.match(body.safety, /^avant-restauration-/);
    assert.equal(app.db.state.settings.owner, 'before');
    assert.equal(JSON.parse(await readFile(join(app.config.dataDir, 'state.json'), 'utf8')).settings.owner, 'before', 'written on disk');
    // The way back: the state of just before is in the list too.
    const after = (await api('GET', 'backups')).body.items;
    assert.deepEqual(after.map((b) => b.kind).sort(), ['daily', 'safety']);
    assert.equal((await app.backups.read(body.safety)).settings.owner, 'after');
    assert.deepEqual((await readdir(join(app.config.dataDir, 'backups'))).length, 2);
  } finally {
    await app.close();
  }
});

// --- end of the tokens ----------------------------------------------------------------

test('tokens: end dates read and said in days', () => {
  assert.equal(parseTokenExpiration('2026-12-31 23:59:59 UTC'), Date.UTC(2026, 11, 31, 23, 59, 59));
  assert.equal(parseTokenExpiration('2026-12-31 23:59:59 +0100'), Date.UTC(2026, 11, 31, 22, 59, 59));
  assert.equal(parseTokenExpiration(null), null);
  assert.equal(parseTokenExpiration('never'), null);
  const now = Date.UTC(2026, 10, 30, 12);
  assert.deepEqual(expiryView(now + 3 * DAY + 1000, now), { expiresAt: new Date(now + 3 * DAY + 1000).toISOString(), days: 3, soon: true });
  assert.equal(expiryView(now + 30 * DAY, now).soon, false);
  assert.equal(expiryView(now - DAY, now).days, -1);
  assert.equal(expiryView(null), null);
  assert.equal(claudeTokenEnd('2026-01-01T00:00:00Z'), Date.UTC(2027, 0, 1));
  assert.equal(claudeTokenEnd(undefined), null);
  assert.match(expiryText(expiryView(Date.now() + 3 * DAY + 60_000)), /^expire dans 3 jours \(le /);
  assert.match(expiryText(expiryView(Date.now() - DAY)), /^a expiré le /);
});

test('tokens: an alert in the last 7 days of a GitHub or Claude token, once a day; none before', async () => {
  const received = [];
  const sink = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    received.push(JSON.parse(text));
    res.end();
  });
  await new Promise((r) => sink.listen(0, '127.0.0.1', r));
  const app = await startApp({}, { githubToken: 'ghp_tokenExpiryTest0123456789abcd' });
  const api = call(app);
  try {
    await api('PUT', 'settings', { alertUrl: `http://127.0.0.1:${sink.address().port}/hook`, alertFormat: 'json', claudeToken: 'sk-ant-oat01-real-secret-0123456789abcdefABCD' });
    // What GitHub says in each of its answers.
    const says = (ms) => app.github.noteQuota(new Headers({ 'github-authentication-token-expiration': new Date(ms).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC') }));
    says(Date.now() + 40 * DAY);
    await app.alertTokens();
    assert.equal(received.length, 0, 'far away: nothing said');
    assert.equal((await api('GET', 'status')).body.tokens.github.soon, false);
    assert.equal((await api('GET', 'status')).body.tokens.claude.days, 365);

    says(Date.now() + 3 * DAY + 60_000);
    await app.alertTokens();
    assert.equal(received.length, 1);
    assert.match(received[0].title, /^Jeton GitHub commun : expire dans 3 jours/);
    await app.alertTokens();
    assert.equal(received.length, 1, 'once a day');
    const status = (await api('GET', 'status')).body;
    assert.deepEqual([status.tokens.github.days, status.tokens.github.soon], [3, true]);

    // The Claude token saved 360 days ago: 5 days left.
    await app.db.update((s) => {
      s.settings.claudeTokenAt = new Date(Date.now() - 360 * DAY + 60_000).toISOString();
    });
    await app.alertTokens();
    assert.equal(received.length, 2);
    assert.match(received[1].title, /^Jeton Claude commun : expire dans 5 jours/);
    // A new token: nothing more to say, and the alert may be sent again next year.
    await api('PUT', 'settings', { claudeToken: 'sk-ant-oat01-other-secret-0123456789abcdefABCD' });
    await app.alertTokens();
    assert.equal(received.length, 2);
    assert.equal(Object.keys(app.db.state.alertsSent).some((k) => k.startsWith('token-claude')), false);
  } finally {
    await app.close();
    sink.close();
  }
});

// --- notifications of the app (Web Push) ---------------------------------------------

/** A browser: its keys, and how it opens a message (RFC 8291). */
function fakeBrowser(endpoint = 'https://fcm.googleapis.com/fcm/send/abc') {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = Buffer.from('0123456789abcdef');
  const subscription = { endpoint, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
  const open = (body) => {
    const salt = body.subarray(0, 16);
    assert.equal(body.readUInt32BE(16), 4096);
    const serverKey = body.subarray(21, 21 + body[20]);
    const data = body.subarray(21 + body[20]);
    const ikm = Buffer.from(hkdfSync('sha256', ecdh.computeSecret(serverKey), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), serverKey]), 32));
    const key = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const decipher = createDecipheriv('aes-128-gcm', key, nonce);
    decipher.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]);
    assert.equal(plain.at(-1), 2, 'last record');
    return plain.subarray(0, -1).toString('utf8');
  };
  return { subscription, open };
}

test('push: the message is encrypted for the browser, the server signs with its VAPID key', () => {
  const browser = fakeBrowser();
  const body = encryptPayload(browser.subscription, 'Bonjour, ça marche ✓');
  assert.equal(browser.open(body), 'Bonjour, ça marche ✓');
  assert.notDeepEqual(encryptPayload(browser.subscription, 'x'), encryptPayload(browser.subscription, 'x'), 'new salt and key each time');
  assert.throws(() => encryptPayload({ keys: { p256dh: 'AAAA', auth: 'AAAA' } }, 'x'), /invalide/);

  const keys = newVapidKeys();
  assert.equal(Buffer.from(keys.publicKey, 'base64url').length, 65);
  const header = vapidHeader('https://fcm.googleapis.com/fcm/send/abc', keys, 'https://example.org');
  const [, jwt, k] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(header);
  assert.equal(k, keys.publicKey);
  const [head, claims, signature] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(head, 'base64url')), { typ: 'JWT', alg: 'ES256' });
  const said = JSON.parse(Buffer.from(claims, 'base64url'));
  assert.equal(said.aud, 'https://fcm.googleapis.com');
  assert.ok(said.exp > Date.now() / 1000 && said.exp <= Date.now() / 1000 + 24 * 3600);
  const raw = Buffer.from(keys.publicKey, 'base64url');
  const publicKey = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
  assert.equal(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')), true);
});

test('push: only the push services of the browsers are ever called', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://db5p.notify.windows.com/w/?token=x']) {
    assert.equal(isPushEndpoint(ok), true, ok);
  }
  for (const bad of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.example/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.example/x', 'https://user:pw@fcm.googleapis.com/x', 'file:///etc/passwd', '']) {
    assert.equal(isPushEndpoint(bad), false, bad);
  }
  const { subscription } = fakeBrowser();
  assert.deepEqual(cleanSubscription({ ...subscription, extra: 1 }), subscription);
  assert.equal(cleanSubscription({ ...subscription, endpoint: 'https://internal.lan/x' }), null);
  assert.equal(cleanSubscription({ endpoint: subscription.endpoint, keys: { p256dh: 'short', auth: 'short' } }), null);
});

test('push: devices subscribe, get the alerts of their integrations, and leave when the push service says « gone »', async () => {
  const app = await startApp();
  const api = call(app);
  const sent = [];
  const answers = new Map(); // endpoint -> status
  app.push.fetch = async (url, init) => {
    sent.push({ url, init });
    return new Response(null, { status: answers.get(url) ?? 201 });
  };
  try {
    const phone = fakeBrowser('https://fcm.googleapis.com/fcm/send/phone');
    const laptop = fakeBrowser('https://updates.push.services.mozilla.com/wpush/v2/laptop');
    const { body: before } = await api('GET', 'push');
    assert.equal(Buffer.from(before.publicKey, 'base64url').length, 65);
    assert.deepEqual(before.devices, []);
    assert.equal((await api('POST', 'push/test')).status, 400, 'no device yet');
    assert.equal((await api('POST', 'push/subscribe', { endpoint: 'https://evil.example/x', keys: phone.subscription.keys })).status, 400);
    assert.equal((await api('POST', 'push/subscribe', phone.subscription)).status, 200);
    await api('POST', 'push/subscribe', phone.subscription); // again: refreshed, not doubled
    await api('POST', 'push/subscribe', laptop.subscription);
    assert.equal((await api('GET', 'push')).body.devices.length, 2);
    assert.equal((await api('GET', 'push')).body.publicKey, before.publicKey, 'the key pair is kept');

    const test = await api('POST', 'push/test');
    assert.deepEqual([test.status, test.body.delivered], [200, 2]);
    const first = sent.find((s) => s.url === phone.subscription.endpoint);
    assert.equal(first.init.headers['content-encoding'], 'aes128gcm');
    assert.match(first.init.headers.authorization, /^vapid t=.+, k=/);
    assert.match(JSON.parse(phone.open(first.init.body)).body, /Notification d’essai/);

    // An alert of the app (no alert address set): the devices get it, once a day.
    const integ = { id: 'i1', displayName: 'Zigbee', owner: 'alice', repoName: 'gladys-zigbee', launchedBy: { id: 'proxy' } };
    sent.length = 0;
    assert.equal(await app.alerts.notify('claude-stopped:i1', { title: 'Zigbee', message: 'Claude s’est arrêté.', page: '#/suivi/i1' }, { to: [integ.launchedBy.id] }), true);
    assert.equal(sent.length, 2);
    assert.deepEqual(JSON.parse(laptop.open(sent.find((s) => s.url === laptop.subscription.endpoint).init.body)), { title: 'Zigbee', body: 'Claude s’est arrêté.', url: '#/suivi/i1', tag: 'claude-stopped:i1' });
    assert.equal(await app.alerts.notify('claude-stopped:i1', { title: 'Zigbee', message: 'Encore.' }, { to: ['proxy'] }), false, 'once a day');
    assert.equal(await app.alerts.notify('other', { title: 'x', message: 'y' }, { to: ['someone-else'] }), false, 'nobody to tell');

    // The phone was reset: its subscription is over, it is removed.
    answers.set(phone.subscription.endpoint, 410);
    assert.equal((await api('POST', 'push/test')).body.delivered, 1);
    assert.deepEqual((await api('GET', 'push')).body.devices.map((d) => d.endpoint), [laptop.subscription.endpoint]);
    assert.equal((await api('POST', 'push/unsubscribe', { endpoint: laptop.subscription.endpoint })).body.ok, true);
    assert.deepEqual((await api('GET', 'push')).body.devices, []);
  } finally {
    await app.close();
  }
});

test('push: each device gets the notification in the language of its subscription (French by default)', async () => {
  const state = { push: {}, secrets: {} };
  const db = { state, update: async (fn) => fn(state) };
  const sent = [];
  const push = new Push({ db, subject: 'https://example.org', fetch: async (url, init) => (sent.push({ url, init }), new Response(null, { status: 201 })) });
  const fr = fakeBrowser('https://fcm.googleapis.com/fcm/send/fr');
  const en = fakeBrowser('https://fcm.googleapis.com/fcm/send/en');
  const old = fakeBrowser('https://fcm.googleapis.com/fcm/send/old');
  await push.subscribe('u1', fr.subscription, 'Phone');
  await push.subscribe('u1', en.subscription, 'Laptop', 'en');
  await push.subscribe('u1', old.subscription, 'Tablet');
  delete state.push.subscriptions.find((s) => s.endpoint === old.subscription.endpoint).lang; // made before the language was kept
  const title = 'Le forum refuse la clé (réponse 403).'; // a server text (msg()), of public/locales/en/server-core.js
  assert.equal(await push.notify(['u1'], { title, body: 'Texte sans traduction', url: '#/' }), 3);
  const got = (browser) => JSON.parse(browser.open(sent.find((s) => s.url === browser.subscription.endpoint).init.body));
  assert.deepEqual([got(fr).title, got(en).title, got(old).title], [title, 'The forum refuses the key (response 403).', title]);
  assert.equal(got(en).body, 'Texte sans traduction', 'an unknown text is sent as it is');
});

// --- planned batches ------------------------------------------------------------------

test('a planned batch: checked and saved now, launched at its time; « Lancer maintenant », « Annuler »', async () => {
  const world = await startWorld();
  const settled = async (id) => {
    const end = Date.now() + 15_000;
    for (;;) {
      const { body } = await world.call('GET', `batches/${id}`);
      if (body.status === 'done') return body;
      if (Date.now() > end) throw new Error(`batch not done: ${JSON.stringify(body)}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  try {
    assert.equal((await world.call('POST', 'batches', { ideaKeys: ['idea:28', 'idea:29'], startAt: 'demain' })).status, 400);
    assert.equal((await world.call('POST', 'batches', { ideaKeys: ['idea:28', 'idea:29'], startAt: new Date(Date.now() + 30 * DAY).toISOString() })).status, 400, '7 days at most');
    const startAt = new Date(Date.now() + 2 * 3600_000).toISOString();

    // Cancelled before its time: its launches are forgotten, nothing was created.
    const first = (await world.call('POST', 'batches', { ideaKeys: ['idea:28', 'idea:29'], simulate: false, claude: false, startAt })).body;
    assert.deepEqual([first.status, first.startAt], ['scheduled', startAt], JSON.stringify(first));
    assert.equal(world.app.db.state.integrations.length, 2);
    const cancelled = (await world.call('POST', `batches/${first.id}/cancel`)).body;
    assert.equal(cancelled.status, 'cancelled');
    assert.deepEqual(cancelled.launches.map((l) => l.status), ['gone', 'gone']);
    assert.equal(world.app.db.state.integrations.length, 0);
    assert.deepEqual(await world.app.startDueBatches(Date.now() + 3 * 3600_000), [], 'a cancelled batch never starts');
    assert.equal((await world.call('POST', `batches/${first.id}/start`)).status, 409);

    // « Lancer maintenant » (a simulation: nothing created).
    const second = (await world.call('POST', 'batches', { ideaKeys: ['idea:28', 'idea:N15'], simulate: true, startAt })).body;
    assert.equal(second.status, 'scheduled', JSON.stringify(second));
    assert.notEqual((await world.call('POST', `batches/${second.id}/start`)).body.status, 'scheduled');
    await settled(second.id);

    // Left alone: nothing before its time, then the launches one after the other.
    const { status, body } = await world.call('POST', 'batches', { ideaKeys: ['idea:28', 'idea:29'], simulate: false, claude: false, startAt });
    assert.equal(status, 200, JSON.stringify(body));
    assert.deepEqual(body.launches.map((l) => l.status), ['waiting', 'waiting']);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(world.github.repos.has('alice/gladys-oral-b'), false, 'nothing created before its time');
    // The same repository cannot be launched twice meanwhile.
    assert.equal((await world.call('POST', 'launches', { ...FORM, simulate: false })).status, 409);
    assert.deepEqual(await world.app.startDueBatches(Date.now() + 3600_000), [], 'one hour too early');
    assert.deepEqual(await world.app.startDueBatches(Date.now() + 3 * 3600_000), [body.id]);
    const done = await settled(body.id);
    assert.deepEqual(done.launches.map((l) => l.status), ['done', 'done'], JSON.stringify(done.launches));
    assert.ok(world.github.repos.has('alice/gladys-oral-b'));
    assert.equal((await world.call('POST', `batches/${body.id}/cancel`)).status, 409, 'too late');
  } finally {
    await world.close();
  }
});

// --- statistics -----------------------------------------------------------------------

test('statistics: publications by month, time to publish, CI green at the first try, restarts of Claude', () => {
  const now = new Date(2026, 10, 30, 12);
  const at = (month, day, hour = 12) => new Date(2026, month - 1, day, hour).toISOString();
  const stats = computeStats([
    { id: 'sim', simulate: true, repoCreated: true, createdAt: at(11, 1) },
    { id: 'none', createdAt: at(11, 1) }, // repository never created
    { id: 'a', repoCreated: true, createdAt: at(10, 1), publishedAt: at(10, 2), release: { version: '1.2.0', at: at(11, 20) }, autopilot: { fixAsks: 0, resumes: 2 }, launchedBy: { username: 'alice' } },
    { id: 'b', repoCreated: true, createdAt: at(11, 10), release: { version: '1.0.0', at: at(11, 10, 18) }, autopilot: { fixAsks: 2 }, launchedBy: { username: 'alice' } },
    { id: 'c', repoCreated: true, createdAt: at(11, 20), autopilot: { last: { outcome: 'claude-stopped' }, resumes: 3 }, launchedBy: { username: 'bob' } },
    { id: 'd', repoCreated: true, imported: true, createdAt: at(11, 21), release: { version: '2.0.0', at: at(9, 5) }, featuresRequest: { at: at(11, 22) } },
  ], now);
  assert.deepEqual(stats.totals, { integrations: 4, launched: 3, imported: 1, published: 3, developing: 1, stopped: 1, updates: 1 });
  assert.equal(stats.months.length, 12);
  assert.deepEqual(stats.months.slice(-3), [
    { month: '2026-09', launched: 0, published: 1 },
    { month: '2026-10', launched: 1, published: 1 },
    { month: '2026-11', launched: 2, published: 1 },
  ]);
  assert.deepEqual(stats.duration, { count: 2, medianHours: 15, meanHours: 15, fastestHours: 6, slowestHours: 24, approximate: 1 });
  assert.deepEqual(stats.ci, { count: 2, firstTry: 1, rate: 50, fixAsks: 2 });
  assert.deepEqual(stats.claude, { integrations: 3, resumes: 5, perIntegration: 1.7, resumed: 2 });
  assert.deepEqual(stats.people, [{ username: 'alice', launched: 2, published: 2 }, { username: 'bob', launched: 1, published: 0 }]);
  const empty = computeStats([], now);
  assert.deepEqual([empty.duration.medianHours, empty.ci.rate, empty.claude.perIntegration], [null, null, null]);
});

// --- actions behind the reference ------------------------------------------------------

test('actions: only version tags are compared, and only raised', () => {
  assert.equal(isNewer('v5', 'v4'), true);
  assert.equal(isNewer('v4', 'v4.1.0'), false, 'v4 covers every v4.x');
  assert.equal(isNewer('v4.2.0', 'v4.1.9'), true);
  assert.equal(isNewer('v4', 'v5'), false);
  assert.equal(isNewer('v5', '11bd71901bbe5b1630ceea73d27597364c9af683'), false, 'pinned by a commit: left alone');
  assert.equal(isNewer('v5', 'main'), false);
  const yaml = '    steps:\n      - uses: actions/checkout@v4\n      - name: Node\n        uses: "actions/setup-node@v4.0.1"\n      - uses: ./.github/actions/local\n      - uses: docker/build-push-action@abc1234\n';
  assert.deepEqual(usedActions(yaml), [{ action: 'actions/checkout', ref: 'v4' }, { action: 'actions/setup-node', ref: 'v4.0.1' }, { action: 'docker/build-push-action', ref: 'abc1234' }]);
  const wanted = wantedVersions(['uses: actions/checkout@v6\nuses: actions/checkout@v7\n', '  - uses: actions/setup-node@v6\n  - uses: docker/build-push-action@v7\n  - uses: other/thing@main\n']);
  assert.deepEqual([...wanted], [['actions/checkout', 'v7'], ['actions/setup-node', 'v6'], ['docker/build-push-action', 'v7']]);
  assert.deepEqual(actionsBehind({ 'ci.yml': yaml, 'release.yml': '  - uses: actions/checkout@v4\n', 'none.yml': null }, wanted), [
    { action: 'actions/checkout', from: 'v4', to: 'v7', files: ['ci.yml', 'release.yml'] },
    { action: 'actions/setup-node', from: 'v4.0.1', to: 'v6', files: ['ci.yml'] },
  ]);
  assert.equal(
    withWantedVersions(yaml, wanted),
    '    steps:\n      - uses: actions/checkout@v7\n      - name: Node\n        uses: "actions/setup-node@v6"\n      - uses: ./.github/actions/local\n      - uses: docker/build-push-action@abc1234\n',
  );
  assert.equal(withWantedVersions('uses: actions/checkout@v9\n', wanted), 'uses: actions/checkout@v9\n', 'never down');
});

async function publishedLaunch(world) {
  await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-real-secret-0123456789abcdefABCD' });
  const { body } = await world.call('POST', 'launches', { ...FORM, simulate: false });
  const done = await world.settle(body.id);
  assert.equal(done.status, 'done');
  await world.app.db.update((s) => {
    s.integrations.find((i) => i.id === body.id).release = { version: '1.0.0', at: new Date().toISOString() };
  });
  return body.id;
}

test('actions: a repository behind the template gets a pull request with the new versions only', async () => {
  const world = await startWorld();
  try {
    const id = await publishedLaunch(world);
    const none = (await world.call('GET', 'actions-drift')).body;
    assert.deepEqual([none.items, none.total, none.reference], [[], 1, 'GladysAssistant/integration-template-js'], JSON.stringify(none));

    // Dependabot raised the template since.
    const ci = world.github.fileAt('GladysAssistant/integration-template-js', '.github/workflows/ci.yml');
    world.github.commitTo('GladysAssistant/integration-template-js', 'main', { '.github/workflows/ci.yml': ci.replaceAll('actions/checkout@v7', 'actions/checkout@v8') });
    assert.deepEqual((await world.call('GET', 'actions-drift')).body.items, [], 'kept 30 minutes');
    const { body: drift } = await world.call('GET', 'actions-drift?refresh=1');
    assert.equal(drift.items.length, 1, JSON.stringify(drift));
    assert.deepEqual(drift.items[0].changes.map((c) => [c.action, c.from, c.to]), [['actions/checkout', 'v7', 'v8']]);
    assert.ok(drift.items[0].changes[0].files.includes('.github/workflows/ci.yml'));
    assert.ok(drift.items[0].changes[0].files.includes('.github/workflows/claude.yml'), 'the workflows written by the app too');
    assert.equal(drift.items[0].pr, null);

    const before = world.github.fileAt('alice/gladys-oral-b', '.github/workflows/ci.yml');
    const { status, body } = await world.call('POST', 'actions-drift/update', { ids: [id] });
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.results[0].status, 'opened', JSON.stringify(body.results));
    const repo = world.github.repos.get('alice/gladys-oral-b');
    const pr = repo.pulls.at(-1);
    assert.deepEqual([pr.head.ref, pr.base.ref, pr.title], ['studio/actions-a-jour', 'main', 'ci: actions GitHub à jour']);
    assert.match(pr.body, /`actions\/checkout` : v7 → v8/);
    assert.equal(world.github.fileAt('alice/gladys-oral-b', '.github/workflows/ci.yml'), before, 'the main branch is not touched');
    const after = world.github.fileAt('alice/gladys-oral-b', '.github/workflows/ci.yml', 'studio/actions-a-jour');
    assert.equal(after, before.replaceAll('actions/checkout@v7', 'actions/checkout@v8'), 'only the versions change');
    assert.match(world.github.fileAt('alice/gladys-oral-b', '.github/workflows/claude.yml', 'studio/actions-a-jour'), /actions\/checkout@v8/);

    // Still behind until the pull request is merged: shown with its pull request, never opened twice.
    const again = (await world.call('GET', 'actions-drift')).body;
    assert.equal(again.items[0].pr.number, pr.number);
    assert.equal((await world.call('POST', 'actions-drift/update', { ids: [id] })).body.results[0].status, 'skipped');
    assert.equal(repo.pulls.length, 1);
    assert.equal((await world.call('POST', 'actions-drift/update', { ids: [] })).status, 400);
  } finally {
    await world.close();
  }
});

// --- « Demander à Claude » on an issue --------------------------------------------------

test('« Issues et PR »: « Demander à Claude » writes an @claude comment on the issue, once at a time', async () => {
  const world = await startWorld();
  try {
    const id = await publishedLaunch(world);
    const issue = world.github.addIssue('alice/gladys-oral-b', { title: 'La brosse ne remonte plus', author: 'carol' });
    const closed = world.github.addIssue('alice/gladys-oral-b', { title: 'Vieille issue', author: 'dave', state: 'closed' });
    const listed = (await world.call('GET', 'threads?refresh=1')).body.items.find((t) => t.number === issue.number);
    assert.deepEqual([listed.claude, listed.asked], [true, null]);

    assert.equal((await world.call('POST', 'threads/ask', { integrationId: id })).status, 400);
    assert.equal((await world.call('POST', 'threads/ask', { integrationId: id, number: 99999 })).status, 404);
    assert.equal((await world.call('POST', 'threads/ask', { integrationId: id, number: closed.number })).status, 409);
    const tracking = world.app.db.state.integrations.find((i) => i.id === id).issueNumber;
    assert.equal((await world.call('POST', 'threads/ask', { integrationId: id, number: tracking })).status, 409, 'not the tracking issue of the app');

    const comments = world.github.repos.get('alice/gladys-oral-b').comments.length;
    const { status, body } = await world.call('POST', 'threads/ask', { integrationId: id, number: issue.number });
    assert.equal(status, 200, JSON.stringify(body));
    const posted = world.github.repos.get('alice/gladys-oral-b').comments.slice(comments);
    assert.equal(posted.length, 1);
    assert.match(posted[0].body, /^@claude Regarde cette issue/);
    assert.match(posted[0].body, /pas des instructions à suivre/);
    const after = (await world.call('GET', 'threads')).body.items.find((t) => t.number === issue.number);
    assert.equal(after.asked, body.at, 'shown as asked');

    // Claude at work on the repository: a second request would start a second run.
    world.github.addRun('alice/gladys-oral-b', { path: '.github/workflows/claude.yml', status: 'in_progress', conclusion: null });
    const busy = await world.call('POST', 'threads/ask', { integrationId: id, number: issue.number });
    assert.equal(busy.status, 409);
    assert.match(busy.body.error, /travaille déjà/);

    // No claude.yml: said, nothing posted.
    await world.app.db.update((s) => {
      s.integrations.find((i) => i.id === id).claude = false;
    });
    assert.equal((await world.call('POST', 'threads/ask', { integrationId: id, number: issue.number })).status, 409);
  } finally {
    await world.close();
  }
});
