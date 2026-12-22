import { GitHub } from '../src/github.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { manifestFeatures, untranslated } from '../src/live/features.js';
import { ISSUE_CHECKLIST, claudeMdWithFeatures, featuresRequestText, sdkRules, securityText } from '../src/launch/texts.js';
import { FORM, startWorld } from './world.js';

const REPO = 'alice/gladys-oral-b';
const TEMPLATE_MANIFEST = readFileSync(new URL('./fixtures/template/gladys-assistant-integration.json', import.meta.url), 'utf8');
const OLD_RULE =
  "- Retirer le code d'exemple du modèle qui ne sert pas à cette intégration (appareils de démonstration, `src/weather.js`, scènes et widgets d'exemple), avec ses entrées du manifeste, ses tests et sa documentation.\n";

const ALL = (text) => ({ en: text, fr: text, de: text, es: text });

/** Every multi-language text of the manifest in en, fr, de and es. */
function translated(value) {
  if (Array.isArray(value)) return value.map(translated);
  if (!value || typeof value !== 'object') return value;
  if (typeof value.en === 'string' && Object.values(value).every((v) => typeof v === 'string')) return { ...ALL(value.en), ...value };
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, translated(v)]));
}

function withFeatures(manifestText, { triggers = [], actions = [], widgets = [], translate = false }) {
  const manifest = translate ? translated(JSON.parse(manifestText)) : JSON.parse(manifestText);
  manifest.scene_triggers = triggers.map((key) => ({ key, label: ALL(key) }));
  manifest.scene_actions = actions.map((key) => ({ key, label: ALL(key) }));
  manifest.widgets = widgets.map((key) => ({ key, label: ALL(key) }));
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

test('Claude must write scene triggers, scene actions and widgets, not only delete the demo ones', () => {
  const rules = sdkRules('^0.16.1');
  assert.doesNotMatch(rules, /scènes et widgets d'exemple/);
  assert.match(rules, /Déclencheurs, actions de scène et widgets \(obligatoire\)/);
  assert.match(rules, /\*\*remplacer\*\*/);
  assert.doesNotMatch(rules, /\n\n\n/, 'Prettier-clean');
  for (const word of ['scene_triggers', 'scene_actions', 'widgets']) {
    assert.ok(ISSUE_CHECKLIST.some((item) => item.includes(`\`${word}\``)), word);
  }
});

test('every new repository gets the manifest rules and its own SECURITY.md', () => {
  const rules = sdkRules('^0.16.1');
  for (const word of ['`transports`', '`countries`', '`de`', '`es`', '`SECURITY.md`']) assert.ok(rules.includes(word), word);
  assert.ok(ISSUE_CHECKLIST.some((item) => item.includes('`countries`')));
  const security = securityText({ displayName: 'Oral-B', repoUrl: 'https://github.com/alice/gladys-oral-b' });
  assert.match(security, /latest release of the Oral-B integration/);
  assert.match(security, /\(https:\/\/github.com\/alice\/gladys-oral-b\/security\)/);
  assert.doesNotMatch(security, /\n\n\n/);
});

test('the manifest tells which triggers, scene actions and widgets are missing', () => {
  const demo = manifestFeatures(TEMPLATE_MANIFEST);
  assert.deepEqual(demo.missing, ['scene_triggers', 'scene_actions', 'widgets', 'translations'], 'demo entries do not count');
  assert.equal(demo.demo, true);
  assert.ok(demo.translations.count > 0, 'the template is in en and fr only');
  assert.deepEqual(demo.transports, ['local', 'cloud']);
  assert.deepEqual(demo.countries, []);
  const none = manifestFeatures(withFeatures(TEMPLATE_MANIFEST, { translate: true }));
  assert.deepEqual(none.missing, ['scene_triggers', 'scene_actions', 'widgets']);
  assert.equal(none.demo, false);
  const some = manifestFeatures(
    withFeatures(TEMPLATE_MANIFEST, { triggers: ['brushing_done', 'motion_detected'], widgets: ['brush'], translate: true }),
  );
  assert.deepEqual(some.missing, ['scene_actions']);
  assert.deepEqual(some.scene_triggers, { count: 1, keys: ['brushing_done'], demo: 1 });
  assert.equal(manifestFeatures('not json'), null);
  assert.deepEqual(untranslated({ description: { en: 'a', fr: 'b' }, config_schema: [{ key: 'x', label: ALL('x') }, { label: { en: 'y', de: 'y' } }] }), [
    'description',
    'config_schema[1].label',
  ]);
  assert.equal(manifestFeatures('[]'), null);
});

test('calendar and AI integrations have no scene triggers, scene actions or widgets to ask for', () => {
  for (const type of ['calendar', 'ai']) {
    const manifest = JSON.parse(withFeatures(TEMPLATE_MANIFEST, { translate: true }));
    manifest.type = type;
    const f = manifestFeatures(JSON.stringify(manifest));
    assert.equal(f.applies, false, type);
    assert.equal(f.type, type);
    assert.deepEqual(f.missing, [], type);
    assert.equal(f.scene_triggers, undefined);
  }
  const device = manifestFeatures(TEMPLATE_MANIFEST);
  assert.equal(device.applies, true);
  assert.equal(device.type, 'device');
});

test('CLAUDE.md of an older repository gets the new rules, once', () => {
  const old = `# CLAUDE.md\n\n## Objectif\n\nRègles :\n\n${OLD_RULE}\nImage de couverture (obligatoire) :\n`;
  const next = claudeMdWithFeatures(old);
  assert.doesNotMatch(next, /scènes et widgets d'exemple/);
  assert.match(next, /`src\/weather.js`\), avec ses entrées du manifeste, ses tests et sa documentation\.\n\nDéclencheurs, actions de scène et widgets \(obligatoire\) :/);
  assert.match(next, /\n\nImage de couverture/);
  assert.match(next, /widgets \(obligatoire\) :\n\n[\s\S]*\n\nManifeste : transports, pays et langues \(obligatoire\) :\n\n- `transports`[\s\S]*\n\nImage de couverture/);
  assert.doesNotMatch(next, /\n\n\n/);
  assert.equal(claudeMdWithFeatures(next), null);
  assert.match(claudeMdWithFeatures('# CLAUDE.md\n\nAutre chose.\n'), /Autre chose\.\n\nDéclencheurs, actions de scène et widgets/);
});

test('calendar and AI integrations are told not to write scene triggers, scene actions or widgets', () => {
  const rules = sdkRules('^0.16.1');
  assert.match(rules, /widgets \(obligatoire\) :\n\n- Sauf pour une intégration de type `calendar` ou `ai`/);
  for (const word of ['scene_triggers', 'scene_actions', 'widgets']) {
    assert.ok(ISSUE_CHECKLIST.some((item) => item.includes(`\`${word}\``) && item.includes('sauf type `calendar` ou `ai`')), word);
  }
  // CLAUDE.md written before the exception: it is added, once.
  const before = sdkRules('^0.16.1').replace(/- Sauf pour une intégration de type `calendar`.*\n/, '');
  assert.doesNotMatch(before, /Sauf pour une intégration/);
  const next = claudeMdWithFeatures(`# CLAUDE.md\n\n${before}`);
  assert.match(next, /widgets \(obligatoire\) :\n\n- Sauf pour une intégration de type `calendar` ou `ai`[^\n]*\n- Pour les autres types que `device`[^\n]*\n- Le modèle/);
  assert.equal(claudeMdWithFeatures(next), null);
});

test('other types than device (communication…): scenes and widgets are optional, never missing', () => {
  for (const type of ['communication', 'weather', 'provider', 'tts']) {
    const manifest = JSON.parse(withFeatures(TEMPLATE_MANIFEST, { translate: true }));
    manifest.type = type;
    manifest.scene_triggers = [];
    manifest.scene_actions = [];
    manifest.widgets = [];
    const f = manifestFeatures(JSON.stringify(manifest));
    assert.equal(f.required, false, type);
    assert.deepEqual(f.missing, [], type);
  }
  const device = JSON.parse(withFeatures(TEMPLATE_MANIFEST, { translate: true }));
  device.widgets = [];
  assert.ok(manifestFeatures(JSON.stringify(device)).missing.includes('widgets'), 'still required for a device');
  // CLAUDE.md written before: the rule is added, once.
  const before = sdkRules('^0.16.1').replace(/- Pour les autres types que `device`.*\n/, '');
  const next = claudeMdWithFeatures(`# CLAUDE.md\n\n${before}`);
  assert.match(next, /- Sauf pour une intégration de type `calendar`[^\n]*\n- Pour les autres types que `device`/);
  assert.equal(claudeMdWithFeatures(next), null);
});

test('the message to Claude names only what is missing', () => {
  const text = featuresRequestText(['scene_triggers', 'widgets']);
  assert.match(text, /^@claude Il manque à cette intégration : déclencheurs de scène et widgets\./);
  assert.match(text, /nouvelle branche/);
  assert.ok(text.length < 5000);
  assert.match(featuresRequestText(['scene_triggers', 'scene_actions', 'widgets']), /déclencheurs de scène, actions de scène et widgets\./);
  const langs = featuresRequestText(['widgets', 'translations']);
  assert.match(langs, /widgets et traductions allemand \(de\) et espagnol \(es\)\./);
  assert.match(langs, /`countries`/);
  assert.match(langs, /`transports`/);
  assert.ok(langs.length < 5000);
});

async function launched(world) {
  await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-x-0123456789abcdefABCDEF' });
  const { body } = await world.call('POST', 'launches', { ...FORM, simulate: false });
  await world.settle(body.id);
  return body.id;
}

test('« Mes intégrations » lists what each repository lacks and asks Claude to add it', async () => {
  const world = await startWorld();
  try {
    const id = await launched(world);
    const gh = world.github;
    // A repository launched with the old rules: demo entries removed, nothing in their place.
    const manifest = gh.fileAt(REPO, 'gladys-assistant-integration.json');
    gh.commitTo(REPO, 'main', {
      'gladys-assistant-integration.json': withFeatures(manifest, {}),
      'CLAUDE.md': `# CLAUDE.md\n\n## Objectif\n\n${OLD_RULE}`,
    });

    const list = (await world.call('GET', 'features')).body;
    assert.deepEqual(list[id].missing, ['scene_triggers', 'scene_actions', 'widgets', 'translations']);
    assert.equal(list[id].where, 'main');
    assert.equal(list[id].request, null);

    // First development not published yet: Claude already works on them, no second request.
    const early = await world.call('POST', `launches/${id}/features/request`);
    assert.equal(early.status, 409);
    assert.match(early.body.error, /Premier développement/);
    assert.equal((await world.call('POST', 'features/queue', { ids: [id] })).status, 409);
    await world.app.db.update((s) => {
      s.integrations.find((i) => i.id === id).release = { version: '1.0.0', at: '2026-11-01T10:00:00Z' };
    });

    const asked = await world.call('POST', `launches/${id}/features/request`);
    assert.equal(asked.status, 200, JSON.stringify(asked.body));
    assert.equal(asked.body.claudeMd, 'CLAUDE.md mis à jour');
    assert.match(gh.fileAt(REPO, 'CLAUDE.md'), /Déclencheurs, actions de scène et widgets \(obligatoire\)/);
    assert.doesNotMatch(gh.fileAt(REPO, 'CLAUDE.md'), /scènes et widgets d'exemple/);
    assert.match(gh.repos.get(REPO).comments.at(-1).body, /^@claude Il manque à cette intégration : déclencheurs de scène, actions de scène, widgets et traductions/);
    assert.ok((await world.call('GET', 'features')).body[id].request.at, 'the request is remembered');

    // Claude's pull request adds them: read from its branch, nothing left to ask.
    const branch = 'claude/issue-1-features';
    gh.commitTo(REPO, branch, {
      'gladys-assistant-integration.json': withFeatures(manifest, {
        triggers: ['brushing_done'],
        actions: ['refresh'],
        widgets: ['brush'],
        translate: true,
      }),
    });
    gh.repos.get(REPO).pulls.push({
      number: 9, state: 'open', head: { ref: branch, repo: { full_name: REPO } }, base: { ref: 'main' }, html_url: `https://github.com/${REPO}/pull/9`,
    });
    const after = (await world.call('GET', 'features?force=1')).body[id];
    assert.deepEqual(after.missing, []);
    assert.equal(after.where, 'pr');
    assert.equal(after.pr.number, 9);
    assert.equal((await world.call('POST', `launches/${id}/features/request`)).status, 409, 'nothing missing');
  } finally {
    await world.close();
  }
});

test('simulations are not read on GitHub', async () => {
  const world = await startWorld();
  try {
    const { body } = await world.call('POST', 'launches', { ...FORM, simulate: true });
    await world.settle(body.id);
    assert.deepEqual((await world.call('GET', 'features')).body, {});
    assert.equal((await world.call('POST', `launches/${body.id}/features/request`)).status, 409);
  } finally {
    await world.close();
  }
});

test('published integration: Claude’s branch without pull request is read, then « Terminer » opens, merges and publishes', async () => {
  const world = await startWorld();
  world.ghcr.public.add(REPO);
  try {
    const id = await launched(world);
    const gh = world.github;
    const repo = gh.repos.get(REPO);
    const manifest = gh.fileAt(REPO, 'gladys-assistant-integration.json');
    gh.commitTo(REPO, 'main', { 'gladys-assistant-integration.json': withFeatures(manifest, {}) });
    // First version: published.
    assert.equal((await world.call('POST', `launches/${id}/publish`)).status, 200);
    const first = await world.settlePublish(id);
    assert.ok(first.release?.version, JSON.stringify(first.publish));

    // An old merged pull request of Claude (first version) is not taken for the new work.
    repo.pulls.push({
      number: 50, state: 'closed', merged_at: '2026-01-01T00:00:00Z', head: { ref: 'claude/issue-1-20260101-0000', sha: 'old', repo: { full_name: REPO } },
      base: { ref: 'main' }, html_url: `https://github.com/${REPO}/pull/50`,
    });
    assert.equal((await world.call('POST', `launches/${id}/features/request`)).status, 200);
    assert.equal((await world.call('POST', `launches/${id}/features/finish`)).body.outcome, 'nothing');

    // Claude pushed its branch without opening the pull request.
    const branch = 'claude/issue-1-20261129-0313';
    gh.pushBranch(REPO, branch, ['feat: triggers, widgets'], []);
    gh.commitTo(REPO, branch, {
      'gladys-assistant-integration.json': withFeatures(manifest, { triggers: ['alarm'], actions: ['arm'], widgets: ['panel'], translate: true }),
    });
    const list = (await world.call('GET', 'features?force=1')).body[id];
    assert.equal(list.where, 'branch');
    assert.equal(list.branch, branch);
    assert.deepEqual(list.missing, []);
    assert.equal(list.request.pending, true);

    // Automatic end of development (every 5 minutes), at the pace of the follow-up
    // after « Terminer » (10 minutes): nothing just after the click above…
    await world.app.autopilot.checkAll();
    assert.equal(world.app.db.read().integrations.find((i) => i.id === id).featuresFinish.last.outcome, 'nothing');
    // …the pull request is opened once 10 minutes are past.
    await world.app.db.update((s) => {
      s.integrations.find((i) => i.id === id).featuresFinish.last.at = new Date(Date.now() - 11 * 60_000).toISOString();
    });
    await world.app.autopilot.checkAll();
    assert.equal(world.app.db.read().integrations.find((i) => i.id === id).featuresFinish.last.outcome, 'pr-opened');
    // « Terminer » (button): CI, merge, new version.
    const pr = repo.pulls.find((p) => p.head.ref === branch);
    assert.ok(pr && pr.state === 'open');
    assert.equal((await world.call('POST', `launches/${id}/features/finish`)).body.outcome, 'ci-requested');
    gh.addRun(REPO, { path: '.github/workflows/ci.yml', head_sha: pr.head.sha, conclusion: 'success' });
    assert.equal((await world.call('POST', `launches/${id}/features/finish`)).body.outcome, 'merged');
    assert.ok(pr.merged_at);
    assert.ok(!(branch in repo.refs), 'merged branch of Claude deleted after the merge');
    const second = await world.settlePublish(id);
    assert.notEqual(second.release.version, first.release.version);
    const after = (await world.call('GET', 'features?force=1')).body[id];
    assert.equal(after.request.pending, false);
    assert.equal((await world.call('POST', `launches/${id}/features/finish`)).body.outcome, 'already-published');
  } finally {
    await world.close();
  }
});

test('published integration: no second request while Claude works; Claude stopped by the turn limit is resumed, not merged', async () => {
  const world = await startWorld();
  world.ghcr.public.add(REPO);
  try {
    const id = await launched(world);
    const gh = world.github;
    const repo = gh.repos.get(REPO);
    const manifest = gh.fileAt(REPO, 'gladys-assistant-integration.json');
    gh.commitTo(REPO, 'main', { 'gladys-assistant-integration.json': withFeatures(manifest, {}) });
    assert.equal((await world.call('POST', `launches/${id}/publish`)).status, 200);
    assert.ok((await world.settlePublish(id)).release?.version);

    // Claude is working: the request waits (a second run would use the same subscription).
    const working = gh.addRun(REPO, { path: '.github/workflows/claude.yml', status: 'in_progress', conclusion: null });
    const refused = await world.call('POST', `launches/${id}/features/request`);
    assert.equal(refused.status, 409);
    assert.match(refused.body.error ?? refused.body.message ?? '', /Claude travaille déjà/);
    working.status = 'completed';
    working.conclusion = 'success';
    assert.equal((await world.call('POST', `launches/${id}/features/request`)).status, 200);

    // Stopped by the turn limit after the request: asked to go on, once per run, 3 times at most.
    gh.pushBranch(REPO, 'claude/issue-1-20261129-0400', ['feat: start'], []);
    const stopped = () =>
      gh.addRun(REPO, {
        path: '.github/workflows/claude.yml',
        conclusion: 'failure',
        created_at: '2099-01-01T00:00:00Z',
        jobs: [{ name: 'claude', conclusion: 'failure', log: 'Error: Reached maximum number of turns (100)\n' }],
      });
    const finish = async () => (await world.call('POST', `launches/${id}/features/finish`)).body.outcome;
    stopped();
    assert.equal(await finish(), 'claude-resumed');
    assert.match(repo.comments.at(-1).body, /^@claude Reprends le travail/);
    const issue = world.app.db.read().integrations.find((i) => i.id === id).issueNumber;
    assert.equal(repo.comments.at(-1).on, issue, 'no pull request yet: on the tracking issue');
    assert.equal(await finish(), 'claude-working', 'once per stopped run');
    stopped();
    assert.equal(await finish(), 'claude-resumed');
    stopped();
    assert.equal(await finish(), 'claude-resumed');
    stopped();
    assert.equal(await finish(), 'claude-stopped');
    assert.ok(!repo.pulls.some((p) => p.head.ref === 'claude/issue-1-20261129-0400'), 'no pull request for unfinished work');
  } finally {
    await world.close();
  }
});

/** A launched, published integration whose manifest lacks everything. */
async function publishedBare(world, form = FORM) {
  const { body } = await world.call('POST', 'launches', { ...form, simulate: false });
  const done = await world.settle(body.id);
  assert.equal(done.status, 'done', JSON.stringify(done.stepList?.filter((s) => s.status === 'error')));
  const full = `alice/${form.repoName}`;
  world.ghcr.public.add(full);
  const manifest = world.github.fileAt(full, 'gladys-assistant-integration.json');
  world.github.commitTo(full, 'main', {
    'gladys-assistant-integration.json': withFeatures(manifest, {}),
    'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n\n- Premier client [Oral-B](https://example.com)\n',
  });
  assert.equal((await world.call('POST', `launches/${body.id}/publish`)).status, 200);
  const published = await world.settlePublish(body.id);
  assert.ok(published.release?.version, JSON.stringify(published.publish));
  return { id: body.id, full, manifest, published };
}

test('a new version without any new commit is refused; the CHANGELOG gives the notes of the release', async () => {
  const world = await startWorld();
  try {
    await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-x-0123456789abcdefABCDEF' });
    const { id, published } = await publishedBare(world);
    assert.deepEqual(published.release.notes, ['Premier client Oral-B']);
    assert.ok(published.release.sha);
    assert.equal((await world.call('POST', `launches/${id}/publish`)).status, 200);
    const again = await world.settlePublish(id);
    assert.equal(again.publish.status, 'error');
    assert.match(again.publish.stepList.find((s) => s.id === 'pub-ready').message, /Rien de nouveau sur main depuis la v/);
    assert.equal(again.release.version, published.release.version);
    // « Recommencer la publication » after this refusal: still refused.
    assert.equal((await world.call('POST', `launches/${id}/publish`)).status, 200);
    const third = await world.settlePublish(id);
    assert.equal(third.publish.status, 'error');
    assert.equal(third.release.version, published.release.version);
  } finally {
    await world.close();
  }
});

test('« Demander à Claude » in batch: one at a time per Claude subscription, the next one when Claude has finished', async () => {
  const world = await startWorld({ env: { FEATURES_QUEUE_GAP_SECONDS: '0.01' } });
  try {
    await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-x-0123456789abcdefABCDEF' });
    const a = await publishedBare(world);
    const b = await publishedBare(world, { ...FORM, ideaKey: 'idea:29', displayName: 'Velux', repoName: 'gladys-velux', keywords: 'velux' });
    const queued = await world.call('POST', 'features/queue', { ids: [a.id, b.id] });
    assert.equal(queued.status, 200, JSON.stringify(queued.body));
    assert.deepEqual(queued.body, { queued: 1, sent: 1 });
    const comments = (full) => world.github.repos.get(full).comments.filter((c) => /Il manque à cette intégration/.test(c.body));
    assert.equal(comments(a.full).length, 1);
    assert.equal(comments(b.full).length, 0);
    let list = (await world.call('GET', 'features')).body;
    assert.ok(list[b.id].queued, 'shown as queued');

    // Claude works on the first one: the second waits.
    const run = world.github.addRun(a.full, { path: '.github/workflows/claude.yml', status: 'in_progress', conclusion: null });
    await new Promise((r) => setTimeout(r, 30));
    await world.app.featuresLoop.queue();
    assert.equal(comments(b.full).length, 0);
    // Finished: the second one is sent.
    run.status = 'completed';
    run.conclusion = 'success';
    await world.app.featuresLoop.queue();
    assert.equal(comments(b.full).length, 1);
    list = (await world.call('GET', 'features')).body;
    assert.equal(list[b.id].queued, null);
    assert.ok(list[b.id].request.at);
  } finally {
    await world.close();
  }
});

test('« Terminer » is followed by itself until the new version is out', async () => {
  const world = await startWorld();
  try {
    await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-x-0123456789abcdefABCDEF', autoPublish: 'off' });
    const { id, full, manifest } = await publishedBare(world);
    assert.equal((await world.call('POST', `launches/${id}/features/request`)).status, 200);
    const branch = 'claude/issue-1-20261129-0500';
    world.github.pushBranch(full, branch, ['feat: widgets'], []);
    world.github.commitTo(full, branch, {
      'gladys-assistant-integration.json': withFeatures(manifest, { triggers: ['a'], actions: ['b'], widgets: ['c'], translate: true }),
    });
    const first = await world.call('POST', `launches/${id}/features/finish`);
    assert.equal(first.body.outcome, 'pr-opened');
    assert.equal(first.body.follow, true);
    const integ = () => world.app.db.read().integrations.find((i) => i.id === id);
    const older = async () => {
      await world.app.db.update((s) => {
        s.integrations.find((i) => i.id === id).featuresFinish.last.at = '2020-01-01T00:00:00Z';
      });
    };
    const pr = world.github.repos.get(full).pulls.find((p) => p.head.ref === branch);
    await older();
    await world.app.featuresLoop.follow();
    assert.equal(integ().featuresFinish.last.outcome, 'ci-requested');
    world.github.addRun(full, { path: '.github/workflows/ci.yml', head_sha: pr.head.sha, conclusion: 'success' });
    await world.app.featuresLoop.follow();
    assert.equal(integ().featuresFinish.last.outcome, 'ci-requested', 'not before 2 minutes');
    await older();
    await world.app.featuresLoop.follow();
    assert.equal(integ().featuresFinish.last.outcome, 'merged');
    await world.settlePublish(id);
    await world.app.featuresLoop.follow();
    assert.equal(integ().featuresFinish.follow, undefined, 'no longer followed once published');
  } finally {
    await world.close();
  }
});

test('every Gladys repository is offered for import, even more than 100, and the others are listed', async () => {
  const world = await startWorld();
  try {
    const gh = world.github;
    const manifest = withFeatures(TEMPLATE_MANIFEST, {});
    for (let i = 0; i < 130; i += 1) gh.addRepo(`alice/gladys-n${String(i).padStart(3, '0')}`, { 'gladys-assistant-integration.json': manifest });
    gh.addRepo('alice/gladys-empty', { 'README.md': '# vide\n' });
    const found = (await world.call('GET', 'import/candidates')).body;
    assert.equal(found.candidates.length, 130, 'no limit on the number of repositories');
    assert.deepEqual(found.skipped, [{ repo: 'alice/gladys-empty', reason: 'pas de gladys-assistant-integration.json' }]);
    const tooMany = await world.call('POST', 'import', { repos: found.candidates.slice(0, 51).map((c) => `${c.owner}/${c.repoName}`) });
    assert.equal(tooMany.status, 400, 'refused rather than silently cut');
  } finally {
    await world.close();
  }
});

test('Gladys repositories of other accounts where I can push, and invitations to accept, can be imported', async () => {
  const world = await startWorld();
  try {
    const gh = world.github;
    const manifest = withFeatures(TEMPLATE_MANIFEST, {});
    gh.addRepo('bob/gladys-pool', { 'gladys-assistant-integration.json': manifest });
    gh.addRepo('bob/gladys-readonly', { 'gladys-assistant-integration.json': manifest });
    gh.addRepo('carol/gladys-garden', { 'gladys-assistant-integration.json': manifest });
    gh.addRepo('carol/website', { 'README.md': '# site\n' });
    gh.shared.set('bob/gladys-pool', { push: true, admin: false });
    gh.shared.set('bob/gladys-readonly', { push: false, pull: true });
    gh.invitations.push({ id: 7, full: 'carol/gladys-garden', inviter: 'carol', permissions: 'write' }, { id: 8, full: 'carol/website', inviter: 'carol', permissions: 'read' });

    const shared = (await world.call('GET', 'import/candidates?scope=shared')).body;
    assert.equal(shared.scope, 'shared');
    assert.deepEqual(shared.candidates.map((c) => `${c.owner}/${c.repoName}`), ['bob/gladys-pool'], 'only where I can push');
    assert.deepEqual(shared.skipped.map((s) => s.repo), ['bob/gladys-readonly'], 'read-only: said, not dropped');
    assert.match(shared.skipped[0].reason, /lecture seule/);
    assert.equal(shared.seen, 2);
    assert.equal(shared.seen, shared.candidates.length + shared.skipped.length, 'the counts shown add up');
    assert.equal(shared.truncated, false);
    assert.equal(shared.fineGrained, false);

    // Kept 10 minutes: the panel opened again reads nothing on GitHub; « Actualiser » reads again.
    const calls = gh.calls;
    assert.equal((await world.call('GET', 'import/candidates?scope=shared')).body.fetchedAt, shared.fetchedAt);
    assert.equal(gh.calls, calls, 'no GitHub call');
    await world.call('GET', 'import/candidates?scope=shared&refresh=1');
    assert.ok(gh.calls > calls, 'read again');

    const { invitations } = (await world.call('GET', 'import/invitations')).body;
    assert.deepEqual(invitations.map((i) => [i.repo, i.gladys]), [['carol/gladys-garden', true]], 'gladys-… only (security)');
    assert.equal((await world.call('POST', 'import/invitations/8/accept')).status, 404, 'not gladys-…: refused');
    assert.equal((await world.call('POST', 'import/invitations/7/accept')).status, 200);
    assert.equal((await world.call('GET', 'import/invitations')).body.invitations.length, 0);
    const after = (await world.call('GET', 'import/candidates?scope=shared')).body;
    assert.deepEqual(after.candidates.map((c) => c.repoName).sort(), ['gladys-garden', 'gladys-pool']);
    assert.equal((await world.call('POST', 'import/invitations/abc/accept')).status, 400);

    const imported = await world.call('POST', 'import', { repos: ['bob/gladys-pool'] });
    assert.equal(imported.body.results[0].status, 'imported', imported.body.results[0].message);
    assert.deepEqual((await world.call('GET', 'import/candidates?scope=shared')).body.candidates.map((c) => c.repoName), ['gladys-garden']);
  } finally {
    await world.close();
  }
});

test('existing Gladys repositories not launched here are imported, then updated and announced as an update', async () => {
  const world = await startWorld();
  try {
    await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-x-0123456789abcdefABCDEF' });
    const gh = world.github;
    const manifest = JSON.parse(TEMPLATE_MANIFEST);
    const own = { ...manifest, name: 'Texecom', version: '1.2.0', docker_image: 'ghcr.io/alice/gladys-texecom:1.2.0' };
    const repo = gh.addRepo('alice/gladys-texecom', {
      'gladys-assistant-integration.json': withFeatures(JSON.stringify(own), {}),
      '.github/workflows/claude.yml': 'name: Claude\n',
      'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n\n- Déclencheur alarme\n',
    });
    repo.latestRelease = { tag_name: 'v1.2.0', published_at: '2026-11-01T10:00:00Z' };
    gh.addRepo('alice/notes', { 'README.md': '# notes\n' }); // not a Gladys integration

    const found = (await world.call('GET', 'import/candidates')).body;
    assert.equal(found.owner, 'alice');
    assert.deepEqual(found.candidates.map((c) => c.repoName), ['gladys-texecom']);
    assert.equal(found.candidates[0].displayName, 'Texecom');

    const imported = await world.call('POST', 'import', { repos: ['alice/gladys-texecom'], claudeSecret: true });
    assert.equal(imported.status, 200, JSON.stringify(imported.body));
    const [result] = imported.body.results;
    assert.equal(result.status, 'imported', result.message);
    assert.ok(repo.secrets.CLAUDE_CODE_OAUTH_TOKEN, 'Claude secret saved when asked');
    assert.equal(repo.issues.length, 1);
    assert.doesNotMatch(repo.issues[0].body, /@claude/, 'nothing starts at import');
    const integ = (await world.call('GET', `launches/${result.id}`)).body;
    assert.equal(integ.status, 'done');
    assert.equal(integ.release.version, '1.2.0');
    assert.equal(integ.claude, true);
    assert.equal(integ.issueNumber, repo.issues[0].number);
    // Imported once only.
    assert.equal((await world.call('GET', 'import/candidates')).body.candidates.length, 0);
    assert.equal((await world.call('POST', 'import', { repos: ['alice/gladys-texecom'] })).body.results[0].status, 'skipped');

    // « Demander à Claude » works on it.
    const list = (await world.call('GET', 'features')).body;
    assert.deepEqual(list[result.id].missing, ['scene_triggers', 'scene_actions', 'widgets', 'translations']);
    assert.equal((await world.call('POST', `launches/${result.id}/features/request`)).status, 200);
    assert.match(repo.comments.at(-1).body, /^@claude Il manque/);

    // Its next version is an update in the forum message.
    world.ghcr.public.add('alice/gladys-texecom');
    gh.commitTo('alice/gladys-texecom', 'main', { 'src/alarm.js': 'export {};\n' });
    assert.equal((await world.call('POST', `launches/${result.id}/publish`)).status, 200);
    const published = await world.settlePublish(result.id);
    assert.notEqual(published.publish.status, 'error', JSON.stringify(published.publish.stepList.map((s) => [s.id, s.status, s.message])));
    const batch = (await world.call('GET', 'forum/batch')).body;
    assert.match(batch.release.message, /^\*\*Texecom\*\* : mise à jour en v\d+\.\d+\.\d+ \(avant : v1\.2\.0\) 🔄/);
  } finally {
    await world.close();
  }
});

test('« Brancher Claude » and « Jeton Claude » on repositories already developed', async () => {
  const world = await startWorld();
  try {
    const gh = world.github;
    const manifest = { ...JSON.parse(TEMPLATE_MANIFEST), name: 'Paradox', version: '2.0.0' };
    const repo = gh.addRepo('alice/gladys-paradox', {
      'gladys-assistant-integration.json': withFeatures(JSON.stringify(manifest), {}),
      '.github/workflows/ci.yml': 'jobs:\n  test:\n    steps:\n      - uses: actions/checkout@v5\n      - uses: actions/setup-node@v6\n',
    });
    repo.readable = true; // our own repository: its Actions permissions can be read
    // Imported without Claude: « Demander à Claude » unavailable.
    const imported = await world.call('POST', 'import', { repos: ['alice/gladys-paradox'] });
    const [result] = imported.body.results;
    assert.match(result.message, /pas de claude\.yml/);
    const id = result.id;
    assert.equal((await world.call('POST', `launches/${id}/features/request`)).status, 409);

    // No Claude token: nothing tried.
    const none = await world.call('POST', 'features/claude-connect', { ids: [id] });
    assert.equal(none.status, 400);
    assert.match(none.body.error, /Aucun jeton Claude/);
    assert.equal(gh.filesOf(repo)['.github/workflows/claude.yml'], undefined);

    await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-x-0123456789abcdefABCDEF', claudeMaxTurns: 42 });
    // « Jeton Claude » needs claude.yml first.
    const early = await world.call('POST', 'features/claude-secret', { ids: [id] });
    assert.equal(early.status, 200, JSON.stringify(early.body));
    assert.equal(early.body.results[0].status, 'skipped');
    assert.equal(repo.secrets.CLAUDE_CODE_OAUTH_TOKEN, undefined);

    const connected = await world.call('POST', 'features/claude-connect', { ids: [id] });
    assert.equal(connected.status, 200, JSON.stringify(connected.body));
    assert.equal(connected.body.results[0].status, 'updated', connected.body.results[0].message);
    const yml = gh.filesOf(repo)['.github/workflows/claude.yml'];
    assert.match(yml, /--max-turns 42/);
    assert.match(yml, /uses: actions\/checkout@v5/, 'same action versions as the CI');
    assert.match(yml, /secrets\.CLAUDE_CODE_OAUTH_TOKEN/);
    assert.ok(repo.secrets.CLAUDE_CODE_OAUTH_TOKEN, 'secret saved');
    assert.equal(repo.workflowPermissions.can_approve_pull_request_reviews, true);
    assert.equal(repo.issues.length, 1, 'tracking issue');
    assert.doesNotMatch(repo.issues[0].body, /@claude/, 'nothing starts');
    const integ = (await world.call('GET', `launches/${id}`)).body;
    assert.equal(integ.claude, true);
    assert.equal(integ.issueNumber, repo.issues[0].number);
    assert.equal(integ.maxTurns, 42);
    assert.ok(integ.claudeSecretAt);

    // Plugged in again: nothing done twice.
    const again = await world.call('POST', 'features/claude-connect', { ids: [id] });
    assert.equal(again.body.results[0].status, 'skipped');
    assert.equal(repo.issues.length, 1);

    // « Demander à Claude » now works.
    assert.equal((await world.call('POST', `launches/${id}/features/request`)).status, 200);
    assert.match(repo.comments.at(-1).body, /^@claude Il manque/);

    // « Jeton Claude »: the secret replaced.
    delete repo.secrets.CLAUDE_CODE_OAUTH_TOKEN;
    const secret = await world.call('POST', 'features/claude-secret', { ids: [id] });
    assert.equal(secret.body.updated, 1, JSON.stringify(secret.body));
    assert.ok(repo.secrets.CLAUDE_CODE_OAUTH_TOKEN);

    assert.equal((await world.call('POST', 'features/claude-secret', { ids: [] })).status, 400);
    assert.equal((await world.call('POST', 'features/claude-secret', { ids: ['nope'] })).status, 404);
  } finally {
    await world.close();
  }
});

test('updates asked in batch: one forum message for the whole batch, once they are all out', async () => {
  const world = await startWorld({ forumAnnounce: 'auto' });
  try {
    await world.connectForum();
    await world.call('PUT', 'settings', { claudeToken: 'sk-ant-oat01-x-0123456789abcdefABCDEF', autoPublish: 'off' });
    const a = await publishedBare(world);
    const b = await publishedBare(world, { ...FORM, ideaKey: 'idea:29', displayName: 'Velux', repoName: 'gladys-velux', keywords: 'velux' });
    const posts = () => world.forum.posts.filter((p) => p.topic_id === 10385).map((p) => p.raw);
    const waitPosts = async (re) => {
      const end = Date.now() + 2000;
      while (!posts().some((p) => re.test(p)) && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    };
    await waitPosts(/Velux\*\* est sortie/);
    const before = posts().length;

    for (const x of [a, b]) assert.equal((await world.call('POST', `launches/${x.id}/features/request`)).status, 200);
    const grouped = await world.call('POST', 'features/finish', { ids: [a.id, b.id] });
    assert.equal(grouped.status, 200, JSON.stringify(grouped.body));
    assert.equal(grouped.body.results.length, 2);

    // The first one is out: nothing posted yet.
    world.github.commitTo(a.full, 'main', { 'src/a.js': 'export {};\n' });
    await world.call('POST', `launches/${a.id}/publish`);
    await world.settlePublish(a.id);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(posts().length, before, 'waits for the whole batch');
    // « Mes intégrations » says it waits for its batch, not « à annoncer ».
    const waiting = (await world.call('GET', 'forum/batch')).body;
    assert.equal(waiting.auto, true);
    assert.deepEqual(waiting.release.pending.map((p) => [p.displayName, p.waiting]), [['Oral-B', { done: 1, total: 2 }]]);

    // The second one too: one message for both.
    world.github.commitTo(b.full, 'main', { 'src/b.js': 'export {};\n' });
    await world.call('POST', `launches/${b.id}/publish`);
    await world.settlePublish(b.id);
    await waitPosts(/Mises à jour de 2 intégrations/);
    const last = posts().slice(before);
    assert.equal(last.length, 1, last.join('\n----\n'));
    assert.match(last[0], /^Mises à jour de 2 intégrations 🔄\n\n- \*\*Oral-B\*\* v.*\n- \*\*Velux\*\* v/);
  } finally {
    await world.close();
  }
});

test('import: the GitHub hourly limit stops the import, the rest is not tried (no call wasted)', async () => {
  const world = await startWorld();
  const gh = world.github;
  try {
    const manifest = withFeatures(TEMPLATE_MANIFEST, {});
    for (const name of ['gladys-alpha', 'gladys-beta', 'gladys-gamma']) gh.addRepo(`alice/${name}`, { 'gladys-assistant-integration.json': manifest });
    gh.rateLimited = (method, path) => path.startsWith('/repos/alice/gladys-beta');
    const first = (await world.call('POST', 'import', { repos: ['alice/gladys-alpha', 'alice/gladys-beta', 'alice/gladys-gamma'] })).body;
    assert.deepEqual(first.results.map((r) => r.status), ['imported', 'error', 'error']);
    assert.match(first.results[1].message, /^Limite d'appels GitHub atteinte/);
    assert.ok(!first.results[1].notTried);
    assert.equal(first.results[2].notTried, true);
    assert.match(first.results[2].message, /^non tenté : Limite d'appels GitHub atteinte/);
    assert.match(first.stopped, /^Limite d'appels GitHub atteinte/);

    // Next batch: the limit is known, nothing is sent to GitHub.
    const calls = gh.calls;
    const next = (await world.call('POST', 'import', { repos: ['alice/gladys-gamma'] })).body;
    assert.equal(next.results[0].notTried, true);
    assert.equal(gh.calls, calls, 'no GitHub call');

    // Who spent the quota: shown in the status (the import counted under its name).
    const { githubCalls } = (await world.call('GET', 'status')).body;
    assert.ok(githubCalls.find((c) => c.source === 'import')?.count > 0, JSON.stringify(githubCalls));
  } finally {
    // The quota is shared by the clients of a token: given back for the next tests, like
    // GitHub does at the reset (a new window; within one window it never goes up).
    gh.rateLimited = null;
    gh.quotaHeaders = { 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '4999', 'x-ratelimit-resource': 'core', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 7200) };
    await new GitHub({ apiUrl: gh.url, token: 'test-token' }).get('/user');
    gh.quotaHeaders = null;
    await world.close();
  }
});

test('Mes intégrations: a published integration without request to Claude costs one read (its manifest)', async () => {
  const world = await startWorld();
  try {
    const gh = world.github;
    gh.addRepo('alice/gladys-calm', { 'gladys-assistant-integration.json': withFeatures(TEMPLATE_MANIFEST, {}), '.github/workflows/claude.yml': 'name: Claude\n' });
    const { results } = (await world.call('POST', 'import', { repos: ['alice/gladys-calm'] })).body;
    await world.app.db.update((s) => {
      s.integrations.find((i) => i.id === results[0].id).release = { version: '1.0.0', at: new Date().toISOString() };
    });
    const before = gh.requests.length;
    const list = (await world.call('GET', 'features?force=1')).body;
    assert.equal(list[results[0].id].where, 'main');
    // One GraphQL call (manifest and claude.yml together), nothing else.
    assert.deepEqual(gh.requests.slice(before).map((r) => `${r.method} ${r.path}`), ['POST /graphql']);
  } finally {
    await world.close();
  }
});

test('an integration whose repository was deleted on GitHub is shown as such and can be forgotten', async () => {
  const world = await startWorld();
  try {
    const gh = world.github;
    const manifest = withFeatures(TEMPLATE_MANIFEST, {});
    gh.addRepo('alice/gladys-ultenic', { 'gladys-assistant-integration.json': manifest });
    gh.addRepo('alice/gladys-kept', { 'gladys-assistant-integration.json': manifest });
    const { results } = (await world.call('POST', 'import', { repos: ['alice/gladys-ultenic', 'alice/gladys-kept'] })).body;
    const [deleted, kept] = results.map((r) => r.id);

    gh.repos.delete('alice/gladys-ultenic');
    const features = (await world.call('GET', 'features?force=1')).body;
    assert.equal(features[deleted].gone, true);
    assert.match(features[deleted].error, /introuvable/);
    assert.ok(!features[kept].gone);

    const forgotten = await world.call('DELETE', `launches/${deleted}`);
    assert.equal(forgotten.status, 200);
    assert.equal(forgotten.body.kept, false, 'repository gone: not remembered');
    const ids = (await world.call('GET', 'launches')).body.map((i) => i.id);
    assert.ok(!ids.includes(deleted));
    assert.ok(ids.includes(kept));
    assert.deepEqual(world.app.db.read().removedRepos ?? [], []);
  } finally {
    await world.close();
  }
});

test('« Retirer de la liste »: a repository still on GitHub leaves « Mes intégrations », and the import no longer checks it', async () => {
  const world = await startWorld();
  try {
    const gh = world.github;
    const manifest = withFeatures(TEMPLATE_MANIFEST, {});
    gh.addRepo('alice/gladys-twin', { 'gladys-assistant-integration.json': manifest });
    const { results } = (await world.call('POST', 'import', { repos: ['alice/gladys-twin'] })).body;
    const id = results[0].id;

    const removed = await world.call('DELETE', `launches/${id}`);
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.equal(removed.body.kept, true);
    assert.ok(gh.repos.has('alice/gladys-twin'), 'nothing done on GitHub');
    assert.ok(!(await world.call('GET', 'launches')).body.some((i) => i.id === id));

    // Still offered by the import, but flagged (not checked by default).
    const offered = (await world.call('GET', 'import/candidates')).body.candidates;
    const twin = offered.find((c) => c.repoName === 'gladys-twin');
    assert.ok(twin, JSON.stringify(offered));
    assert.equal(twin.removed, true);

    // Imported again on purpose: no longer flagged.
    assert.equal((await world.call('POST', 'import', { repos: ['alice/gladys-twin'] })).body.results[0].status, 'imported');
    assert.deepEqual(world.app.db.read().removedRepos, []);
  } finally {
    await world.close();
  }
});

test('dashboard: ideas hidden by a person (« Masquer »), shown again with « Réafficher »', async () => {
  const world = await startWorld();
  try {
    const dash = (await world.call('GET', 'dashboard')).body;
    assert.deepEqual(dash.hidden, []);
    const keys = dash.columns.free.slice(0, 2).map((c) => c.key);
    assert.equal(keys.length, 2);

    assert.equal((await world.call('PUT', 'ideas/hidden', { keys: [] })).status, 400);
    assert.deepEqual((await world.call('PUT', 'ideas/hidden', { keys, hidden: true })).body.hidden.sort(), [...keys].sort());
    assert.deepEqual((await world.call('GET', 'dashboard')).body.hidden.sort(), [...keys].sort());
    assert.deepEqual((await world.call('POST', 'refresh')).body.hidden.sort(), [...keys].sort(), 'kept after « Actualiser »');

    assert.deepEqual((await world.call('PUT', 'ideas/hidden', { keys: [keys[0]], hidden: false })).body.hidden, [keys[1]]);
    assert.deepEqual((await world.call('PUT', 'ideas/hidden', { keys: [keys[1]], hidden: false })).body.hidden, []);
  } finally {
    await world.close();
  }
});

test('import: when the GitHub account of the token cannot be read, the reason is said (not « réglez le compte »)', async () => {
  const world = await startWorld();
  try {
    world.github.deny['GET /user'] = 'metadata=read';
    for (const path of ['import/candidates', 'import/candidates?scope=shared']) {
      const res = await world.call('GET', path);
      assert.equal(res.status, 502, path);
      assert.match(res.body.error, /^Compte GitHub du jeton illisible : /);
      assert.doesNotMatch(res.body.error, /Réglez le compte/);
    }
  } finally {
    await world.close();
  }
});

test('« Issues et PR »: open issues and pull requests of the integrations, read with the search (gladys-… only)', async () => {
  const world = await startWorld();
  try {
    const gh = world.github;
    const manifest = withFeatures(TEMPLATE_MANIFEST, {});
    gh.addRepo('alice/gladys-pool', { 'gladys-assistant-integration.json': manifest });
    gh.addRepo('bob/gladys-garden', { 'gladys-assistant-integration.json': manifest });
    gh.addRepo('alice/website', { 'README.md': '# site\n' }); // not an integration: never listed
    gh.shared.set('bob/gladys-garden', { push: true });
    const imported = await world.call('POST', 'import', { repos: ['alice/gladys-pool', 'bob/gladys-garden'] });
    assert.ok(imported.body.results.every((r) => r.status === 'imported'), JSON.stringify(imported.body));
    gh.addIssue('alice/gladys-pool', { title: 'Le capteur ne remonte plus', author: 'carol', labels: ['bug'] });
    gh.addIssue('alice/gladys-pool', { title: 'Merci !', author: 'dave', comments: 2 });
    gh.addIssue('alice/gladys-pool', { title: 'Vieille issue', author: 'erin', state: 'closed' });
    gh.addIssue('bob/gladys-garden', { title: 'Traduction allemande', author: 'frank' });
    gh.addIssue('alice/website', { title: 'Hors Gladys', author: 'gina' });
    gh.addPull('alice/gladys-pool', { title: 'Bump eslint', branch: 'dependabot/npm/eslint' });

    const { status, body } = await world.call('GET', 'threads');
    assert.equal(status, 200, JSON.stringify(body));
    const titles = body.items.map((i) => i.title).sort();
    assert.deepEqual(titles, ['Bump eslint', 'Le capteur ne remonte plus', 'Merci !', 'Traduction allemande']);
    const bug = body.items.find((i) => i.title === 'Le capteur ne remonte plus');
    assert.equal(bug.kind, 'issue');
    assert.equal(bug.repo, 'alice/gladys-pool');
    assert.equal(bug.comments, 0);
    assert.deepEqual(bug.labels.map((l) => l.name), ['bug']);
    assert.ok(bug.integrationId);
    const pr = body.items.find((i) => i.kind === 'pr');
    assert.equal(pr.bot, true, 'Dependabot is a robot');
    assert.equal(body.owner, 'alice');
    // One search per owner and per kind: GitHub refuses a query without is:issue or is:pr (422).
    assert.deepEqual(gh.searches.map((q) => `${q.match(/user:(\S+)/)[1]} ${q.match(/is:(issue|pr)\b/)[1]}`).sort(), ['alice issue', 'alice pr', 'bob issue', 'bob pr']);

    // Kept 5 minutes; « Actualiser » reads again.
    await world.call('GET', 'threads');
    assert.equal(gh.searches.length, 4);
    await world.call('GET', 'threads?refresh=1');
    assert.equal(gh.searches.length, 8);
  } finally {
    await world.close();
  }
});

test('Mes intégrations: the manifests of every repository are read together (one GraphQL call), one by one when it fails', async () => {
  const world = await startWorld();
  try {
    const gh = world.github;
    const names = ['gladys-un', 'gladys-deux', 'gladys-trois'];
    for (const name of names) gh.addRepo(`alice/${name}`, { 'gladys-assistant-integration.json': withFeatures(TEMPLATE_MANIFEST, {}) });
    const { results } = (await world.call('POST', 'import', { repos: names.map((n) => `alice/${n}`) })).body;
    assert.deepEqual(results.map((r) => r.status), ['imported', 'imported', 'imported']);
    const paths = (from) => gh.requests.slice(from).map((r) => `${r.method} ${r.path}`);

    let before = gh.requests.length;
    let list = (await world.call('GET', 'features?force=1')).body;
    assert.deepEqual(results.map((r) => list[r.id].where), ['main', 'main', 'main']);
    assert.deepEqual(paths(before), ['POST /graphql'], 'one call for the three repositories');

    // Still in the cache: no call at all.
    before = gh.requests.length;
    await world.call('GET', 'features');
    assert.deepEqual(paths(before), []);

    // A repository deleted: read alone, the failure is said as before (last known state kept, with a warning).
    gh.repos.delete('alice/gladys-deux');
    list = (await world.call('GET', 'features?force=1')).body;
    assert.match(list[results[1].id].warning, /absent ou illisible/);
    assert.equal(list[results[0].id].where, 'main');

    // GraphQL down: read one by one, as before.
    gh.graphqlDown = true;
    before = gh.requests.length;
    list = (await world.call('GET', 'features?force=1')).body;
    assert.equal(list[results[2].id].where, 'main');
    assert.ok(paths(before).includes('GET /repos/alice/gladys-trois/contents/gladys-assistant-integration.json'));
  } finally {
    await world.close();
  }
});

test('import: the manifests of the repositories to offer are read together', async () => {
  const world = await startWorld();
  try {
    const gh = world.github;
    for (let i = 0; i < 45; i += 1) gh.addRepo(`alice/gladys-lot-${i}`, i === 7 ? {} : { 'gladys-assistant-integration.json': withFeatures(TEMPLATE_MANIFEST, {}) });
    const before = gh.requests.length;
    const { candidates, skipped } = (await world.call('GET', 'import/candidates?refresh=1')).body;
    assert.equal(candidates.length, 44);
    assert.ok(skipped.some((s) => s.repo === 'alice/gladys-lot-7' && /pas de gladys-assistant-integration\.json/.test(s.reason)));
    const sent = gh.requests.slice(before).map((r) => `${r.method} ${r.path}`);
    assert.equal(sent.filter((p) => p === 'POST /graphql').length, 2, '45 repositories: 2 calls');
    assert.equal(sent.filter((p) => p.includes('/contents/')).length, 0);
  } finally {
    await world.close();
  }
});

test('import: manifest and claude.yml of the whole batch are read in one call', async () => {
  const world = await startWorld();
  try {
    const gh = world.github;
    const manifest = withFeatures(TEMPLATE_MANIFEST, {});
    gh.addRepo('alice/gladys-avec', { 'gladys-assistant-integration.json': manifest, '.github/workflows/claude.yml': 'name: Claude\n' });
    gh.addRepo('alice/gladys-sans', { 'gladys-assistant-integration.json': manifest });
    gh.addRepo('alice/gladys-vide', {});
    const before = gh.requests.length;
    const { results } = (await world.call('POST', 'import', { repos: ['alice/gladys-avec', 'alice/gladys-sans', 'alice/gladys-vide'] })).body;
    assert.deepEqual(results.map((r) => r.status), ['imported', 'imported', 'error']);
    assert.match(results[2].message, /absent ou illisible/);
    const sent = gh.requests.slice(before).map((r) => `${r.method} ${r.path}`);
    assert.equal(sent.filter((p) => p === 'POST /graphql').length, 1);
    assert.equal(sent.filter((p) => p.includes('/contents/')).length, 0, 'no file read one by one');
    const integs = world.app.db.read().integrations;
    assert.equal(integs.find((i) => i.repoName === 'gladys-avec').claude, true);
    assert.equal(integs.find((i) => i.repoName === 'gladys-sans').claude, false);
  } finally {
    await world.close();
  }
});

test('claude.yml added to a repository after its import: Claude is turned on, with its tracking issue', async () => {
  const world = await startWorld();
  try {
    const gh = world.github;
    gh.addRepo('alice/gladys-tard', { 'gladys-assistant-integration.json': withFeatures(TEMPLATE_MANIFEST, {}) });
    const { results } = (await world.call('POST', 'import', { repos: ['alice/gladys-tard'] })).body;
    const id = results[0].id;
    const integ = () => world.app.db.read().integrations.find((i) => i.id === id);
    assert.equal(integ().claude, false);
    assert.equal(integ().issueNumber, null);

    gh.commitTo('alice/gladys-tard', 'main', { '.github/workflows/claude.yml': 'name: Claude\n' });
    await world.call('GET', 'features?force=1');
    assert.equal(integ().claude, true);
    assert.ok(integ().issueNumber > 0, 'tracking issue created');
    assert.equal(gh.repos.get('alice/gladys-tard').issues.at(-1).title, 'Suivi External Integration Studio');

    // Removed: Claude is turned off (the issue stays).
    const files = { ...gh.filesOf(gh.repos.get('alice/gladys-tard')) };
    delete files['.github/workflows/claude.yml'];
    gh.repos.delete('alice/gladys-tard');
    gh.addRepo('alice/gladys-tard', files);
    await world.call('GET', 'features?force=1');
    assert.equal(integ().claude, false);
  } finally {
    await world.close();
  }
});
