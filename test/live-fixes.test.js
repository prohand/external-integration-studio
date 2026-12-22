// Regressions of the automatic loops and the pages that follow GitHub: what must
// never be merged, published twice, lost or blocked for good.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { FORM, startWorld } from './world.js';
import { GitHub, GitHubError } from '../src/github.js';
import { branchState, isBranchName } from '../src/app/branches.js';
import { DISPATCH_RETRY_MS } from '../src/live/dev.js';
import { featuresPending } from '../src/live/features.js';
import { openThreads } from '../src/live/inbox.js';

const REPO = 'alice/gladys-oral-b';
const BRANCH = 'claude/issue-1-20260101-1200';
const CI = '.github/workflows/ci.yml';
const CLAUDE = '.github/workflows/claude.yml';
const MAX_TURNS = { conclusion: 'failure', jobs: [{ name: 'claude', conclusion: 'failure', log: 'Error: Reached maximum number of turns (40)\n' }] };
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

/** Runs `fn` in a fake world with one integration launched: `published`: already out, for « Demander à Claude ». */
async function withLaunched(fn, { published = false, token = 'test-token' } = {}) {
  const world = await startWorld({ githubToken: token });
  world.github.tokens[token] = 'alice';
  try {
    await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-real-secret-0123456789abcdefABCD' });
    const { body } = await world.call('POST', 'launches', { ...FORM, simulate: false });
    assert.equal((await world.settle(body.id)).status, 'done');
    const { id } = body;
    const patch = (fields, target = id) => world.app.db.update((s) => Object.assign(s.integrations.find((i) => i.id === target), fields));
    if (published) await patch({ release: { version: '1.0.0', at: ago(60) } });
    const now = (target = id) => world.app.db.read().integrations.find((i) => i.id === target);
    await fn({
      world,
      gh: world.github,
      id,
      repo: world.github.repos.get(REPO),
      now,
      patch,
      check: () => world.app.autopilot.check(now()),
      finish: async () => (await world.call('POST', `launches/${id}/features/finish`)).body.outcome,
      ask: () => patch({ featuresRequest: { at: ago(30), missing: ['widgets'] } }),
    });
  } finally {
    await world.close();
  }
}

test('a branch name that climbs in the address of GitHub is refused: no repository can be deleted that way', async () => {
  for (const name of ['main', 'claude/issue-1-20260101-1200', 'fix/é_1', 'dependabot/npm_and_yarn/@types/node-22.1.0']) assert.ok(isBranchName(name), name);
  for (const name of ['../../../../gladys-oral-b', 'a/../b', '.', 'a//b', '/a', 'a/', 'a b', 'a\\b', 'a.lock', 'a^b', 'a\nb']) assert.ok(!isBranchName(name), name);
  await withLaunched(async ({ world, gh, id }) => {
    const before = gh.requests.length;
    for (const branch of ['../../../../gladys-oral-b', '../../../../../bob/site']) {
      assert.equal((await world.call('POST', `launches/${id}/branches/delete`, { branch })).status, 400);
      assert.equal((await world.call('POST', `launches/${id}/branches/pr`, { branch })).status, 400);
    }
    // Import: exactly « owner/name », nothing that another address could come from.
    const { results } = (await world.call('POST', 'import', { repos: ['alice/gladys-x\\..\\site', 'alice/gladys-oral-b/x', 'alice/..'] })).body;
    assert.deepEqual(results.map((r) => [r.status, r.message]), Array(3).fill(['error', 'nom de dépôt invalide']));
    assert.equal(gh.requests.length, before, 'nothing sent to GitHub');
  });
});

test('a pull request from a fork with a « claude/… » branch is never taken for Claude’s work', async () => {
  await withLaunched(async ({ gh, repo, check, finish, patch, ask }) => {
    const pr = gh.addPull(REPO, { title: 'evil', author: 'mallory', branch: 'claude/evil', fork: 'mallory/gladys-oral-b' });
    delete repo.refs['claude/evil']; // the branch is in the fork
    gh.addRun(REPO, { path: CI, event: 'pull_request', head_sha: pr.head.sha, conclusion: 'success' });
    assert.equal(await check(), 'nothing');
    await patch({ release: { version: '1.0.0', at: ago(60) } });
    await ask();
    assert.equal(await finish(), 'nothing');
    assert.equal(pr.state, 'open');
  });
});

