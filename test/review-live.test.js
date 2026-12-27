// Regressions found while reviewing the automatic loops and « Mes intégrations »:
// Claude's work taken for another, messages sent twice, pages that stay on an old state.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORM, startWorld } from './world.js';
import { openThreads } from '../src/live/inbox.js';

const REPO = 'alice/gladys-oral-b';
const CI = '.github/workflows/ci.yml';
const CLAUDE = '.github/workflows/claude.yml';
const OLD = 'claude/issue-9-20250301-0900';
const NEW = 'claude/issue-1-20261227-1000';
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

/** Runs `fn` with one integration launched for real (`published`: already out). */
async function withLaunched(fn, { published = false } = {}) {
  const world = await startWorld();
  try {
    await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-real-secret-0123456789abcdefABCD' });
    const { body } = await world.call('POST', 'launches', { ...FORM, simulate: false });
    assert.equal((await world.settle(body.id)).status, 'done');
    const { id } = body;
    const { app, github: gh, call } = world;
    const patch = (fields) => app.db.update((s) => Object.assign(s.integrations.find((i) => i.id === id), fields));
    if (published) await patch({ release: { version: '1.0.0', at: ago(60) } });
    await fn({
      world, app, gh, call, id, patch,
      repo: gh.repos.get(REPO),
      now: (target = id) => app.db.read().integrations.find((i) => i.id === target),
      finish: async () => (await call('POST', `launches/${id}/features/finish`)).body,
    });
  } finally {
    await world.close();
  }
}

test('« Terminer »: an old branch of Claude, of another issue, is never taken for the new work', () =>
  withLaunched(async ({ gh, repo, patch, finish }) => {
    gh.pushBranch(REPO, OLD, ['abandoned experiment'], []);
    await patch({ featuresRequest: { at: ago(30), missing: ['widgets'] } });
    assert.equal((await finish()).outcome, 'nothing');
    assert.equal(repo.pulls.length, 0);

    gh.pushBranch(REPO, NEW, ['feat: widgets'], []);
    gh.addRun(REPO, { path: CLAUDE });
    await finish();
    assert.deepEqual(repo.pulls.map((p) => p.head.ref), [NEW]);
  }, { published: true }));

test('« Terminer »: Claude’s runs unreadable, nothing is merged while he may be at work', () =>
  withLaunched(async ({ gh, patch, finish }) => {
    await patch({ featuresRequest: { at: ago(30), missing: ['widgets'] } });
    const pr = gh.addPull(REPO, { title: 'widgets', author: 'alice', branch: NEW });
    gh.addRun(REPO, { path: CI, head_sha: pr.head.sha, conclusion: 'success' });
    gh.addRun(REPO, { path: CLAUDE, status: 'in_progress', conclusion: null });
    gh.loseAnswer = (method, path) => /claude\.yml\/runs/.test(path);
    await finish();
    assert.equal(pr.state, 'open');
    assert.ok(!pr.merged_at);
  }, { published: true }));

test('CI failed: said when Claude ran and pushed no fix, instead of waiting for good', () =>
  withLaunched(async ({ gh, app, now }) => {
    const pr = gh.addPull(REPO, { title: 'work', author: 'alice', branch: NEW });
    gh.addRun(REPO, { path: CI, head_sha: pr.head.sha, conclusion: 'failure' });
    assert.equal(await app.autopilot.check(now()), 'fix-asked');
    assert.ok(!now().autopilot.fixOver);
    gh.addRun(REPO, { path: CLAUDE, created_at: new Date(Date.now() + 1000).toISOString() });
    assert.equal(await app.autopilot.check(now()), 'ci-failed');
    assert.equal(now().autopilot.fixOver, true);
  }));

test('a run of Claude started again on GitHub is read again, not remembered from its first try', () =>
  withLaunched(async ({ gh, app, now }) => {
    gh.pushBranch(REPO, NEW, ['wip'], []);
    const run = gh.addRun(REPO, { path: CLAUDE, conclusion: 'failure', jobs: [{ name: 'claude', conclusion: 'failure', log: 'Error: npm registry down' }] });
    assert.equal(await app.autopilot.check(now()), 'claude-stopped');
    Object.assign(run, {
      run_attempt: 2,
      updated_at: new Date().toISOString(),
      jobs: [{ id: 9999, name: 'claude', status: 'completed', conclusion: 'failure', steps: [], log: 'Error: Reached maximum number of turns (40)' }],
    });
    assert.equal(await app.autopilot.check(now()), 'claude-resumed');
  }));

