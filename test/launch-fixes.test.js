// Launches, publications and announcements when something goes wrong half way: a refusal of
// GitHub, two things at once, an answer that comes late.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { checkName } from '../src/launch/checks.js';
import { Runner, emptySteps } from '../src/launch/runner.js';
import { validateLaunch } from '../src/launch/validate.js';
import { createPost } from '../src/sources/forum.js';
import { buildBoard } from '../src/sources/tracker.js';
import { startFake } from './fakes/server.js';
import { FORM, startWorld } from './world.js';

const REPO = 'alice/gladys-oral-b';
const REAL = { ...FORM, simulate: false };
const OTHER = { ...REAL, ideaKey: null, displayName: 'Zzfoo', repoName: 'gladys-zzfoo' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stepOf = (launch, id) => launch.stepList.find((s) => s.id === id);
const pubStep = (launch, id) => launch.publish.stepList.find((s) => s.id === id);

/** Runs `fn(world)` in a world closed at the end. */
async function inWorld(options, fn) {
  const world = await startWorld(options);
  try {
    await fn(world);
  } finally {
    await world.close();
  }
}

/** A real launch, some development merged on main, its image public. */
async function developed(world, form = REAL) {
  const { body } = await world.call('POST', 'launches', form);
  await world.settle(body.id);
  const repo = `alice/${form.repoName}`;
  world.github.commitTo(repo, 'main', { 'src/work.js': 'export {}\n' }, 'Work');
  world.ghcr.public.add(repo);
  return body.id;
}

/** A server in front of a fake one: `delay(method, path)` ms before each request goes through. */
async function startSlow(target, delay) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    await sleep(delay(req.method, req.url));
    const { host, connection, 'content-length': length, ...headers } = req.headers;
    const reply = await fetch(`${target()}${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    const body = Buffer.from(await reply.arrayBuffer());
    res.writeHead(reply.status, { 'content-type': reply.headers.get('content-type') ?? 'application/json' });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      return new Promise((r) => server.close(r));
    },
  };
}

test('a pull request from a fork is never merged as Claude’s, whatever its branch name', () =>
  inWorld({}, async (world) => {
    const id = await developed(world);
    const pull = world.github.addPull(REPO, { title: 'Evil', author: 'mallory', branch: 'claude/evil', fork: 'mallory/gladys-oral-b' });
    await world.call('POST', `launches/${id}/publish`);
    const done = await world.settlePublish(id);
    assert.equal(pull.state, 'open');
    assert.equal(pubStep(done, 'pub-ready').status, 'error');
    assert.match(pubStep(done, 'pub-ready').message, /n’est pas fusionnée/);
  }));

test('Claude’s pull request is merged at the commit whose checks were read', () =>
  inWorld({}, async (world) => {
    const id = await developed(world);
    const pull = world.github.addPull(REPO, { title: 'Work', author: 'alice', branch: 'claude/issue-1' });
    await world.call('POST', `launches/${id}/publish`);
    await world.settlePublish(id);
    const merge = world.github.requests.find((r) => r.method === 'PUT' && /\/merge$/.test(r.path));
    assert.equal(merge.body.sha, pull.head.sha);
  }));

test('DRY_RUN turned on after real launches: nothing is run again on GitHub', () =>
  inWorld({ env: { DRY_RUN: 'true' } }, async (world) => {
    const { body } = await world.call('POST', 'launches', FORM);
    await world.settle(body.id);
    await world.call('POST', 'batches', { ideaKeys: ['idea:28', 'idea:30'], simulate: true });
    await world.app.db.update((s) => {
      const [first] = s.integrations;
      Object.assign(first, { simulate: false, repoCreated: true });
      const steps = Object.fromEntries(Object.keys(first.steps).map((k) => [k, { status: 'todo', message: '', log: [] }]));
      s.integrations.push({ ...structuredClone(first), id: 'planned', repoName: 'gladys-zzfoo', displayName: 'Zzfoo', ideaKey: null, repoCreated: false, steps });
      s.batches.push({ id: 'b-running', status: 'running', simulate: false, ids: ['planned'], createdAt: '2026-01-01' });
      s.batches.push({ id: 'b-planned', status: 'scheduled', simulate: false, startAt: '2026-01-01T00:00:00Z', ids: ['planned'], createdAt: '2026-01-01' });
    });
    const before = world.writes().length;
    for (const path of [`launches/${body.id}/steps/labels/retry`, `launches/${body.id}/publish/pub-topic/retry`, 'batches/b-planned/start']) {
      const refused = await world.call('POST', path);
      assert.equal(refused.status, 409, path);
      assert.match(refused.body.error, /DRY_RUN/, path);
    }
    await world.app.resumeBatches();
    await sleep(100);
    assert.equal(world.writes().length, before);
    assert.equal(world.app.db.state.batches.find((b) => b.id === 'b-planned').status, 'scheduled', 'kept for later');
  }));

for (const [mode, isTemplate, call] of [
  ['template', true, 'POST /repos/GladysAssistant/integration-template-js/generate'],
  ['copy', false, 'POST /user/repos'],
]) {
  test(`creation refused by GitHub (${mode}): a repository made by hand since is not taken over`, () =>
    inWorld({ github: { isTemplate } }, async (world) => {
      world.github.deny[call] = 'administration=write';
      const { body } = await world.call('POST', 'launches', REAL);
      await world.settle(body.id);
      delete world.github.deny[call];
      world.github.addRepo(REPO, { 'README.md': 'my own work\n' });
      await world.call('POST', `launches/${body.id}/steps/create-repo/retry`);
      const again = await world.settle(body.id);
      assert.match(stepOf(again, 'create-repo').message, /existe déjà \(pas créé par ce lancement\)/);
      assert.equal(world.github.fileAt(REPO, 'README.md'), 'my own work\n');
    }));
}

test('a launch removed while its « Je prends » is posted: no crash, nothing launched', async () => {
  let world;
  const slow = await startSlow(() => world.forum.url, (method, path) => (method === 'POST' && path === '/posts.json' ? 300 : 0));
  const lost = [];
  const onLost = (err) => lost.push(err.message);
  process.on('unhandledRejection', onLost);
  world = await startWorld({ forumAnnounce: 'auto', env: { FORUM_URL: slow.url } });
  try {
    await world.connectForum();
    const launch = world.call('POST', 'launches', REAL);
    while (!world.app.db.state.integrations.length) await sleep(10);
    assert.equal((await world.call('DELETE', `launches/${world.app.db.state.integrations[0].id}`)).status, 200);
    assert.equal((await launch).status, 404);
    await sleep(50);
    assert.deepEqual(lost, []);
    assert.equal(world.github.repos.has(REPO), false);
  } finally {
    process.off('unhandledRejection', onLost);
    await world.close();
    await slow.close();
  }
});

test('a launch started again while its removal asks GitHub: kept', async () => {
  let world;
  let wait = 0;
  const slow = await startSlow(() => world.github.url, (method, path) => (path === `/repos/${REPO}` ? wait : 0));
  world = await startWorld({ env: { GITHUB_API_URL: slow.url } });
  try {
    const id = await developed(world);
    wait = 150;
    const removal = world.call('DELETE', `launches/${id}`);
    await sleep(50);
    assert.equal((await world.call('POST', `launches/${id}/steps/create-repo/retry`)).status, 200);
    assert.equal((await removal).status, 409);
    assert.equal((await world.settle(id)).id, id);
  } finally {
    await world.close();
    await slow.close();
  }
});

test('two publications ending together, or two clicks: each integration is announced once', async () => {
  let world;
  let wait = 0;
  const slow = await startSlow(() => world.forum.url, (method, path) => (method === 'POST' && path === '/posts.json' ? wait : 0));
  world = await startWorld({ forumAnnounce: 'auto', env: { FORUM_URL: slow.url } });
  try {
    await world.connectForum();
    const ids = [await developed(world), await developed(world, OTHER)];
    const posted = world.forum.posts.length;
    wait = 400;
    for (const id of ids) {
      await world.call('POST', `launches/${id}/publish`);
      await world.settlePublish(id);
    }
    const announced = () => world.app.db.state.integrations.every((i) => i.forum?.released);
    for (let i = 0; i < 40 && !announced(); i += 1) await sleep(50);
    const messages = world.forum.posts.slice(posted).map((p) => p.raw);
    for (const name of ['**Oral-B**', '**Zzfoo**']) assert.equal(messages.filter((m) => m.includes(name)).length, 1, `${name}: ${messages.join('\n=====\n')}`);

    await world.app.db.update((s) => {
      for (const integ of s.integrations) delete integ.forum.released;
    });
    const count = world.forum.posts.length;
    const send = () => world.call('POST', 'forum/batch', { kind: 'release', ids, raw: 'Elles sont sorties.' });
    const answers = await Promise.all([send(), send()]);
    assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409]);
    assert.equal(world.forum.posts.length, count + 1);
  } finally {
    await world.close();
    await slow.close();
  }
});

test('an update whose publication stopped is not announced; it is once published', () =>
  inWorld({ forumAnnounce: 'auto' }, async (world) => {
    await world.connectForum();
    const id = await developed(world);
    await world.call('POST', `launches/${id}/publish`);
    await world.settlePublish(id);
    for (let i = 0; i < 40 && !world.app.db.state.integrations[0].forum.released; i += 1) await sleep(25);
    const count = world.forum.posts.length;

    world.github.commitTo(REPO, 'main', { 'src/more.js': 'export {}\n' }, 'More');
    world.ghcr.public.clear();
    await world.call('POST', `launches/${id}/publish`);
    assert.equal(pubStep(await world.settlePublish(id), 'pub-image').status, 'error');
    await sleep(100);
    assert.equal(world.forum.posts.length, count);

    world.ghcr.public.add(REPO);
    await world.call('POST', `launches/${id}/publish/pub-image/retry`);
    await world.settlePublish(id);
    for (let i = 0; i < 40 && world.forum.posts.length === count; i += 1) await sleep(25);
    assert.match(world.forum.posts.at(-1).raw, /mise à jour en v1\.2\.0/);
  }));

test('« Relancer » on an early warning runs the failed step again, never passes over it', () =>
  inWorld({}, async (world) => {
    world.github.deny[`POST /repos/${REPO}/git/trees`] = 'workflows=write';
    const { body } = await world.call('POST', 'launches', REAL);
    await world.settle(body.id);
    await world.call('POST', `launches/${body.id}/steps/check-name/retry`);
    const stopped = await world.settle(body.id);
    assert.equal(stepOf(stopped, 'customize').status, 'error');
    assert.equal(stepOf(stopped, 'issue').status, 'todo', 'nothing after the failed step');
    assert.equal(world.github.repos.get(REPO).issues.length, 0);

    delete world.github.deny[`POST /repos/${REPO}/git/trees`];
    await world.call('POST', `launches/${body.id}/steps/check-name/retry`);
    assert.equal((await world.settle(body.id)).status, 'done');
  }));

test('GitHub unavailable for a moment while a workflow runs: the publication goes on', () =>
  inWorld({}, async (world) => {
    const id = await developed(world);
    let lost = 0;
    world.github.loseAnswer = (method, path) => method === 'GET' && /release\.yml\/runs$/.test(path) && lost++ < 2;
    await world.call('POST', `launches/${id}/publish`);
    const done = await world.settlePublish(id);
    const release = pubStep(done, 'pub-release');
    assert.equal(release.status, 'done', release.message);
    assert.equal(release.log.filter((l) => /nouvel essai/.test(l.message)).length, 1, 'said once');
  }));

for (const button of ['publish/pub-store-check/retry', 'publish']) {
  test(`store check run again (${button}): the failed run is not taken for the new one`, () =>
    inWorld({}, async (world) => {
      const id = await developed(world);
      world.github.storeCheck = { conclusion: 'failure', log: 'x [error] bad\n' };
      await world.call('POST', `launches/${id}/publish`);
      assert.equal(pubStep(await world.settlePublish(id), 'pub-store-check').status, 'error');
      // Fixed; GitHub lists the new run a little after it was asked.
      world.github.storeCheck = { conclusion: 'success', log: '' };
      const start = world.github.onDispatch;
      world.github.onDispatch = (...args) => void setTimeout(() => start(...args), 100);
      await world.call('POST', `launches/${id}/${button}`);
      const done = await world.settlePublish(id);
      assert.equal(pubStep(done, 'pub-store-check').status, 'done', pubStep(done, 'pub-store-check').message);
    }));
}

test('Claude’s secret refused: the issue is created without calling Claude, and says so', () =>
  inWorld({}, async (world) => {
    await world.app.db.update((s) => {
      s.secrets.claudeToken = 'sk-ant-oat01-test';
    });
    world.github.deny[`GET /repos/${REPO}/actions/secrets/public-key`] = 'secrets=write';
    const { body } = await world.call('POST', 'launches', REAL);
    const done = await world.settle(body.id);
    assert.equal(stepOf(done, 'claude-secret').status, 'warning');
    assert.equal(stepOf(done, 'issue').status, 'warning');
    assert.match(stepOf(done, 'issue').message, /sans appeler Claude/);
    const [issue] = world.github.repos.get(REPO).issues;
    assert.doesNotMatch(issue.body, /@claude/);
    assert.equal(done.issueNumber, issue.number);
  }));

test('repository names that no Docker image can have are refused in the form', () => {
  for (const repoName of ['gladys-', 'gladys-foo.', 'gladys-foo_', 'gladys-foo-', 'gladys-a..b', 'gladys-a.-b']) {
    assert.throws(() => validateLaunch({ ...FORM, repoName }), (err) => /image Docker/.test(err.details.repoName), repoName);
  }
  for (const repoName of ['gladys-oral-b', 'gladys-Foo_bar.v2', 'gladys-a--b', 'Gladys-X']) assert.equal(validateLaunch({ ...FORM, repoName }).repoName, repoName);
});

test('an update not indexed yet: the store step says it still shows the older version', () =>
  inWorld({}, async (world) => {
    const id = await developed(world);
    world.store.integrations = [{ store_slug: REPO, repo_url: `https://github.com/${REPO}`, manifest: { name: 'Oral-B', version: '1.0.0' } }];
    await world.call('POST', `launches/${id}/publish`);
    const step = pubStep(await world.settlePublish(id), 'pub-indexer');
    assert.equal(step.status, 'warning');
    assert.match(step.message, /montre encore la version 1\.0\.0 : l’indexeur n’a pas encore vu la 1\.1\.0/);
  }));

