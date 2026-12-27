// Bugs found by reading launch, publication and the forum again.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimNames, claimsFor, extractClaims } from '../src/sources/forum-topic.js';
import { fetchServiceStatus } from '../src/sources/services.js';
import { changelogNotes, releaseBatchMessage } from '../src/launch/texts.js';
import { startFake } from './fakes/server.js';
import { FORM, startWorld } from './world.js';

const REPO = 'alice/gladys-oral-b';
const claimsIn = (cooked) => extractClaims([{ postNumber: 5, username: 'bob', createdAt: null, cooked }], { forumUrl: 'f', topicId: 1 });
const takes = (text, name) => claimsFor(claimsIn(`<p>${text}</p>`), [name, `gladys-${name.toLowerCase()}`]).length > 0;

test('« Je prends la Freebox », « … l’intégration Netatmo », « … pour commencer »: claims too', () => {
  for (const [text, name] of [
    ['Je prends la Freebox', 'Freebox'],
    ['Je prends le Roborock', 'Roborock'],
    ['Je prends l\'intégration Netatmo', 'Netatmo'],
    ['Je prends l’intégration Netatmo', 'Netatmo'],
    ['Je travaille sur l\'intégration de Netatmo', 'Netatmo'],
    ['Je m\'occupe de l\'intégration Tuya', 'Tuya'],
    ['Je prends aussi Netatmo', 'Netatmo'],
    ['Je prends donc Netatmo', 'Netatmo'],
    ['Je prends Netatmo pour commencer', 'Netatmo'],
    ['Je prends Netatmo ce week-end', 'Netatmo'],
    ['Je prends La Poste', 'La Poste'],
    ['I’ll take Wemo', 'Wemo'],
    ['I\'ll take Wemo', 'Wemo'],
  ]) assert.ok(takes(text, name), text);
  assert.equal(takes('Je prends la Philips Hue Sync Box', 'Philips Hue'), false, 'still another one');
  assert.deepEqual(claimNames('le cloud'), ['le cloud', 'cloud']);
  assert.equal(takes('Je prends le cloud', 'WD My Cloud'), false, 'a generic word still takes nothing');
});

test('« Je prends : » with blank lines between the items', () => {
  const claims = claimsIn('<p>Je prends :</p>\n<ul>\n<li>\n<p><strong>Ring</strong> : sonnettes</p>\n</li>\n<li>\n<p>Velux</p>\n</li>\n</ul>');
  assert.deepEqual(claims.map((c) => c.names[0]).sort(), ['Ring', 'Velux']);
});

test('release notes: a bullet wrapped on several lines is kept whole', () => {
  const text = '## [1.1.0] - 2026-12-01\n\n### Added\n\n- First feature, with a long\n  explanation (see [docs](https://x.y/z)).\n    - detail\n- Second one\n\nA paragraph.\n\n## [1.0.0]\n\n- Old\n';
  assert.deepEqual(changelogNotes(text, '1.1.0'), ['First feature, with a long explanation (see docs).', 'Second one']);
});

test('« sorties » message: « réservées au n° … » only when all of them were', () => {
  const item = (name, announced) => ({
    displayName: name, owner: 'alice', repoName: `gladys-${name.toLowerCase()}`, description: { fr: name }, links: {},
    release: { version: '1.0.0' }, forum: announced ? { announced: { postNumber: 550, url: 'https://f/550' } } : {},
  });
  assert.doesNotMatch(releaseBatchMessage([item('A', true), item('B', false)]), /550/);
  assert.match(releaseBatchMessage([item('A', true), item('B', true)]), /réservées au \[n° 550\]/);
});

