import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autofillFromIdea, genericDescriptions, shorten } from '../src/launch/autofill.js';
import { validateLaunch } from '../src/launch/validate.js';
import { startWorld } from './world.js';

test('every form field is filled from the tracker idea, and valid', () => {
  const idea = {
    key: 'idea:9',
    name: 'Météo Truc',
    description: 'Weather forecasts, rain radar and alerts from the Truc national weather service, for any city.',
    docUrl: 'https://www.home-assistant.io/integrations/truc/',
    access: 'Cloud',
    categories: ['environment', 'energy'],
  };
  const filled = autofillFromIdea(idea);
  assert.equal(filled.repoName, 'gladys-meteo-truc');
  assert.equal(filled.description.en, 'Weather forecasts, rain radar and alerts from the Truc national weather service, for any city.');
  assert.equal(filled.description.fr, 'Intégration Météo Truc pour Gladys Assistant.');
  assert.deepEqual(filled.keywords, [], 'no keywords: Gladys 5.1.0 stays enough');
  assert.match(filled.spec, /Reproduire dans Gladys l'intégration Home Assistant « Météo Truc »/);
  assert.match(filled.spec, /home-assistant\.io\/integrations\/truc/);
  const valid = validateLaunch({ ...filled });
  assert.equal(valid.autoFilled, true);

  // Without description nor category, still valid.
  const bare = validateLaunch(autofillFromIdea({ key: 'idea:1', name: 'X1', categories: [] }));
  assert.deepEqual(bare.categories, ['services']);
  assert.equal(bare.description.en, 'X1 integration for Gladys Assistant.');
  for (const text of Object.values(genericDescriptions('A'.repeat(200)))) assert.ok(text.length <= 100);
  assert.equal(shorten('a '.repeat(80), 20).length <= 20, true);
});

test('one click launches from the dashboard idea', async () => {
  const world = await startWorld();
  try {
    await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-x-0123456789abcdefABCDEF' });
    const { status, body } = await world.call('POST', 'launches/quick', { ideaKey: 'idea:28' });
    assert.equal(status, 200, JSON.stringify(body));
    const done = await world.settle(body.id);
    assert.equal(done.status, 'done');
    const repo = world.github.repos.get('alice/gladys-oral-b');
    const manifest = JSON.parse(world.github.filesOf(repo)['gladys-assistant-integration.json']);
    assert.equal(manifest.name, 'Oral-B');
    assert.equal(manifest.description.en, 'Brosses à dents');
    assert.equal(manifest.description.de, 'Oral-B-Integration für Gladys Assistant.');
    assert.deepEqual(manifest.categories, ['services']);
    assert.equal(manifest.keywords, undefined);
    assert.equal(manifest.gladys_version, '>=5.1.0');
    assert.match(repo.issues[0].body, /- \[ \] Descriptions fr, de et es rédigées dans le manifeste/);
    assert.match(world.github.filesOf(repo)['CLAUDE.md'], /Reproduire dans Gladys l'intégration Home Assistant « Oral-B »/);

    // Already launched (reserved): no second one-click launch.
    const again = await world.call('POST', 'launches/quick', { ideaKey: 'idea:28' });
    assert.equal(again.status, 409);
    assert.match(again.body.error, /n’est plus libre/);
    assert.equal((await world.call('POST', 'launches/quick', { ideaKey: 'idea:nope' })).status, 404);
  } finally {
    await world.close();
  }
});

test('the name for Gladys fits the 30 characters of the store', async () => {
  const { storeName } = await import('../src/launch/autofill.js');
  assert.equal(storeName('Navitia (réseaux de transport français)'), 'Navitia');
  assert.equal(storeName('Oral-B'), 'Oral-B');
  assert.equal(storeName('Météo-France Vigilance - alertes officielles'), 'Météo-France Vigilance');
  const long = storeName('Un nom vraiment beaucoup trop long pour le store');
  assert.ok(long.length <= 30 && long.length >= 2, long);
  assert.equal(autofillFromIdea({ key: 'idea:1', name: 'Navitia (réseaux de transport français)', categories: [] }).displayName, 'Navitia');
  assert.equal((() => {
    try { validateLaunch({ ...autofillFromIdea({ key: 'idea:1', name: 'X', categories: [] }), displayName: 'A'.repeat(31) }); return 'ok'; } catch (err) { return err.details.displayName; }
  })(), 'De 2 à 30 caractères (règle du store Gladys).');
});

test('an idea of your own, not in the tracker: empty form, launched like the others', async () => {
  const world = await startWorld();
  try {
    const prefill = await world.call('GET', 'prefill?idea=');
    assert.equal(prefill.status, 200);
    assert.equal(prefill.body.idea, null);
    assert.equal(prefill.body.displayName, '');
    assert.deepEqual(prefill.body.categories, []);

    const form = {
      displayName: 'Ma Box Perso',
      repoName: 'gladys-ma-box-perso',
      description: {
        fr: 'Pilote ma box perso depuis Gladys.',
        en: 'Controls my own box from Gladys.',
        de: 'Steuert meine eigene Box aus Gladys.',
        es: 'Controla mi propia caja desde Gladys.',
      },
      categories: ['services'],
      spec: 'Lire l’état de la box par son API locale.',
    };
    const { status, body } = await world.call('POST', 'launches', { ...form, simulate: true });
    assert.equal(status, 200, JSON.stringify(body));
    const done = await world.settle(body.id);
    assert.equal(done.status, 'done');
    assert.equal(done.ideaKey ?? null, null);
  } finally {
    await world.close();
  }
});

test('right before a launch, a tracker copy of more than a minute is read again', async () => {
  const world = await startWorld();
  try {
    await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-x-0123456789abcdefABCDEF' });
    assert.equal((await world.call('GET', 'dashboard')).status, 200); // tracker read and kept (15 min)
    // Meanwhile, someone else took Oral-B (idea 28) and the tracker says it.
    world.tracker.content['integrations-gladys.csv'] += 'Oral-B,bob,https://github.com/bob/gladys-oral-b,,En cours (dépôt GitHub),device,0.1.0,2026-12-01,2026-12-01,28 Oral-B,,\n';
    // The copy is two minutes old: still valid for the dashboard, too old for a launch.
    const kept = world.app.cache.peek('tracker');
    world.app.cache.put('tracker', kept.value, Date.now() - 2 * 60_000);
    const { status, body } = await world.call('POST', 'launches/quick', { ideaKey: 'idea:28' });
    assert.equal(status, 409, JSON.stringify(body));
    assert.match(body.error, /n’est plus libre/);
    assert.equal(world.github.repos.has('alice/gladys-oral-b'), false, 'nothing created');
  } finally {
    await world.close();
  }
});