test('a forum post held for a moderator has no number, and no broken link', async () => {
  const forum = await startFake(() => ({ body: { success: true, action: 'enqueued', pending_count: 1 } }));
  try {
    const post = await createPost({ forumUrl: forum.url, httpTimeoutMs: 5000 }, { key: 'k', clientId: 'c' }, { topicId: 10385, raw: 'Je prends X' });
    assert.deepEqual(post, { postNumber: null, url: `${forum.url}/t/10385`, queued: true });
  } finally {
    await forum.close();
  }
});

test('name check: an integration linked to an idea of another name is found by its Gladys name', async () => {
  const idea = { key: 'idea:1', id: '1', name: 'Météo-France', bucket: 'exists', status: 'Publiée (store)', categories: [] };
  const linked = { key: 'gladys:x', name: 'Vigilance Orages', status: 'Publiée (store)', bucket: 'exists', repo: 'bob/gladys-mf', haRef: '1' };
  const board = buildBoard({ ideas: [idea], integrations: [linked] });
  const report = await checkName(
    { displayName: 'Vigilance Orages', repoName: 'gladys-vigilance-orages', owner: 'alice' },
    { board: async () => board, storeIndex: async () => [], forumSearch: async () => [], github: { exists: async () => false } },
  );
  assert.equal(report.checks.find((c) => c.source === 'tracker').ok, false);
});

