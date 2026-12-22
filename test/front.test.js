// Browser code that needs no page: the check of the forum message against the ticked
// integrations, the order of the list, the drafts of the launch form.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageTrail } from '../public/trail.js';
import { applyDraft, draftKey, dropDraft, freshDrafts, readDraft, saveDraft, withoutTokens } from '../public/views/drafts.js';
import { forumMismatch, sortMine } from '../public/views/shared.js';
import { releaseBatchMessage, reserveBatchMessage } from '../src/launch/texts.js';

const integ = (id, displayName, release) => ({
  id, displayName, owner: 'alice', repoName: `gladys-${id}`, description: { fr: 'Marche aussi avec Zed.' }, ...(release ? { release } : {}),
});
const itemOf = (i) => ({ id: i.id, displayName: i.displayName, repo: `${i.owner}/${i.repoName}`, waiting: null });
const ids = (r) => ({ extra: r.extra.map((i) => i.id), missing: r.missing.map((i) => i.id) });

test('forum message: the messages of the server match their own integrations', () => {
  const list = [integ('zed', 'Zed'), integ('zed-2', 'Zed 2'), integ('ab', 'A_b [x] *'), integ('cpp', 'C++')];
  const items = list.map(itemOf);
  const all = new Set(items.map((i) => i.id));
  const released = list.map((i, n) => ({ ...i, release: { version: `1.0.${n}`, name: `Nom ${n}` } })); // the store name, not the one of the app
  for (const text of [reserveBatchMessage(list), releaseBatchMessage(released), reserveBatchMessage(list.slice(0, 1))]) {
    const cited = text.includes('Zed 2') || text.includes('Nom') ? all : new Set(['zed']);
    assert.deepEqual(ids(forumMismatch(text, items, cited, text)), { extra: [], missing: [] }, text);
  }
});

test('forum message: unticked but still in the text, ticked but removed from it', () => {
  const list = [integ('zed', 'Zed'), integ('zed-2', 'Zed 2'), integ('orb', 'Oral-B')];
  const items = list.map(itemOf);
  const text = reserveBatchMessage(list);
  const check = (body, chosen) => ids(forumMismatch(body, items, new Set(chosen), text));
  assert.deepEqual(check(text, ['zed', 'zed-2']), { extra: ['orb'], missing: [] });
  assert.deepEqual(check(text, ['zed-2', 'orb']), { extra: ['zed'], missing: [] });
  // Its line removed: « Zed 2 », and « avec Zed » in a description, are not an announcement of Zed.
  const without = text.split('\n').filter((l) => !l.startsWith('- **Zed** ')).join('\n');
  assert.deepEqual(check(without, ['zed-2', 'orb']), { extra: [], missing: [] });
  assert.deepEqual(check('Je prends : Zed et Zed 2.', ['zed', 'zed-2', 'orb']), { extra: [], missing: ['orb'] }, 'written another way');
  // Found by the link of its repository when the text has another name.
  assert.deepEqual(check('- **Autre** — [dépôt GitHub](https://github.com/alice/gladys-orb)', []), { extra: ['orb'], missing: [] });
  // Waiting for its batch: not in the text of the server, ticked by hand.
  const waiting = [{ id: 'w', displayName: 'Wait', repo: 'alice/gladys-w', waiting: { done: 1, total: 2 } }];
  assert.deepEqual(ids(forumMismatch(text, waiting, new Set(['w']), text)), { extra: [], missing: ['w'] });
  assert.deepEqual(ids(forumMismatch(text, waiting, new Set(), text)), { extra: [], missing: [] });
});

test('« Mes intégrations »: the orders of the list', () => {
  const list = [
    { id: 'a', displayName: 'zigbee', createdAt: '2026-01-03', release: { version: '1.0.0', at: '2026-02-01' }, rank: 2 },
    { id: 'b', displayName: 'Écowitt', createdAt: '2026-01-01', release: { version: '1.0.0' }, rank: 1 }, // imported, date not known
    { id: 'c', displayName: 'eufy', createdAt: '2026-01-04', rank: 1 },
    { id: 'd', displayName: 'Atag', createdAt: '2026-01-02', release: { version: '2.0.0', at: '2026-03-01' }, rank: 2 },
  ];
  const order = (sort) => sortMine(list, sort, (i) => i.rank, 'fr').map((i) => i.id).join('');
  assert.equal(order(''), 'cadb');
  assert.equal(order('unknown'), 'cadb');
  assert.equal(order('name'), 'dbca'); // accents and capitals do not count
  assert.equal(order('status'), 'cbad');
  assert.equal(order('release'), 'dabc'); // never published last
  assert.equal(list.map((i) => i.id).join(''), 'abcd', 'the list itself is not touched');
});

