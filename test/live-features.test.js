// Automatic end of development: left out of another account's repositories, chosen per
// integration, conflicts sent back to Claude; requests taken out of the queue.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORM, startWorld } from './world.js';

const REPO = 'alice/gladys-oral-b';
const THEIRS = 'bob/gladys-shared';
const BRANCH = 'claude/issue-1-20260101-1200';
const CI = '.github/workflows/ci.yml';
const CLAUDE = '.github/workflows/claude.yml';
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

/** Runs `fn` in a fake world with one integration launched. */
async function withLaunched(fn) {
  const world = await startWorld();
  try {
    await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-real-secret-0123456789abcdefABCD' });
    const { body } = await world.call('POST', 'launches', { ...FORM, simulate: false });
    assert.equal((await world.settle(body.id)).status, 'done');
    const { id } = body;
    const { app, call, github: gh } = world;
    const now = (target = id) => app.db.read().integrations.find((i) => i.id === target);
    const patch = (fields, target = id) => app.db.update((s) => Object.assign(s.integrations.find((i) => i.id === target), fields));
    /** The same integration again, on another repository. */
    const copy = async (target, full, fields = {}) => {
      const [owner, repoName] = full.split('/');
      if (!gh.repos.has(full)) gh.addRepo(full, { ...gh.filesOf(gh.repos.get(REPO)) });
      await app.db.update((s) => s.integrations.push({ ...structuredClone(s.integrations.find((i) => i.id === id)), id: target, owner, repoName, ...fields }));
    };
    /** Claude's pull request on `full`, its CI green. */
    const greenPr = (full = REPO, options = {}) => {
      const pr = gh.addPull(full, { title: 'work', author: 'alice', branch: BRANCH, ...options });
      gh.addRun(full, { path: CI, head_sha: pr.head.sha, conclusion: 'success' });
      return pr;
    };
    const finish = async (target = id) => (await call('POST', `launches/${target}/features/finish`)).body.outcome;
    await fn({ world, app, call, gh, id, repo: gh.repos.get(REPO), now, patch, copy, greenPr, finish, pass: () => app.autopilot.checkAll() });
  } finally {
    await world.close();
  }
}

const writesOn = (gh, full) => gh.requests.filter((r) => r.method !== 'GET' && r.path.startsWith(`/repos/${full}/`));

test('another account’s repository: nothing automatic, a click of a person still goes through', async () => {
  await withLaunched(async ({ gh, copy, greenPr, pass, now, finish, world }) => {
    const imported = { at: ago(90), by: 'admin' };
    const asked = { imported, release: { version: '1.0.0', at: ago(60) }, featuresRequest: { at: ago(30), missing: ['widgets'] } };
    await copy('first', THEIRS, { imported, autopilot: { last: { at: ago(10), outcome: 'ci-running' } } });
    await copy('asked', 'bob/gladys-asked', { ...asked, autoPublish: 'merge' });
    await copy('stopped', 'bob/gladys-stopped', { imported });
    await copy('branch', 'bob/gladys-branch', { imported });
    const prs = [greenPr(THEIRS), greenPr('bob/gladys-asked'), gh.addPull(THEIRS, { title: 'Bump z', branch: 'dependabot/z' })];
    gh.addRun('bob/gladys-stopped', { path: CLAUDE, conclusion: 'timed_out' });
    gh.pushBranch('bob/gladys-branch', BRANCH, ['work'], []);
    await pass();
    assert.deepEqual(prs.map((p) => p.state), ['open', 'open', 'open']);
    for (const full of [THEIRS, 'bob/gladys-asked', 'bob/gladys-stopped', 'bob/gladys-branch']) assert.deepEqual(writesOn(gh, full), [], full);
    assert.equal(now('first').autopilot.last, undefined, '« will be merged when green » not said any more');

    assert.equal(await finish('asked'), 'merged');
    assert.equal(prs[1].state, 'closed');
    await world.settlePublish('asked');
  });
});

test('imported repository, account of the token not known yet: waits, without an error', async () => {
  await withLaunched(async ({ app, copy, greenPr, pass, now, patch, world }) => {
    await patch({ release: { version: '1.0.0', at: ago(60) } });
    await copy('mine', 'alice/gladys-mine', { imported: { at: ago(90), by: 'admin' }, release: undefined, autoPublish: 'merge' });
    const pr = greenPr('alice/gladys-mine');
    const { ownRepo } = app.autopilot;
    app.autopilot.ownRepo = async () => null;
    await pass();
    assert.equal(pr.state, 'open');
    assert.equal(now('mine').autopilot?.last, undefined);
    app.autopilot.ownRepo = ownRepo;
    await pass();
    assert.equal(pr.state, 'closed', 'known: merged');
    await world.settlePublish('mine');
  });
});

