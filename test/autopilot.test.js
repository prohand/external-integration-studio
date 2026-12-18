// Automatic end of development: Claude's pull request opened, CI started,
// failures sent back to Claude, merged when green, then published and announced;
// Dependabot's green pull requests merged too.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORM, startWorld } from './world.js';

const REPO = 'alice/gladys-oral-b';
const BRANCH = 'claude/issue-1-20260101-1200';

async function launched(world) {
  await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-real-secret-0123456789abcdefABCD' });
  const { body } = await world.call('POST', 'launches', { ...FORM, simulate: false });
  const done = await world.settle(body.id);
  assert.equal(done.status, 'done');
  return done;
}

test('tout automatique: Claude’s PR opened, CI failure sent back once, merged when green, then published and announced', async () => {
  const world = await startWorld({ forumAnnounce: 'auto' });
  world.ghcr.public.add(REPO);
  try {
    await world.connectForum();
    const integ = await launched(world);
    const pilot = world.app.autopilot;
    const repo = world.github.repos.get(REPO);
    const check = () => pilot.check(world.app.db.read().integrations.find((i) => i.id === integ.id));

    // Claude is still working: nothing.
    world.github.pushBranch(REPO, BRANCH, ['feat: Oral-B client'], [{ filename: 'src/oralb.js', status: 'added', additions: 10, deletions: 0 }]);
    const claudeRun = world.github.addRun(REPO, { path: '.github/workflows/claude.yml', status: 'in_progress', conclusion: null });
    const before = world.github.calls;
    assert.equal(await check(), 'claude-working');
    assert.equal(world.github.calls - before, 1, 'light check: only the last run of Claude is read');

    // Claude has finished: the pull request is opened, then its CI is started.
    claudeRun.status = 'completed';
    claudeRun.conclusion = 'success';
    assert.equal(await check(), 'pr-opened');
    const pr = repo.pulls.find((p) => p.head.ref === BRANCH);
    assert.ok(pr && pr.state === 'open');
    assert.equal(await check(), 'ci-requested');
    assert.ok(repo.dispatches.some((d) => d.workflow === 'ci.yml' && d.ref === BRANCH));

    // Failed CI: Claude is asked to fix it, once for this commit.
    const firstSha = repo.refs[BRANCH];
    world.github.addRun(REPO, {
      path: '.github/workflows/ci.yml',
      head_sha: firstSha,
      conclusion: 'failure',
      jobs: [{ name: 'test (22)', conclusion: 'failure', steps: [{ name: 'npm test', conclusion: 'failure' }] }],
    });
    assert.equal(await check(), 'fix-asked');
    assert.match(repo.comments.at(-1).body, /^@claude La CI échoue sur la pull request #\d+ .*test \(22\) → npm test/);
    assert.equal(repo.comments.at(-1).on, pr.number, 'on the pull request: Claude fixes its branch, starts no new one');
    assert.equal(await check(), 'ci-failed', 'not asked twice for the same commit');

    // Branches left by earlier runs of Claude: one with nothing in it, one with work never proposed.
    repo.refs['claude/issue-1-20260101-1100'] = repo.refs.main;
    world.github.pushBranch(REPO, 'claude/issue-1-20260101-1000', ['wip: other idea'], []);

    // Fixed: green CI on the new commit, merged, then published.
    world.github.pushBranch(REPO, BRANCH, ['feat: Oral-B client', 'fix: tests'], []);
    pr.head.sha = repo.refs[BRANCH];
    world.github.addRun(REPO, { path: '.github/workflows/ci.yml', head_sha: repo.refs[BRANCH], conclusion: 'success' });
    assert.equal(await check(), 'merged');
    assert.equal(pr.state, 'closed');
    assert.ok(pr.merged_at);
    // After the merge: the merged branch and the empty one are deleted, the work never proposed is kept.
    assert.ok(!(BRANCH in repo.refs), 'merged branch deleted');
    assert.ok(!('claude/issue-1-20260101-1100' in repo.refs), 'empty branch deleted');
    assert.ok('claude/issue-1-20260101-1000' in repo.refs, 'work never merged: kept');
    assert.ok('main' in repo.refs);
    const published = await world.settlePublish(integ.id);
    assert.equal(published.publish.status, 'warning', JSON.stringify(published.publish.stepList.map((s) => [s.id, s.status])));
    assert.equal(published.release.version, '1.1.0');
    // The « sorties » message follows.
    const topic = () => world.forum.posts.filter((p) => p.topic_id === 10385);
    const end = Date.now() + 3000;
    while (!topic().some((p) => /est sortie en v1\.1\.0/.test(p.raw)) && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    assert.ok(topic().some((p) => /^\*\*Oral-B\*\* est sortie en v1\.1\.0 \(réservée au \[n° \d+\]/.test(p.raw)));
    assert.equal(await pilot.check(world.app.db.read().integrations.find((i) => i.id === integ.id)), 'already-published');

  } finally {
    await world.close();
  }
});

test('Dependabot: green pull requests merged, the others left alone; « publish » mode does not merge', async () => {
  const world = await startWorld();
  try {
    const integ = await launched(world);
    const repo = world.github.repos.get(REPO);
    const green = world.github.addPull(REPO, { title: 'Bump actions/setup-node from 6 to 7', branch: 'dependabot/setup-node', checks: ['success', 'success', 'skipped'] });
    const red = world.github.addPull(REPO, { title: 'Bump x', branch: 'dependabot/x', checks: ['success', 'failure'] });
    const running = world.github.addPull(REPO, { title: 'Bump y', branch: 'dependabot/y', checks: ['running'] });
    const human = world.github.addPull(REPO, { title: 'My change', author: 'bob', branch: 'bob/change' });

    await world.call('PUT', 'settings', { autoPublish: 'publish' });
    await world.app.autopilot.checkAll();
    assert.equal(green.state, 'open', 'publish mode: no automatic merge');

    await world.call('PUT', 'settings', { autoPublish: 'merge' });
    const merged = await world.app.autopilot.mergeDependabot(world.app.db.read().integrations.find((i) => i.id === integ.id));
    assert.deepEqual(merged, [green.number]);
    assert.equal(green.state, 'closed');
    assert.deepEqual([red.state, running.state, human.state], ['open', 'open', 'open']);
    assert.ok(Object.keys(world.github.filesOf(repo)).includes(`merged-${green.number}.txt`), 'merged on main');

    assert.equal((await world.call('PUT', 'settings', { autoPublish: 'always' })).status, 400);

    // A pass: Dependabot's pull requests are found with the search; a repository
    // without any is not read (no call to its pull requests).
    await world.call('PUT', 'settings', { autoPublish: 'merge' });
    world.github.addRepo('alice/gladys-quiet', { 'README.md': '# quiet\n' });
    await world.app.db.update((s) => {
      s.integrations.push({ ...s.integrations.find((i) => i.id === integ.id), id: 'quiet', repoName: 'gladys-quiet', release: { version: '1.0.0', at: new Date().toISOString() } });
    });
    const pathsBefore = world.github.requests.length;
    await world.app.autopilot.checkAll();
    const read = world.github.requests.slice(pathsBefore).map((r) => r.path);
    assert.ok(read.includes('/search/issues'), 'one search');
    assert.ok(!read.some((p) => p.startsWith('/repos/alice/gladys-quiet/pulls')), 'no pull request of Dependabot: not read');
    assert.ok(read.some((p) => p === `/repos/${REPO}/pulls`), 'pull requests of Dependabot: read');
  } finally {
    await world.close();
  }
});

test('Dependabot: never merged on another account’s repository imported « en collaboration »', async () => {
  const world = await startWorld();
  try {
    const integ = await launched(world);
    await world.call('PUT', 'settings', { autoPublish: 'merge' });
    const base = world.app.db.read().integrations.find((i) => i.id === integ.id);
    const imported = { at: new Date().toISOString(), by: 'admin' };
    world.github.addRepo('bob/gladys-shared', { 'README.md': '# shared\n' });
    world.github.addRepo('alice/gladys-mine', { 'README.md': '# mine\n' });
    const theirs = world.github.addPull('bob/gladys-shared', { title: 'Bump z', branch: 'dependabot/z', checks: ['success'] });
    const mine = world.github.addPull('alice/gladys-mine', { title: 'Bump w', branch: 'dependabot/w', checks: ['success'] });
    await world.app.db.update((s) => {
      s.integrations.push({ ...base, id: 'shared', owner: 'bob', repoName: 'gladys-shared', imported, release: { version: '1.0.0', at: imported.at } });
      s.integrations.push({ ...base, id: 'mine', repoName: 'gladys-mine', imported, release: { version: '1.0.0', at: imported.at } });
    });

    const pathsBefore = world.github.requests.length;
    await world.app.autopilot.checkAll();
    const read = world.github.requests.slice(pathsBefore).map((r) => r.path);
    assert.equal(theirs.state, 'open', 'another account’s repository: left to its owner');
    assert.ok(!read.some((p) => p.startsWith('/repos/bob/gladys-shared/pulls')), 'not even read');
    assert.equal(mine.state, 'closed', 'imported, under the target account: merged');
  } finally {
    await world.close();
  }
});

test('Claude stopped by the turn limit: resumed automatically (3 times at most), never merged unfinished', async () => {
  const world = await startWorld();
  try {
    const integ = await launched(world);
    const repo = world.github.repos.get(REPO);
    const pilot = world.app.autopilot;
    const check = () => pilot.check(world.app.db.read().integrations.find((i) => i.id === integ.id));
    world.github.pushBranch(REPO, BRANCH, ['feat: start'], []);
    const stopped = () =>
      world.github.addRun(REPO, {
        path: '.github/workflows/claude.yml',
        conclusion: 'failure',
        jobs: [{ name: 'claude', conclusion: 'failure', log: 'Error: Execution failed: Reached maximum number of turns (40)\n' }],
      });

    stopped();
    assert.equal(await check(), 'claude-resumed');
    assert.match(repo.comments.at(-1).body, /^@claude Reprends le travail là où tu t’es arrêté \(la dernière exécution a atteint la limite de 40 tours\)/);
    assert.equal(repo.pulls.length, 0, 'no pull request for unfinished work');
    assert.equal(await check(), 'claude-resume-sent', 'once per stopped run');

    stopped();
    assert.equal(await check(), 'claude-resumed');
    stopped();
    assert.equal(await check(), 'claude-resumed');
    stopped();
    assert.equal(await check(), 'claude-stopped', `${3} resumes at most`);
    assert.equal(repo.pulls.length, 0);
    // The Développement tab shows why nothing is merged.
    await pilot.checkAll();
    assert.equal(world.app.db.read().integrations.find((i) => i.id === integ.id).autopilot.last.outcome, 'claude-stopped');

    // The development page says why.
    const snap = await world.app.monitor.poll(integ.id);
    assert.equal(snap.alerts[0].kind, 'max-turns');
    assert.match(snap.alerts[0].message, /limite de 40 tours/);

    // « Relancer Claude » (Mes intégrations or Développement): « Claude arrêté » goes away at once.
    const comments = repo.comments.length;
    const retry = await world.call('POST', `launches/${integ.id}/dev/retry`);
    assert.equal(retry.status, 200, JSON.stringify(retry.body));
    assert.equal(repo.comments.length, comments + 1);
    assert.match(repo.comments.at(-1).body, /^@claude Reprends le travail/);
    const listed = (await world.call('GET', 'launches')).body.find((i) => i.id === integ.id);
    assert.equal(listed.autopilot.last.outcome, 'claude-resume-sent');
  } finally {
    await world.close();
  }
});

test('Claude stopped by the subscription limit: waits for the reset, and « Abonnements Claude » says when', async () => {
  const world = await startWorld();
  try {
    const integ = await launched(world);
    const repo = world.github.repos.get(REPO);
    world.github.pushBranch(REPO, BRANCH, ['feat: start'], []);
    const reset = Math.floor(Date.now() / 1000) + 3600;
    world.github.addRun(REPO, {
      path: '.github/workflows/claude.yml',
      conclusion: 'failure',
      jobs: [{ name: 'claude', conclusion: 'failure', log: `Claude AI usage limit reached|${reset}\n` }],
    });
    const comments = repo.comments.length;
    await world.app.autopilot.checkAll();
    const saved = world.app.db.read().integrations.find((i) => i.id === integ.id).autopilot;
    assert.equal(saved.last.outcome, 'claude-limit');
    assert.equal(saved.limitResetAt, new Date(reset * 1000).toISOString());
    assert.equal(repo.comments.length, comments, 'not resumed before the reset');

    const { claude } = (await world.call('GET', 'quota')).body;
    assert.equal(claude.length, 1);
    assert.deepEqual([claude[0].limited.count, claude[0].limited.resetAt], [1, saved.limitResetAt]);
  } finally {
    await world.close();
  }
});

test('an old error of the automatic end (rate limit…) is forgotten once a later pass goes through', async () => {
  const world = await startWorld();
  try {
    const integ = await launched(world);
    // Published, nothing asked to Claude: only Dependabot's pull requests are looked at.
    await world.app.db.update((state) => {
      const target = state.integrations.find((i) => i.id === integ.id);
      target.release = { version: '1.2.0', at: new Date().toISOString() };
      target.autopilot = { last: { at: new Date().toISOString(), outcome: 'error', message: "Limite d'appels GitHub atteinte, réessayez après 19:57:50." } };
    });
    await world.call('PUT', 'settings', { autoPublish: 'merge' });
    await world.app.autopilot.checkAll();
    const after = world.app.db.read().integrations.find((i) => i.id === integ.id);
    assert.equal(after.autopilot.last, undefined, 'the banner of the Développement tab is gone');

    // Still failing: the error stays (it is true). The search fails too: every repository is read.
    world.github.deny['GET /search/issues'] = 'metadata=read';
    world.github.deny[`GET /repos/${REPO}/pulls`] = 'pull_requests=read';
    await world.app.autopilot.checkAll();
    const failing = world.app.db.read().integrations.find((i) => i.id === integ.id);
    assert.equal(failing.autopilot.last.outcome, 'error');
  } finally {
    await world.close();
  }
});

test('publish mode: Claude’s pull request is opened by the app once Claude has finished, never merged', async () => {
  const world = await startWorld();
  try {
    const integ = await launched(world);
    await world.call('PUT', 'settings', { autoPublish: 'publish' });
    const repo = world.github.repos.get(REPO);
    const check = () => world.app.autopilot.check(world.app.db.read().integrations.find((i) => i.id === integ.id));

    world.github.pushBranch(REPO, BRANCH, ['feat: Oral-B client'], [{ filename: 'src/oralb.js', status: 'added', additions: 10, deletions: 0 }]);
    const claudeRun = world.github.addRun(REPO, { path: '.github/workflows/claude.yml', status: 'in_progress', conclusion: null });
    assert.equal(await check(), 'wait-merge', 'Claude still working: no pull request');
    assert.equal(repo.pulls.filter((p) => p.head.ref === BRANCH).length, 0);

    claudeRun.status = 'completed';
    claudeRun.conclusion = 'success';
    assert.equal(await check(), 'pr-opened');
    const pr = repo.pulls.find((p) => p.head.ref === BRANCH);
    assert.ok(pr && pr.state === 'open');
    assert.equal(await check(), 'wait-merge');
    assert.equal(pr.state, 'open', 'never merged in publish mode');
  } finally {
    await world.close();
  }
});