test('launch form drafts: 7 days, no token, one per user and idea', (t) => {
  const now = Date.now();
  const day = 24 * 3600_000;
  const form = { displayName: 'X' };
  assert.deepEqual(Object.keys(freshDrafts({ new: { at: now - 6.9 * day, form }, old: { at: now - 7.1 * day, form }, bad: { at: now }, nodate: { form }, nul: null }, now)), ['new']);
  for (const wrong of [null, undefined, 'x', 3, []]) assert.deepEqual(freshDrafts(wrong), {});
  const spec = 'clé ghp_abcdefghijklmnopqrstuvwxyz0123456789, github_pat_11ABC_def et sk-ant-oat01-abc_DEF-ghi "fin"';
  assert.deepEqual(withoutTokens({ spec, simulate: false }), { spec: 'clé …, … et … "fin"', simulate: false });

  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  t.after(() => { delete globalThis.localStorage; });
  saveDraft(draftKey('alice', 'idea:1'), { spec: 'un' });
  saveDraft(draftKey('alice', ''), { spec: 'deux' });
  assert.equal(readDraft(draftKey('alice', 'idea:1')).form.spec, 'un');
  assert.equal(readDraft(draftKey('bob', 'idea:1')), null);
  dropDraft(draftKey('alice', 'idea:1'));
  assert.equal(readDraft(draftKey('alice', 'idea:1')), null);
  assert.equal(readDraft(draftKey('alice', '')).form.spec, 'deux');
  store.set('eic:drafts', '{broken');
  assert.equal(readDraft(draftKey('alice', '')), null);
  globalThis.localStorage = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  saveDraft(draftKey('alice', ''), { spec: 'trois' });
  assert.equal(readDraft(draftKey('alice', '')), null);
});

test('launch form drafts: given back without what is no longer possible', () => {
  const form = { displayName: 'A', repoName: 'gladys-a', repoEdited: false, description: { fr: 'x', en: 'y' }, categories: new Set(['energy']), keywords: '', spec: '', actions: { claude: true, issue: true }, referenceRepo: '', simulate: true };
  const draft = { displayName: 'B', spec: 5, description: { fr: 'z' }, categories: ['gone', 'lighting'], actions: { claude: true, issue: false, other: true }, simulate: false };
  const context = { categories: ['energy', 'lighting'], simulateLocked: true, claudeReady: false };
  const out = applyDraft(form, draft, context);
  assert.deepEqual([out.displayName, out.repoName, out.spec, out.description, [...out.categories], out.actions, out.simulate],
    ['B', 'gladys-a', '', { fr: 'z', en: 'y' }, ['lighting'], { claude: false, issue: false }, true]);
  assert.equal(applyDraft(form, draft, { ...context, simulateLocked: false }).simulate, false);
  assert.equal(form.displayName, 'A');
});

/** History of a tab: `open` a link, `go` in the history (the page is told nothing here). */
function fakeTab(address) {
  const entries = [{ address, state: null }];
  let at = 0;
  return {
    location: { get hash() { return entries[at].address; } },
    history: {
      get state() { return entries[at].state; },
      replaceState(state) { entries[at].state = state; },
      go(n) { at += n; },
    },
    open(to) { entries.splice(at + 1, Infinity, { address: to, state: null }); at += 1; },
    addresses: () => entries.map((e) => e.address),
  };
}

test('« Rester »: back on the entry of the page shown, no page lost and no double', () => {
  const tab = fakeTab('#/statistiques');
  const trail = pageTrail(tab);
  trail.draw();
  for (const page of ['#/mes-integrations', '#/reglages']) {
    tab.open(page);
    assert.equal(trail.onShown(), false);
    trail.draw();
  }
  // Back, refused, twice.
  for (let n = 0; n < 2; n += 1) {
    tab.history.go(-1);
    assert.equal(trail.onShown(), false);
    trail.stay();
    assert.equal(tab.location.hash, '#/reglages');
    assert.equal(trail.onShown(), true);
  }
  assert.deepEqual(tab.addresses(), ['#/statistiques', '#/mes-integrations', '#/reglages']);
  // A link, refused: the first Back then leaves the page.
  tab.open('#/compte');
  trail.mark();
  trail.stay();
  assert.equal(tab.location.hash, '#/reglages');
  tab.history.go(-1);
  assert.equal(tab.location.hash, '#/mes-integrations');
  assert.equal(trail.onShown(), false);
  // After a reload, the entries keep their numbers.
  const reloaded = pageTrail(tab);
  reloaded.draw();
  tab.history.go(1);
  reloaded.stay();
  assert.equal(tab.location.hash, '#/mes-integrations');
});