test('updates in batch: a person without a forum account does not hold back the others', () =>
  inWorld({ forumAnnounce: 'auto', env: { NO_PASSWORD: 'true' } }, async (world) => {
    await world.connectForum();
    const ids = [await developed(world), await developed(world, OTHER)];
    const at = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
    await world.app.db.update((s) => {
      s.updateBatches = [{ id: 'u1', ids, at: at(10) }];
      s.integrations.forEach((integ, i) => {
        integ.updateBatchId = 'u1';
        integ.release = { version: '1.1.0', at: at(5) };
        integ.forum = { ...integ.forum, releaseQueuedAt: at(4) };
        if (i === 0) integ.launchedBy = { id: 'someone', username: 'someone', virtual: false }; // no forum account
      });
    });
    const count = world.forum.posts.length;
    await world.app.featuresLoop.tick();
    for (let i = 0; i < 40 && world.forum.posts.length === count; i += 1) await sleep(25);
    assert.equal(world.forum.posts.length, count + 1);
    assert.match(world.forum.posts.at(-1).raw, /Zzfoo/);
  }));

test('the reference repository is read once per launch', () =>
  inWorld({}, async (world) => {
    world.github.addRepo('bob/gladys-ref', { '.github/workflows/ci.yml': 'name: CI\non:\n  push:\njobs: {}\n', 'gladys-assistant-integration.json': '{}' });
    const { body } = await world.call('POST', 'launches', { ...FORM, referenceRepo: 'bob/gladys-ref' });
    const done = await world.settle(body.id);
    assert.equal(done.status === 'done' || done.status === 'warning', true);
    assert.equal(world.github.requests.filter((r) => r.path === '/repos/bob/gladys-ref/labels').length, 1);
  }));

test('the work of a step and its result are saved in one write', async () => {
  let writes = 0;
  const steps = [{ id: 'one', title: 'Une', run: async (ctx) => { ctx.integ.links = { repo: 'url' }; } }];
  const db = {
    state: { integrations: [{ id: 'i1', steps: emptySteps(steps) }] },
    read: () => structuredClone(db.state),
    update: async (fn) => {
      writes += 1;
      await fn(db.state);
    },
  };
  await new Runner({ db, hub: { publish() {} }, steps, context: async (integ) => ({ integ }) }).start('i1');
  const [integ] = db.state.integrations;
  assert.deepEqual([integ.links, integ.steps.one.status, writes], [{ repo: 'url' }, 'done', 2]); // started, then finished
});