test('a planned maintenance is not an incident', async () => {
  const summary = {
    components: [{ name: 'Actions', status: 'under_maintenance' }],
    incidents: [],
    scheduled_maintenances: [{ name: 'Upgrade', status: 'in_progress', components: [{ name: 'Actions' }] }],
  };
  const page = await startFake(() => ({ body: summary }));
  try {
    const maintenance = await fetchServiceStatus(page.url, [/^Actions$/], { timeoutMs: 2000 });
    assert.equal(maintenance.level, 'under_maintenance');
    assert.deepEqual(maintenance.incidents.map((i) => i.name), ['Upgrade']);
    assert.equal('level' in maintenance.incidents[0], false);
    summary.incidents.push({ name: 'Down', status: 'investigating', components: [{ name: 'Actions' }] });
    assert.equal((await fetchServiceStatus(page.url, [/^Actions$/], { timeoutMs: 2000 })).level, 'incident');
  } finally {
    await page.close();
  }
});

test('work merged while the release is built can be published next', async () => {
  const world = await startWorld();
  try {
    world.ghcr.public.add(REPO);
    const { body } = await world.call('POST', 'launches', { ...FORM, simulate: false });
    await world.settle(body.id);
    world.github.commitTo(REPO, 'main', { 'src/a.js': '1' }, 'Work (#2)');
    const dispatch = world.github.onDispatch;
    let merged = false;
    world.github.onDispatch = (full, workflow, input) => {
      dispatch(full, workflow, input);
      if (workflow === 'release.yml' && !merged) {
        merged = true;
        world.github.commitTo(REPO, 'main', { 'src/fix.js': '2' }, 'Fix (#3)');
      }
    };
    await world.call('POST', `launches/${body.id}/publish`);
    const first = await world.settlePublish(body.id);
    assert.equal(first.release.version, '1.1.0');
    await world.call('POST', `launches/${body.id}/publish`);
    const second = await world.settlePublish(body.id);
    assert.equal(second.release.version, '1.2.0', second.publish.stepList[0].message);
    // Nothing new since: still refused.
    await world.call('POST', `launches/${body.id}/publish`);
    const third = await world.settlePublish(body.id);
    assert.equal(third.publish.stepList[0].status, 'error');
    assert.match(third.publish.stepList[0].message, /Rien de nouveau/);
  } finally {
    await world.close();
  }
});

test('« Lancer maintenant » twice: the batch runs once, one launch at a time', async () => {
  const world = await startWorld();
  try {
    const { body } = await world.call('POST', 'batches', { ideaKeys: ['idea:28', 'idea:29'], simulate: false, startAt: new Date(Date.now() + 3600_000).toISOString() });
    assert.equal(body.status, 'scheduled');
    // Several callers that all read « scheduled » before any of them writes.
    const started = await Promise.all([1, 2, 3].map(() => world.app.startDueBatches(Date.now() + 7200_000)));
    assert.equal(started.flat().length, 1, 'only one of them starts it');
    for (const id of body.ids ?? body.launches.map((l) => l.id)) await world.settle(id);
  } finally {
    await world.close();
  }
});

test('answer of the personalization push lost: the demo code still cannot be published', async () => {
  const world = await startWorld();
  try {
    world.ghcr.public.add(REPO);
    const { body } = await world.call('POST', 'launches', { ...FORM, simulate: false });
    const launch = await world.settle(body.id);
    const commit = launch.stepList.find((s) => s.id === 'customize').data.commit;
    // What the lost answer leaves: the commit pushed, the step in error without its commit.
    await world.app.db.update((s) => {
      s.integrations.find((i) => i.id === body.id).steps.customize = { status: 'error', message: 'réseau' };
    });
    await world.call('POST', `launches/${body.id}/steps/customize/retry`);
    const again = (await world.settle(body.id)).stepList.find((s) => s.id === 'customize');
    assert.equal(again.data?.commit, commit);
    await world.call('POST', `launches/${body.id}/publish`);
    const published = await world.settlePublish(body.id);
    assert.match(published.publish.stepList[0].message, /Rien n’a encore été développé/);
  } finally {
    await world.close();
  }
});
