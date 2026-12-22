// End of a batch (one alert), publication cut by a restart (goes on by itself, nothing
// asked twice on GitHub), merge of Claude's pull request by the integration's own mode.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../src/app.js';
import { Db } from '../src/db.js';
import { emptySteps } from '../src/launch/runner.js';
import { FORM, startWorld } from './world.js';

const REPO = 'alice/gladys-oral-b';
const REAL = { ...FORM, simulate: false };
const IDEAS = ['idea:28', 'idea:29'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pubStep = (launch, id) => launch.publish.stepList.find((s) => s.id === id);

/** Runs `fn(world)` in a world closed at the end. */
async function inWorld(options, fn) {
  const world = await startWorld(options);
  try {
    await fn(world);
  } finally {
    await world.oldApp?.();
    await world.close();
  }
}

async function until(check, what, timeoutMs = 10_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`never: ${what}`);
    await sleep(10);
  }
}

// --- alert at the end of a batch --------------------------------------------------------

/** What the app asks to send: [{ key, alert, to }]. */
function recordAlerts(app) {
  const sent = [];
  app.alerts.notify = async (key, alert, options) => void sent.push({ key, alert, ...options });
  return sent;
}

const ended = (world, id) => until(() => world.app.db.state.batches.find((b) => b.id === id)?.status === 'done', 'batch done');

test('end of a batch: one alert with what succeeded and what is in error, not again after a restart', async () => {
  const received = [];
  const hook = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    received.push(JSON.parse(text));
    res.end();
  });
  await new Promise((r) => hook.listen(0, '127.0.0.1', r));
  try {
    await inWorld({}, async (world) => {
      await world.call('PUT', 'settings', { alertUrl: `http://127.0.0.1:${hook.address().port}/x`, alertFormat: 'json' });
      world.github.deny['PUT /repos/alice/gladys-meteo-truc/topics'] = 'administration=write';
      const { body } = await world.call('POST', 'batches', { ideaKeys: IDEAS, simulate: false });
      const failing = body.launches[1];
      // The second launch stops on an error, whatever the step.
      const start = world.app.runner.start.bind(world.app.runner);
      world.app.runner.start = async (id, ...rest) => {
        await start(id, ...rest);
        if (id === failing.id) await world.app.db.update((s) => { s.integrations.find((i) => i.id === id).steps['create-repo'].status = 'error'; });
      };
      await until(() => received.length, 'alert');
      assert.equal(received[0].title, 'Lot de lancements terminé');
      assert.equal(received[0].message, `1 lancement réussi\n1 lancement en erreur : ${failing.displayName}`);
      // The end of the batch is said, then the app restarts in the middle of it again.
      await world.app.db.update((s) => { s.batches[0].status = 'running'; });
      await world.app.resumeBatches();
      await ended(world, body.id);
      await sleep(50);
      assert.equal(received.length, 1);
    });
  } finally {
    hook.close();
  }
});

test('end of a batch: page of the batch, launches in warning are successes; nothing for a simulated or cancelled one', () =>
  inWorld({ forumAnnounce: 'auto' }, async (world) => {
    const sent = recordAlerts(world.app);
    const simulated = await world.call('POST', 'batches', { ideaKeys: IDEAS, simulate: true });
    await ended(world, simulated.body.id);
    const planned = await world.call('POST', 'batches', { ideaKeys: IDEAS, simulate: false, startAt: new Date(Date.now() + 3600_000).toISOString() });
    assert.equal((await world.call('POST', `batches/${planned.body.id}/cancel`)).status, 200);
    await world.app.startDueBatches(Date.now() + 7200_000);
    await sleep(50);
    assert.deepEqual(sent, []);

    const { body } = await world.call('POST', 'batches', { ideaKeys: IDEAS, simulate: false });
    await until(() => sent.length, 'alert');
    assert.ok(world.app.db.state.integrations.some((i) => world.app.runner.summary(i).status === 'warning'), 'one at least in warning');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].key, `batch:${body.id}`);
    assert.equal(sent[0].alert.message, '2 lancements réussis');
    assert.equal(sent[0].alert.page, `#/lot/${body.id}`);
    assert.equal(sent[0].to, undefined, 'accounts off: the only person');
  }));

test('end of a batch: a failing alert does not break it', () =>
  inWorld({}, async (world) => {
    let asked = 0;
    world.app.alerts.notify = async () => {
      asked += 1;
      throw new Error('no');
    };
    const { body } = await world.call('POST', 'batches', { ideaKeys: IDEAS, simulate: false });
    await until(() => asked, 'alert');
    await sleep(20);
    assert.equal((await world.call('GET', `batches/${body.id}`)).body.status, 'done');
  }));

