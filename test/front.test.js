// Browser code that needs no page: the check of the forum message against the ticked integrations.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forumMismatch } from '../public/views/shared.js';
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