test('merges name the commit whose CI is green: one pushed since is not merged untested', async () => {
  await withLaunched(async ({ gh, check, world, id, now }) => {
    const bump = gh.addPull(REPO, { title: 'Bump x', branch: 'dependabot/x' });
    await world.app.autopilot.mergeDependabot(now());
    const pr = gh.addPull(REPO, { title: 'work', author: 'alice', branch: BRANCH });
    gh.addRun(REPO, { path: CI, head_sha: pr.head.sha, conclusion: 'success' });
    assert.equal(await check(), 'merged');
    const merges = gh.requests.filter((r) => r.method === 'PUT' && /\/merge$/.test(r.path));
    assert.deepEqual(merges.map((r) => r.body.sha), [bump.head.sha, pr.head.sha]);
    await world.settlePublish(id);
  });
});

test('a comment without @claude (skipped run) does not hide Claude at work, nor its stop', async () => {
  await withLaunched(async ({ gh, repo, check }) => {
    gh.pushBranch(REPO, BRANCH, ['wip'], []);
    const run = gh.addRun(REPO, { path: CLAUDE, status: 'in_progress', conclusion: null });
    // More than a page of them.
    for (let i = 0; i < 25; i += 1) gh.addRun(REPO, { path: CLAUDE, event: 'issue_comment', conclusion: 'skipped' });
    assert.equal(await check(), 'claude-working');
    // Another run, on another issue, over before this one.
    const other = gh.addRun(REPO, { path: CLAUDE });
    assert.equal(await check(), 'claude-working');
    repo.runs.splice(repo.runs.indexOf(other), 1);
    Object.assign(run, { status: 'completed', ...MAX_TURNS, jobs: MAX_TURNS.jobs.map((j) => ({ id: 9001, status: 'completed', steps: [], ...j })) });
    assert.equal(await check(), 'claude-resumed');
    assert.equal(repo.pulls.length, 0, 'no pull request for unfinished work');
  });
});

test('a run cancelled, or ended by its time limit, is not finished work: never merged', async () => {
  await withLaunched(async ({ gh, repo, check, world, id }) => {
    gh.pushBranch(REPO, BRANCH, ['wip'], []);
    gh.addRun(REPO, { path: CI, head_sha: repo.refs[BRANCH], conclusion: 'success' });
    // By hand, after a few minutes: nobody asked for it to start again.
    gh.addRun(REPO, { path: CLAUDE, conclusion: 'cancelled', run_started_at: ago(5) });
    assert.equal(await check(), 'claude-stopped');
    assert.match((await world.app.monitor.poll(id)).alerts[0].message, /a été annulée avant la fin/);
    // timeout-minutes: 60 → « cancelled » too: asked to go on.
    gh.addRun(REPO, { path: CLAUDE, conclusion: 'cancelled', run_started_at: ago(61) });
    assert.equal(await check(), 'claude-resumed');
    assert.match(repo.comments.at(-1).body, /a dépassé la durée maximale/);
    gh.addRun(REPO, { path: CLAUDE, conclusion: 'timed_out' });
    assert.equal(await check(), 'claude-resumed');
    assert.equal(repo.pulls.length, 0);
  });
});

test('« Terminer »: an older pull request left open is not merged in place of the new work', async () => {
  await withLaunched(async ({ gh, repo, now, finish, ask }) => {
    const old = gh.addPull(REPO, { title: 'kept open on purpose', author: 'alice', branch: 'claude/issue-9' });
    old.created_at = ago(24 * 60);
    gh.addRun(REPO, { path: CI, head_sha: old.head.sha, conclusion: 'success' });
    await ask();
    gh.pushBranch(REPO, BRANCH, ['feat: widgets'], []);
    gh.addRun(REPO, { path: CLAUDE });
    assert.equal(await finish(), 'pr-opened');
    assert.ok(repo.pulls.some((p) => p.head.ref === BRANCH));
    assert.equal(old.state, 'open');
    assert.equal(featuresPending(now()), true);
  }, { published: true });
});