test('imported and never published: nothing merged nor published before someone says so', async () => {
  await withLaunched(async ({ call, copy, greenPr, pass, now, world, gh, patch }) => {
    await patch({ release: { version: '1.0.0', at: ago(60) } });
    const full = 'alice/gladys-old';
    await copy('old', full, { imported: { at: ago(90), by: 'admin' }, release: undefined });
    await call('PUT', 'settings', { autoPublish: 'merge' });
    const pr = greenPr(full);
    const before = writesOn(gh, full).length;
    await pass();
    await pass();
    assert.equal(pr.state, 'open');
    assert.equal(writesOn(gh, full).length, before, 'nothing written on its repository');
    assert.equal(now('old').publish, undefined);
    assert.equal((await call('PUT', 'launches/old/auto-publish', { mode: 'merge' })).status, 200);
    await pass();
    assert.equal(pr.state, 'closed', 'agreed on its page: merged');
    await world.settlePublish('old');
    assert.ok(now('old').release, 'then published');
  });
});

test('end of development per integration: its own mode first, else the one of Réglages', async () => {
  await withLaunched(async ({ call, copy, greenPr, pass, id, now, world, gh }) => {
    const other = 'alice/gladys-other';
    await copy('other', other);
    const [mine, others] = [greenPr(), greenPr(other)];
    // Réglages « off », this one on « merge ».
    await call('PUT', 'settings', { autoPublish: 'off' });
    await pass();
    assert.equal(mine.state, 'open');
    assert.deepEqual(await call('PUT', `launches/${id}/auto-publish`, { mode: 'merge' }), { status: 200, body: { autoPublish: 'merge' } });
    assert.equal((await call('GET', `launches/${id}`)).body.autoPublish, 'merge');
    await pass();
    assert.deepEqual([mine.state, others.state], ['closed', 'open']);
    await world.settlePublish(id);
    // The reverse; then as in Réglages again.
    await call('PUT', 'settings', { autoPublish: 'merge' });
    await call('PUT', 'launches/other/auto-publish', { mode: 'off' });
    const before = writesOn(gh, other).length;
    await pass();
    assert.equal(others.state, 'open');
    assert.equal(writesOn(gh, other).length, before);
    assert.deepEqual((await call('PUT', 'launches/other/auto-publish', { mode: null })).body, { autoPublish: null });
    assert.equal('autoPublish' in now('other'), false);
    await pass();
    assert.equal(others.state, 'closed');
    await world.settlePublish('other');
  });
});

test('« Demander à Claude » on a published integration: the automatic pass follows its own mode', async () => {
  await withLaunched(async ({ greenPr, pass, patch, now, world, id }) => {
    await patch({ autoPublish: 'publish', release: { version: '1.0.0', at: ago(60) }, featuresRequest: { at: ago(30), missing: ['widgets'] } });
    const pr = greenPr();
    await pass();
    assert.equal(now().featuresFinish.last.outcome, 'wait-merge');
    assert.equal(pr.state, 'open');
    await patch({ autoPublish: 'merge', featuresFinish: undefined });
    await pass();
    assert.equal(pr.state, 'closed');
    await world.settlePublish(id);
  });
});

test('end of development per integration: refused values, simulation, another account; the page is told', async () => {
  await withLaunched(async ({ call, copy, id, now }) => {
    const put = async (target, body) => (await call('PUT', `launches/${target}/auto-publish`, body)).status;
    await copy('theirs', THEIRS, { imported: { at: ago(90), by: 'admin' } });
    await copy('simulated', 'alice/gladys-simulated', { simulate: true });
    assert.equal(await put(id, { mode: 'always' }), 400);
    assert.equal(await put(id, {}), 400);
    assert.equal(await put('simulated', { mode: 'merge' }), 409);
    assert.equal(await put('nobody', { mode: 'merge' }), 404);
    for (const mode of ['merge', 'publish']) assert.equal(await put('theirs', { mode }), 409);
    assert.equal(now('theirs').autoPublish, undefined);
    assert.equal(await put('theirs', { mode: 'off' }), 200);
    assert.equal((await call('GET', 'launches/theirs/dev')).body.autoPublishBlocked, true);
    assert.equal((await call('GET', `launches/${id}/dev`)).body.autoPublishBlocked, false);
  });
});