test('Dependabot: nothing merged while the integration is being published', () =>
  withLaunched(async ({ gh, app, id }) => {
    const pr = gh.addPull(REPO, { title: 'Bump x', branch: 'dependabot/x' });
    gh.addRun(REPO, { path: CI, head_sha: pr.head.sha, conclusion: 'success' });
    app.publisher.active.set(id, Promise.resolve());
    try {
      await app.autopilot.checkAll();
      assert.ok(!pr.merged_at);
    } finally {
      app.publisher.active.delete(id);
    }
  }, { published: true }));

test('« Issues et PR »: two clicks send one message to Claude', () =>
  withLaunched(async ({ gh, repo, call, id }) => {
    const { number } = gh.addIssue(REPO, { title: 'Bug' });
    const before = repo.comments.length;
    const ask = () => call('POST', 'threads/ask', { integrationId: id, number });
    const answers = await Promise.all([ask(), ask()]);
    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await ask()).status, 409, 'his run may not be listed yet');
    assert.equal(repo.comments.length, before + 1);
  }));

test('« Issues et PR »: one account GitHub cannot search does not hide the others', async () => {
  const gh = {
    get: async (path) => {
      if (/:gone-org/.test(decodeURIComponent(path))) throw Object.assign(new Error('GitHub a répondu 422'), { status: 422 });
      return { items: [{ number: 1, title: 'x', repository_url: 'https://api.github.com/repos/alice/gladys-a', user: { login: 'b' } }] };
    },
  };
  const mine = { id: 'a', owner: 'alice', repoName: 'gladys-a' };
  const gone = { id: 'b', owner: 'gone-org', repoName: 'gladys-b' };
  const alone = await openThreads(gh, [mine]);
  const both = await openThreads(gh, [mine, gone]);
  assert.equal(both.items.length, alone.items.length);
  assert.equal(both.partial, true, 'said as partial');
  await assert.rejects(openThreads(gh, [gone]));
});

test('« Issues et PR »: read again after an import, not 5 minutes later', () =>
  withLaunched(async ({ gh, repo, call }) => {
    gh.addIssue(REPO, { title: 'Bug' });
    await call('GET', 'threads');
    gh.addRepo('alice/gladys-new', { ...gh.filesOf(repo) });
    gh.addIssue('alice/gladys-new', { title: 'Other' });
    await call('POST', 'import', { repos: ['alice/gladys-new'] });
    assert.ok((await call('GET', 'threads')).body.items.some((i) => i.repo === 'alice/gladys-new'));
  }));

test('a repository deleted after a first reading: said as deleted, nothing left to complete', () =>
  withLaunched(async ({ gh, call, id }) => {
    assert.ok(!(await call('GET', 'features?force=1')).body[id].gone);
    gh.repos.delete(REPO);
    const after = (await call('GET', 'features?force=1')).body[id];
    assert.equal(after.gone, true);
    assert.deepEqual(after.missing, []);
  }, { published: true }));

test('default branch renamed on GitHub: followed', () =>
  withLaunched(async ({ repo, call, now }) => {
    repo.refs.master = repo.refs.main;
    delete repo.refs.main;
    repo.default_branch = 'master';
    await call('GET', 'features?force=1');
    assert.equal(now().defaultBranch, 'master');
  }, { published: true }));

test('« Brancher Claude » refused half-way: nothing kept as plugged in, the next try goes through', () =>
  withLaunched(async ({ gh, repo, call, now }) => {
    const full = 'alice/gladys-dev';
    const { [CLAUDE]: yml, ...files } = gh.filesOf(repo);
    assert.ok(yml);
    gh.addRepo(full, files);
    const { id } = (await call('POST', 'import', { repos: [full] })).body.results[0];
    const connect = async () => (await call('POST', 'features/claude-connect', { ids: [id] })).body.results[0].status;
    gh.deny[`GET /repos/${full}/actions/secrets/public-key`] = 'secrets=write';
    assert.equal(await connect(), 'error');
    gh.deny = {};
    await call('GET', 'features?force=1');
    assert.equal(now(id).claude, false, 'claude.yml not added before the secret');
    assert.notEqual(await connect(), 'error');
    assert.equal(now(id).claude, true);
    assert.ok(gh.repos.get(full).secrets.CLAUDE_CODE_OAUTH_TOKEN);
  }));