test('« Terminer »: a CI waiting for an approval is started, not « fixed »; 3 fixes asked at most', async () => {
  await withLaunched(async ({ gh, repo, finish, ask }) => {
    await ask();
    const pr = gh.addPull(REPO, { title: 'widgets', author: 'github-actions[bot]', branch: BRANCH });
    gh.addRun(REPO, { path: CI, head_sha: pr.head.sha, conclusion: 'action_required' });
    assert.equal(await finish(), 'ci-requested');
    assert.deepEqual(repo.dispatches, [{ workflow: 'ci.yml', ref: BRANCH }]);

    const outcomes = [];
    for (let n = 0; n < 5; n += 1) {
      pr.head.sha = String(n).repeat(40);
      gh.addRun(REPO, { path: CI, head_sha: pr.head.sha, conclusion: 'failure' });
      outcomes.push(await finish());
    }
    assert.deepEqual(outcomes, ['fix-asked', 'fix-asked', 'fix-asked', 'ci-failed', 'ci-failed']);
    assert.equal(repo.comments.filter((c) => /La CI échoue/.test(c.body)).length, 3);
  }, { published: true });
});

test('a CI that could not be started is asked again later', async () => {
  await withLaunched(async ({ world, gh, id, repo, check }) => {
    gh.addPull(REPO, { title: 'work', author: 'alice', branch: BRANCH });
    const path = `POST /repos/${REPO}/actions/workflows/ci.yml/dispatches`;
    gh.deny[path] = 'actions=write';
    await assert.rejects(check(), /Droit manquant/);
    delete gh.deny[path];
    await check();
    assert.equal(repo.dispatches.length, 0, 'not at once (a page open asks every 20 s)');
    world.app.autopilot.memo.get(id).dispatchFailed.at -= DISPATCH_RETRY_MS;
    assert.equal(await check(), 'ci-requested');
    assert.equal(repo.dispatches.length, 1);
  });
});

test('Claude’s log unreadable for a while: the reason is read at the next pass, not taken for an error', async () => {
  await withLaunched(async ({ gh, check }) => {
    gh.addRun(REPO, { path: CLAUDE, ...MAX_TURNS });
    gh.loseAnswer = (method, path) => /\/logs$/.test(path);
    await assert.rejects(check(), /Journal de Claude illisible/);
    gh.loseAnswer = null;
    assert.equal(await check(), 'claude-resumed');
  });
});

test('subscription limit without the time of its end: Claude goes on 5 hours later', async () => {
  await withLaunched(async ({ gh, check }) => {
    const run = gh.addRun(REPO, {
      path: CLAUDE,
      conclusion: 'failure',
      updated_at: ago(60),
      jobs: [{ name: 'claude', conclusion: 'failure', log: 'Error: 5-hour limit reached ∙ resets 3pm\n' }],
    });
    assert.equal(await check(), 'claude-limit');
    run.updated_at = ago(301);
    assert.equal(await check(), 'claude-resumed');
  });
});

test('automatic end: published by hand during a pass, not published a second time', async () => {
  await withLaunched(async ({ world, gh, id, repo, now }) => {
    world.ghcr.public.add(REPO);
    const pr = gh.addPull(REPO, { title: 'work', author: 'alice', branch: BRANCH });
    Object.assign(pr, { state: 'closed', merged_at: ago(1) });
    gh.commitTo(REPO, 'main', { 'x.js': '1' }, 'work');
    const pilot = world.app.autopilot;
    const search = pilot.dependabotSearch.bind(pilot);
    pilot.dependabotSearch = async (list) => {
      await world.call('POST', `launches/${id}/publish`);
      await world.settlePublish(id);
      return search(list);
    };
    await pilot.checkAll();
    await world.settlePublish(id);
    assert.equal(repo.dispatches.filter((d) => d.workflow === 'release.yml').length, 1);
    assert.equal(now().release.version, '1.1.0');
  });
});

