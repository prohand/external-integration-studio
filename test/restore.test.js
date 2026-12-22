// Restore of a backup: nothing planned starts again, nobody is locked out, the CLI does the same.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { startApp } from './helpers.js';

const HEADERS = { 'content-type': 'application/json', 'x-requested-with': 'integration-studio' };
const NAME = 'state-2026-01-02.json.gz';
const restore = (app) => fetch(`${app.base}/api/backups/restore`, { method: 'POST', headers: HEADERS, body: JSON.stringify({ name: NAME }) });

const OLD = () => ({
  version: 1,
  settings: {},
  secrets: {},
  sessions: [{ id: 'closed-since', userId: 'u1' }],
  reservations: [{ key: 'idea', integrationId: 'planned' }, { key: 'other', integrationId: 'cut' }],
  integrations: [
    { id: 'planned', displayName: 'Planned', simulate: true, steps: { a: { status: 'todo' } } },
    { id: 'cut', displayName: 'Cut', simulate: true, steps: { a: { status: 'running' } }, featuresQueued: { at: 'x' }, featuresFinish: { follow: true, last: { outcome: 'x' } } },
  ],
  batches: [
    { id: 'b1', status: 'scheduled', startAt: '2026-01-02T02:00:00Z', ids: ['planned'] },
    { id: 'b2', status: 'running', ids: ['cut'] },
  ],
});

async function writeBackup(dataDir, state) {
  await mkdir(join(dataDir, 'backups'), { recursive: true });
  await writeFile(join(dataDir, 'backups', NAME), gzipSync(JSON.stringify(state)));
}

test('restored: planned batches cancelled, queues emptied, a second restoration is possible', async () => {
  const app = await startApp();
  try {
    await writeBackup(app.config.dataDir, OLD());
    assert.equal((await restore(app)).status, 200);
    const { state } = app.db;
    assert.deepEqual(state.batches.map((b) => b.status), ['cancelled', 'done']);
    assert.deepEqual(state.integrations.map((i) => i.id), ['cut']);
    assert.deepEqual(state.reservations.map((r) => r.integrationId), ['cut']);
    assert.equal(state.integrations[0].featuresQueued, undefined);
    assert.deepEqual(state.integrations[0].featuresFinish, { last: { outcome: 'x' } });
    assert.equal(state.integrations[0].steps.a.status, 'error', 'interrupted, not « running » for ever');
    assert.deepEqual(await app.startDueBatches(), []);
    assert.equal((await restore(app)).status, 200, 'not refused with « Lot en cours »');
  } finally {
    await app.close();
  }
});

test('accounts on: a backup without any account is refused', async () => {
  const app = await startApp({ NO_PASSWORD: 'false', APP_USER: 'boss', APP_PASSWORD: 'correct horse battery' });
  try {
    await app.db.update((s) => { s.security = { requireMfa: false }; });
    await writeBackup(app.config.dataDir, OLD());
    const login = await fetch(`${app.base}/api/auth/login`, { method: 'POST', headers: HEADERS, body: JSON.stringify({ username: 'boss', password: 'correct horse battery' }) });
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const res = await fetch(`${app.base}/api/backups/restore`, { method: 'POST', headers: { ...HEADERS, cookie }, body: JSON.stringify({ name: NAME }) });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /aucun compte/);
    assert.equal(app.db.state.users.length, 1);
  } finally {
    await app.close();
  }
});

test('command line: same quiet state, and the sessions of the backup stay closed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ic-cli-'));
  try {
    await writeBackup(dir, OLD());
    await promisify(execFile)(process.execPath, [new URL('../src/cli.js', import.meta.url).pathname, 'restore', NAME], { env: { ...process.env, DATA_DIR: dir } });
    const state = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8'));
    assert.deepEqual(state.sessions, []);
    assert.deepEqual(state.batches.map((b) => b.status), ['cancelled', 'done']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