test('end of a batch: told to the person who launched it, to the administrators once that account is disabled', () =>
  inWorld({ env: { NO_PASSWORD: 'false', APP_USER: 'boss', APP_PASSWORD: 'correct horse battery' } }, async ({ app }) => {
    const bob = await app.auth.createUser({ username: 'bob', password: 'another long passphrase', role: 'member' });
    const sent = recordAlerts(app);
    const steps = Object.fromEntries(Object.keys(emptySteps()).map((k) => [k, { status: 'done' }]));
    const finish = async (id, launchedBy) => {
      await app.db.update((s) => {
        s.integrations.push({ id: `i-${id}`, displayName: id, owner: 'a', repoName: `gladys-${id}`, launchedBy: { id: bob.id }, steps });
        s.batches.push({ id, status: 'running', simulate: false, ids: [`i-${id}`], ...(launchedBy && { launchedBy }) });
      });
      await app.resumeBatches();
      await until(() => sent.some((a) => a.key === `batch:${id}`), 'alert');
      return sent.at(-1).to;
    };
    assert.deepEqual(await finish('one', { id: bob.id }), [bob.id]);
    assert.deepEqual(await finish('two', null), [bob.id], 'older batch: the one of its integrations');
    await app.auth.updateRoleOrStatus(bob.id, { disabled: true }, app.auth.findByName('boss'), { ip: '10.0.0.9' });
    assert.equal(await finish('three', { id: bob.id }), undefined);
  }));

// --- publication cut by a restart ---------------------------------------------------------

/** A real launch, some development merged on main, its image public. */
async function developed(world) {
  const { body } = await world.call('POST', 'launches', REAL);
  await world.settle(body.id);
  world.github.commitTo(REPO, 'main', { 'src/work.js': 'export {}\n' }, 'Work');
  world.ghcr.public.add(REPO);
  return body.id;
}

/** Stops the app of `world` as it is (nothing saved any more) and starts one on the same data, like index.js. */
async function restart(world, { wait = true } = {}) {
  const old = world.app;
  const update = old.db.update;
  old.db.update = () => Promise.reject(Object.assign(new Error('stopped'), { status: 400 }));
  world.oldApp = async () => {
    await until(() => !old.publisher.active.size, 'old app stopped');
    old.db.update = update;
  };
  const db = await new Db(old.config.dataDir).load();
  const app = createApp({ config: old.config, db });
  await app.auth.init();
  const stopOld = world.oldApp;
  world.oldApp = async () => {
    await until(() => !app.publisher.active.size, 'publication over');
    await stopOld();
  };
  const resumed = await app.resumePublications(await app.publisher.recover());
  const id = db.state.integrations[0].id;
  if (wait) await until(() => !app.publisher.active.size, 'publication over');
  return { app, db, id, resumed, view: () => app.runner.view(app.runner.find(id)) };
}

/** The app that was stopped gives up its wait soon after. */
const SHORT = { env: { RELEASE_TIMEOUT_MINUTES: '0.03', STORE_CHECK_TIMEOUT_MINUTES: '0.03' } };

const dispatches = (world, workflow) => world.github.repos.get(REPO).dispatches.filter((d) => d.workflow === workflow).length;

/** Publishes until `workflow` is asked, its run listed later only: returns what lists it. */
async function cutAfterAsking(world, workflow) {
  const id = await developed(world);
  const run = world.github.onDispatch;
  let list = null;
  world.github.onDispatch = (full, name, body) => {
    if (name !== workflow || list) return run(full, name, body);
    list = () => run(full, name, body);
    return undefined;
  };
  await world.call('POST', `launches/${id}/publish`);
  await until(() => list, `${workflow} asked`);
  return { id, list: () => list() };
}

test('restart after the release was asked, its run not known yet: followed, exactly one release', () =>
  inWorld(SHORT, async (world) => {
    const { list } = await cutAfterAsking(world, 'release.yml');
    const next = await restart(world, { wait: false });
    assert.deepEqual(next.resumed, [next.id]);
    await sleep(30);
    list(); // GitHub lists the run only now
    await until(() => !next.app.publisher.active.size, 'publication over');
    const done = next.view();
    assert.equal(pubStep(done, 'pub-release').status, 'done', pubStep(done, 'pub-release').message);
    assert.equal(pubStep(done, 'pub-topic').status, 'done', 'the next steps too');
    assert.equal(done.release.version, world.github.lastReleaseVersion);
    assert.equal(dispatches(world, 'release.yml'), 1);
    assert.match(pubStep(done, 'pub-release').log[0].message, /Reprise automatique/);
  }));

test('restart after the release was asked, never listed: left in error, « Relancer » asks again', () =>
  inWorld(SHORT, async (world) => {
    await cutAfterAsking(world, 'release.yml');
    const next = await restart(world);
    const step = pubStep(next.view(), 'pub-release');
    assert.equal(step.status, 'error');
    assert.match(step.message, /introuvable sur GitHub/);
    assert.equal(dispatches(world, 'release.yml'), 1);
    await next.app.publisher.retry(next.id, 'pub-release');
    assert.equal(pubStep(next.view(), 'pub-release').status, 'done');
    assert.equal(dispatches(world, 'release.yml'), 2);
  }));