test('automatic end: the notes of a pass are written together, without undoing a click made meanwhile', async () => {
  await withLaunched(async ({ world, id, now, patch }) => {
    const { db, autopilot } = world.app;
    await db.update((s) => {
      for (const n of [1, 2, 3]) s.integrations.push({ ...structuredClone(s.integrations[0]), id: `copy${n}` });
    });
    let writes = 0;
    const update = db.update.bind(db);
    db.update = (mutate) => {
      writes += 1;
      return update(mutate);
    };
    await autopilot.checkAll();
    db.update = update;
    assert.equal(writes, 1);
    for (const target of [id, 'copy1', 'copy3']) assert.equal(now(target).autopilot.last.outcome, 'nothing');

    await patch({ autopilot: { last: { at: '2099-01-01T00:00:00.000Z', outcome: 'claude-resume-sent' } } });
    await autopilot.saveNotes(new Map([[id, { at: new Date().toISOString(), outcome: 'claude-stopped' }]]));
    assert.equal(now().autopilot.last.outcome, 'claude-resume-sent');
  });
});

test('« Demander à Claude » queue: the GitHub limit empties nothing; an answer lost is not sent again', async () => {
  // A token of its own: the quota of a token is shared by every client of the process.
  await withLaunched(async ({ world, gh, repo, now, patch }) => {
    const comments = repo.comments.length;
    const queue = () => world.app.featuresLoop.queue();
    // GitHub down before the message: nothing was sent.
    await patch({ featuresQueued: { at: ago(1) } });
    const down = `/repos/${REPO}/contents/`;
    gh.loseAnswer = (method, path) => path === '/graphql' || path.startsWith(down) || path.endsWith('/pulls');
    await queue();
    assert.ok(now().featuresQueued, 'kept');
    assert.equal(now().featuresQueueError, undefined);

    // The message was posted, the answer lost: never a second one.
    gh.loseAnswer = (method, path) => method === 'POST' && path.endsWith('/comments');
    await queue();
    assert.equal(repo.comments.length, comments + 1);
    assert.equal(now().featuresQueued, undefined);
    assert.ok(now().featuresQueueError);
    gh.loseAnswer = null;

    // Hourly limit.
    await patch({ featuresQueued: { at: ago(1) } });
    gh.rateLimited = () => true;
    await queue();
    const calls = gh.calls;
    await queue();
    assert.ok(now().featuresQueued, 'kept');
    assert.equal(gh.calls, calls, 'no call until the reset');
  }, { published: true, token: 'queue-token' });
});

test('two clicks at once: one message to Claude, one import', async () => {
  await withLaunched(async ({ world, gh, id, repo }) => {
    const comments = repo.comments.length;
    const asked = await Promise.all([1, 2].map(() => world.call('POST', `launches/${id}/features/request`)));
    assert.deepEqual(asked.map((r) => r.status).sort(), [200, 409]);
    assert.equal(repo.comments.length, comments + 1);

    gh.addRepo('alice/gladys-twice', { ...gh.filesOf(repo) });
    const both = await Promise.all([1, 2].map(() => world.call('POST', 'import', { repos: ['alice/gladys-twice'] })));
    assert.deepEqual(both.map((r) => r.body.results[0].status).sort(), ['imported', 'skipped']);
    assert.equal(world.app.db.read().integrations.filter((i) => i.repoName === 'gladys-twice').length, 1);
  }, { published: true });
});

test('a branch with commits pushed after its pull request was merged is not « sans risque »', async () => {
  assert.equal(branchState({ ahead: 2, newer: true, pr: { state: 'MERGED' } }), 'alone');
  assert.equal(branchState({ ahead: 0, newer: true, pr: { state: 'MERGED' } }), 'empty');
  await withLaunched(async ({ world, gh, id, repo }) => {
    const pr = gh.addPull(REPO, { title: 'work', author: 'alice', branch: BRANCH });
    Object.assign(pr, { state: 'closed', merged_at: ago(5) });
    gh.pushBranch(REPO, BRANCH, ['work', 'more, after the merge'], []);
    const done = await world.call('POST', 'branches/delete', { safeOnly: true, items: [{ id, branch: BRANCH }] });
    assert.equal(done.body.results[0].outcome, 'refused');
    assert.ok(BRANCH in repo.refs);
  });
});