/** The same story for both loops: `step()` is one pass, its outcome returned. */
async function conflictStory({ gh, repo, step, memo, notified }) {
  const pr = gh.addPull(REPO, { title: 'work', author: 'alice', branch: BRANCH, conflict: true });
  const asked = () => repo.comments.filter((c) => /est en conflit avec la branche main/.test(c.body));
  assert.equal(await step(), 'conflict-asked');
  assert.equal(repo.dispatches.length, 0, 'no CI on a pull request in conflict');
  assert.equal(asked()[0].on, pr.number, 'on the pull request');
  assert.equal(await step(), 'conflict-asked');
  assert.equal(asked().length, 1, 'once per commit');
  // Two more tries that leave a conflict.
  for (const n of [2, 3]) {
    pr.head.sha = String(n).repeat(40);
    assert.equal(await step(), 'conflict-asked');
    assert.equal(asked().length, n);
  }
  assert.deepEqual(notified(), []);
  pr.head.sha = '4'.repeat(40);
  assert.equal(await step(), 'conflict', '3 times at most');
  assert.equal(asked().length, 3);
  assert.deepEqual(notified(), ['conflict']);
  // Asked for this commit, nothing pushed since: given up too, an hour later or after a run of Claude.
  await memo({ conflictAsks: 1, conflictAskedFor: pr.head.sha, conflictAskedAt: ago(10) });
  assert.equal(await step(), 'conflict-asked');
  gh.addRun(REPO, { path: CLAUDE, created_at: ago(5) });
  assert.equal(await step(), 'conflict');

  // Solved; not computed yet: waits. Then the conflict only seen when merging.
  pr.conflict = false;
  pr.mergeable = null;
  gh.addRun(REPO, { path: CI, head_sha: pr.head.sha, conclusion: 'success' });
  assert.equal(await step(), 'ci-running');
  assert.equal(pr.state, 'open');
  await memo({ conflictAsks: 1, conflictAskedFor: 'older', conflictAskedAt: ago(10) });
  Object.assign(pr, { mergeable: true, conflict: true });
  assert.equal(await step(), 'conflict-asked');
  assert.equal(asked().length, 4);
  Object.assign(pr, { mergeable: true, conflict: false });
  assert.equal(await step(), 'merged');
}

test('pull request in conflict: Claude asked on it, once per commit, 3 times at most (automatic end)', async () => {
  await withLaunched(async ({ app, gh, repo, now, patch, id, world }) => {
    const alerts = [];
    const notify = app.alerts.notify.bind(app.alerts);
    app.alerts.notify = (key, ...rest) => {
      alerts.push(key.split(':')[0]);
      return notify(key, ...rest);
    };
    const step = async () => {
      const outcome = await app.autopilot.check(now());
      await app.autopilot.onOutcome(now(), outcome);
      return outcome;
    };
    await conflictStory({ gh, repo, step, memo: (m) => patch({ autopilot: { ...now().autopilot, ...m } }), notified: () => alerts.splice(0) });
    await world.settlePublish(id);
  });
});

test('pull request in conflict: the same for « Terminer »', async () => {
  await withLaunched(async ({ app, gh, repo, now, patch, id, finish, world }) => {
    await patch({ release: { version: '1.0.0', at: ago(60) }, featuresRequest: { at: ago(30), missing: ['widgets'] } });
    const alerts = [];
    const notify = app.alerts.notify.bind(app.alerts);
    app.alerts.notify = (key, ...rest) => {
      alerts.push(key.split(':')[0]);
      return notify(key, ...rest);
    };
    await conflictStory({ gh, repo, step: () => finish(), memo: (m) => patch({ featuresFinish: { ...now().featuresFinish, ...m } }), notified: () => alerts.splice(0) });
    await world.settlePublish(id);
  });
});

test('queue: requests taken out before they are sent, not the one being sent; the group of updates goes on', async () => {
  await withLaunched(async ({ app, call, copy, id, now, patch, repo }) => {
    const released = { release: { version: '1.0.0', at: ago(60) } };
    // An older request, already out: without leaving its group, it would hold it back for 3 days.
    await patch({ ...released, featuresRequest: { at: ago(90), missing: ['widgets'] } });
    await copy('second', 'alice/gladys-second', released);
    const at = ago(5);
    const batch = { id: 'group', ids: [id, 'second'], at };
    await app.db.update((s) => {
      s.updateBatches = [batch];
      for (const i of s.integrations) Object.assign(i, { updateBatchId: 'group', featuresQueued: { at } });
      s.integrations.find((i) => i.id === 'second').release.at = new Date().toISOString();
      delete s.integrations.find((i) => i.id === 'second').featuresQueued;
    });
    assert.equal((await call('POST', 'features/queue/remove', { ids: [] })).status, 400);
    assert.deepEqual((await call('POST', 'features/queue/remove', { ids: [id, 'second', 'nobody'] })).body, { removed: 1 });
    assert.equal(now().featuresQueued, undefined);
    assert.equal(now().updateBatchId, undefined);
    assert.deepEqual(app.db.read().updateBatches[0].ids, ['second']);

    // Being sent: too late.
    await patch({ featuresQueued: { at } });
    const comments = repo.comments.length;
    const [sent, removed] = await Promise.all([
      call('POST', `launches/${id}/features/request`),
      new Promise((r) => { setTimeout(r, 1); }).then(() => call('POST', 'features/queue/remove', { ids: [id] })),
    ]);
    assert.equal(sent.status, 200);
    assert.deepEqual(removed.body, { removed: 0 });
    assert.equal(repo.comments.length, comments + 1);
  });
});