test('« Brancher Claude » while the page is read: one tracking issue', () =>
  withLaunched(async ({ gh, repo, call }) => {
    const full = 'alice/gladys-dev';
    const files = { ...gh.filesOf(repo) };
    delete files[CLAUDE];
    gh.addRepo(full, files);
    const { id } = (await call('POST', 'import', { repos: [full] })).body.results[0];
    let read = null;
    gh.loseAnswer = (method, path) => {
      if (method === 'PUT' && path.endsWith('claude.yml')) read ??= call('GET', 'features?force=1');
      return false;
    };
    await call('POST', 'features/claude-connect', { ids: [id] });
    await read;
    assert.equal(gh.repos.get(full).issues.length, 1);
  }));

test('« Ouvrir la PR » on a published integration is not titled « première version »', () =>
  withLaunched(async ({ gh, repo, call, id }) => {
    gh.pushBranch(REPO, NEW, ['feat: v2'], []);
    assert.equal((await call('POST', `launches/${id}/dev/pr`)).status, 200);
    assert.equal(repo.pulls[0].title, `Oral-B : travail de Claude (${NEW})`);
  }, { published: true }));

test('« Supprimer la sélection »: goes on when another branch is deleted by hand meanwhile', () =>
  withLaunched(async ({ gh, repo, call, id }) => {
    const names = Array.from({ length: 12 }, (_, i) => `fix/b${i}`);
    for (const name of [...names, 'zz/other']) repo.refs[name] = repo.refs.main;
    let started;
    const third = new Promise((r) => { started = r; });
    let deletions = 0;
    gh.loseAnswer = (method) => {
      if (method === 'DELETE' && ++deletions === 3) started();
      return false;
    };
    await call('POST', 'branches/delete-job', { items: names.map((branch) => ({ id, branch })) });
    await third;
    await call('POST', `launches/${id}/branches/delete`, { branch: 'zz/other' });
    let job;
    do {
      await new Promise((r) => setTimeout(r, 20));
      ({ job } = (await call('GET', 'branches/delete-job')).body);
    } while (!job.finishedAt);
    assert.equal(job.deleted, names.length);
    assert.equal(job.keptCount, 0);
  }));

test('« Demander à Claude » on more than 100 integrations: none left out', () =>
  withLaunched(async ({ app, call, id }) => {
    const ids = Array.from({ length: 120 }, (_, i) => `copy-${i}`);
    await app.db.update((s) => {
      const base = s.integrations.find((i) => i.id === id);
      for (const copy of ids) s.integrations.push({ ...structuredClone(base), id: copy });
    });
    const { status, body } = await call('POST', 'features/queue', { ids });
    assert.equal(status, 200, JSON.stringify(body));
    const left = app.db.read().integrations.filter((i) => ids.includes(i.id) && !i.featuresQueued && !i.featuresRequest && !i.featuresQueueError);
    assert.equal(left.length, 0);
  }, { published: true }));

test('a page opened while a step runs gets the lines already written', () =>
  withLaunched(async ({ world, app, call, id }) => {
    const step = app.runner.steps.at(-1);
    const run = step.run;
    let go;
    let running;
    const reached = new Promise((r) => { running = r; });
    step.run = async (ctx) => {
      ctx.log('ligne 1');
      ctx.log('ligne 2');
      running();
      await new Promise((r) => { go = r; });
      return {};
    };
    try {
      await call('POST', `launches/${id}/steps/${step.id}/retry`);
      await reached;
      const { log, status } = (await call('GET', `launches/${id}`)).body.stepList.at(-1);
      assert.equal(status, 'running');
      assert.deepEqual(log.map((l) => l.message), ['ligne 1', 'ligne 2']);
      go();
      const { stepList } = await world.settle(id);
      assert.deepEqual(stepList.at(-1).log.map((l) => l.message), ['ligne 1', 'ligne 2'], 'once each');
    } finally {
      step.run = run;
    }
  }));