test('restart during a release that then failed: said, neither asked nor run again by itself', () =>
  inWorld(SHORT, async (world) => {
    world.github.release = { conclusion: 'failure', bump: 'minor', failBeforeBump: true };
    const { list } = await cutAfterAsking(world, 'release.yml');
    list();
    const next = await restart(world);
    assert.equal(pubStep(next.view(), 'pub-release').status, 'error');
    assert.match(pubStep(next.view(), 'pub-release').message, /La release a échoué/);
    assert.equal(dispatches(world, 'release.yml'), 1);
    assert.ok(!world.github.requests.some((r) => /rerun-failed-jobs$/.test(r.path)));
  }));

test('restart after the store check was asked: followed, exactly one check, then the release', () =>
  inWorld(SHORT, async (world) => {
    const { list } = await cutAfterAsking(world, 'store-check.yml');
    const next = await restart(world, { wait: false });
    await sleep(30);
    list();
    await until(() => !next.app.publisher.active.size, 'publication over');
    assert.equal(pubStep(next.view(), 'pub-release').status, 'done');
    assert.deepEqual([dispatches(world, 'store-check.yml'), dispatches(world, 'release.yml')], [1, 1]);
  }));

test('a publication resumes twice at most, never under DRY_RUN, nor from a state of another day', () =>
  inWorld(SHORT, async (world) => {
    const { list } = await cutAfterAsking(world, 'release.yml');
    list();
    const next = await restart(world);
    assert.equal(next.db.state.integrations[0].publishAttempt.autoResumes, 1);
    const cutAgain = () => next.db.update((s) => Object.assign(s.integrations[0].publishSteps['pub-topic'], { status: 'running', startedAt: new Date().toISOString() }));
    const resume = async (app = next.app) => {
      const resumed = await app.resumePublications(await app.publisher.recover());
      await until(() => !app.publisher.active.size, 'publication over');
      return resumed.length;
    };
    const topic = () => next.db.state.integrations[0].publishSteps['pub-topic'];

    await cutAgain();
    assert.equal(await resume(createApp({ config: { ...world.app.config, dryRun: true }, db: next.db })), 0);
    assert.equal(topic().status, 'error');
    await cutAgain();
    await next.db.update((s) => { s.integrations[0].publishSteps['pub-topic'].startedAt = new Date(Date.now() - 24 * 3600_000).toISOString(); });
    assert.equal(await resume(), 0);

    await cutAgain();
    assert.equal(await resume(), 1);
    assert.equal(topic().status, 'done');
    await cutAgain();
    assert.equal(await resume(), 0, 'third time: « Relancer »');
    assert.equal(topic().status, 'error');
    // A new publication may be resumed again.
    world.github.commitTo(REPO, 'main', { 'src/more.js': 'export {}\n' }, 'More');
    await next.app.publisher.reset(next.id, { publishAttempt: { startedAt: new Date().toISOString(), previous: null, knownRuns: [] } });
    await cutAgain();
    await next.db.update((s) => { for (const k of ['pub-ready', 'pub-store-check', 'pub-release', 'pub-image']) s.integrations[0].publishSteps[k].status = 'done'; });
    assert.equal(await resume(), 1);
  }));

test('recover() alone runs nothing (restored backup)', () =>
  inWorld({}, async (world) => {
    const id = await developed(world);
    await world.app.publisher.reset(id, { publishAttempt: { startedAt: new Date().toISOString() } });
    await world.app.publisher.patchStep(id, 'pub-ready', { status: 'running', startedAt: new Date().toISOString() });
    const before = world.github.requests.length;
    assert.deepEqual((await world.app.publisher.recover()).map((c) => [c.id, c.step]), [[id, 'pub-ready']]);
    await sleep(50);
    assert.equal(world.app.publisher.active.size, 0);
    assert.equal(world.github.requests.length, before);
    assert.equal(pubStep((await world.call('GET', `launches/${id}`)).body, 'pub-ready').status, 'error');
  }));

// --- mode of the integration ---------------------------------------------------------------

for (const [own, setting, merged] of [['publish', 'merge', false], ['merge', 'off', true]]) {
  test(`« Publier »: Claude’s pull request with the integration in « ${own} » and the setting in « ${setting} »`, () =>
    inWorld({}, async (world) => {
      const id = await developed(world);
      const pull = world.github.addPull(REPO, { title: 'Work', author: 'alice', branch: 'claude/issue-1' });
      await world.app.db.update((s) => {
        s.settings.autoPublish = setting;
        s.integrations[0].autoPublish = own;
      });
      await world.call('POST', `launches/${id}/publish`);
      const done = await world.settlePublish(id);
      assert.equal(pull.state, merged ? 'closed' : 'open');
      assert.equal(pubStep(done, 'pub-ready').status, merged ? 'done' : 'error');
    }));
}