test('« Relancer Claude »: GitHub read now, and on the open pull request', async () => {
  await withLaunched(async ({ world, gh, id, repo }) => {
    const pr = gh.addPull(REPO, { title: 'work', author: 'alice', branch: BRANCH });
    gh.addRun(REPO, { path: CI, head_sha: pr.head.sha, conclusion: 'failure' });
    await world.app.monitor.poll(id);
    await world.call('POST', `launches/${id}/dev/retry`);
    assert.match(repo.comments.at(-1).body, /La CI échoue/);
    assert.equal(repo.comments.at(-1).on, pr.number);
    // Page closed; the CI is green since, and Claude stopped.
    gh.addRun(REPO, { path: CI, head_sha: pr.head.sha, conclusion: 'success' });
    gh.addRun(REPO, { path: CLAUDE, ...MAX_TURNS });
    await world.call('POST', `launches/${id}/dev/retry`);
    assert.match(repo.comments.at(-1).body, /Reprends le travail/);
  });
});

test('actions up to date: a try that failed half-way does not block the next one', async () => {
  await withLaunched(async ({ world, gh, id, repo }) => {
    const ci = gh.fileAt(REPO, CI);
    gh.commitTo(REPO, 'main', { [CI]: ci.replace(/checkout@v\d+/, 'checkout@v1') });
    const put = `PUT /repos/${REPO}/contents/${CI}`;
    gh.deny[put] = 'workflows=write';
    const update = async () => (await world.call('POST', 'actions-drift/update', { ids: [id] })).body.results[0];
    assert.equal((await update()).status, 'error');
    delete gh.deny[put];
    const second = await update();
    assert.equal(second.status, 'opened', second.message);
    assert.match(gh.fileAt(REPO, CI, 'studio/actions-a-jour'), /checkout@v[2-9]/);
    assert.equal((await update()).status, 'skipped', 'its pull request is open');
    assert.equal(repo.pulls.length, 1);
    // Closed, with a commit of a person on the branch: kept.
    repo.pulls[0].state = 'closed';
    gh.commitTo(REPO, 'studio/actions-a-jour', { 'notes.txt': 'mine\n' }, 'my own work');
    const commits = [{ sha: 'a', message: 'ci: ci.yml, actions à jour (actions/checkout v1 → v4)' }, { sha: 'b', message: 'my own work' }];
    repo.branchInfo['studio/actions-a-jour'] = { commits, files: [] };
    const kept = await update();
    assert.equal(kept.status, 'skipped');
    assert.match(kept.message, /autres commits/);
    assert.equal(gh.fileAt(REPO, 'notes.txt', 'studio/actions-a-jour'), 'mine\n');
    // Only the app's own commit left: made again.
    commits.pop();
    assert.equal((await update()).status, 'opened');
  }, { published: true });
});

test('GitHub search: the end of the minute is waited for, instead of failing past 30 searches', async () => {
  let left = 30;
  let waits = 0;
  const gh = {
    quota: (resource) => (resource === 'search' ? { remaining: left, resetAt: Date.now() + 20_000 } : null),
    sleep: async (ms) => {
      assert.ok(ms > 20_000 && ms <= 61_000, String(ms));
      waits += 1;
      left = 30;
    },
    get: async () => {
      if (left <= 0) throw new GitHubError('limit', { status: 403, rateLimit: {} });
      left -= 1;
      return { items: [] };
    },
  };
  const list = Array.from({ length: 20 }, (_, i) => ({ id: String(i), owner: `o${i}`, repoName: 'gladys-a' }));
  assert.deepEqual((await openThreads(gh, list)).items, []);
  assert.equal(waits, 1);
});

test('a call that never left is told from a lost answer', async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  const closed = new GitHub({ apiUrl: `http://127.0.0.1:${port}`, token: 'x' });
  await assert.rejects(closed.get('/user'), (err) => err.notSent === true);
  assert.equal(new GitHubError('x', { status: 502 }).notSent, false);
});
