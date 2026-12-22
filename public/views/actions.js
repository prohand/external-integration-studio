// -----------------------------------------------------------------------------
// « Mes intégrations » → « À faire »: the repositories whose GitHub Actions are
// behind the reference (the reference repository of Réglages, else the template).
// -----------------------------------------------------------------------------

import { api, ask, errorBox, extLink, h, hold, isLoggedOut, keyed, notify, notifyError, release } from '../ui.js';
import { mine } from './mine-list.js';
import { updateTodo } from './mine.js';
import { t, tn, tParts, ts } from '../i18n.js';

const PACK = 5; // repositories per request: the page says how far it is

/** Reads what is behind (kept 30 minutes by the server; « Actualiser » reads again). Silent when GitHub refuses. */
export async function loadActions({ force = false } = {}) {
  try {
    mine.actions = await api(`actions-drift${force ? '?refresh=1' : ''}`);
    mine.actionsError = null;
  } catch (err) {
    mine.actionsError = err.message;
  }
  if (location.hash.startsWith('#/mes-integrations') && !isLoggedOut()) updateTodo();
}

/** The repositories behind, among the integrations shown (same filters as the list). */
export function actionsBehindOf(list) {
  const shown = new Set(list.map((i) => i.id));
  return (mine.actions?.items ?? []).filter((item) => shown.has(item.id));
}

/** Those with no pull request opened from here yet. */
export const actionsToUpdate = (items) => items.filter((item) => !item.pr);

/** Opens the pull requests, by packs; says what happened for each repository. */
export async function updateActions(items, button) {
  const n = items.length;
  if (!n) return;
  const sure = await ask(
    `${tn(n, 'Ouvrir une pull request « actions GitHub à jour » ?', 'Ouvrir {n} pull requests « actions GitHub à jour » ?')}\n` +
      t('Dans chaque dépôt : une branche studio/actions-a-jour où seules les versions des actions changent, et sa pull request. La branche principale n’est pas touchée : la CI de la pull request dit si les nouvelles versions conviennent.'),
    { ok: n > 1 ? t('Ouvrir les {n}', { n }) : t('Ouvrir la pull request') },
  );
  if (!sure) return;
  hold(button);
  const results = [];
  try {
    for (let at = 0; at < n; at += PACK) {
      hold(button, `${Math.min(at + PACK, n)} / ${n}…`);
      const done = await api('actions-drift/update', { method: 'POST', body: { ids: items.slice(at, at + PACK).map((i) => i.id) } });
      if (done.simulated) {
        notify(t('Mode simulation : rien n’a été modifié sur GitHub.'), { tone: 'warn' });
        break;
      }
      results.push(...done.results);
    }
  } catch (err) {
    notifyError(err.message);
  }
  if (results.length) {
    const opened = results.filter((r) => r.status === 'opened').length;
    notify(
      results.map((r) => t('{mark} {name} : {message}', { mark: r.status === 'opened' ? '✓' : r.status === 'error' ? '✗' : '•', name: r.displayName, message: ts(r.message) })).join('\n'),
      { tone: results.some((r) => r.status === 'error') ? 'warn' : 'ok', title: tn(opened, '{n} pull request ouverte', '{n} pull requests ouvertes') },
    );
  }
  await loadActions();
  release(button);
}

/** The detail under « À faire »: each repository with what is behind. */
export function renderActions(list) {
  const host = document.getElementById('actions-detail');
  if (!host || host.hidden) return;
  if (mine.actionsError && !mine.actions) {
    host.replaceChildren(errorBox(mine.actionsError));
    return;
  }
  const items = actionsBehindOf(list);
  const todo = actionsToUpdate(items);
  const data = mine.actions;
  host.replaceChildren(
    h('section', { class: 'panel' },
      h('h2', {}, tn(items.length, 'Actions GitHub en retard : {n} dépôt', 'Actions GitHub en retard : {n} dépôts')),
      h('p', { class: 'muted small' },
        tParts('Comparées aux workflows de {reference} (le dépôt de référence des Réglages, sinon le modèle officiel). Seules les versions en « v… » comptent ; une version figée par un commit est laissée telle quelle.', {
          reference: h('strong', {}, data.reference),
        }),
        ' ',
        t('Intégrations publiées ou importées seulement.'),
        ' ',
        data.unread ? `${tn(data.unread, '{n} dépôt non lu (GitHub n’a pas répondu).', '{n} dépôts non lus (GitHub n’a pas répondu).')} ` : '',
        ts(data.warning) ?? ''),
      h('ul', { class: 'list' }, items.map((item) =>
        h('li', {},
          h('span', { class: 'list-main' },
            h('a', { href: `#/suivi/${item.id}` }, h('strong', {}, item.displayName)),
            h('span', { class: 'muted small' }, ` ${item.repo} · ${item.changes.map((c) => `${c.action} ${c.from} → ${c.to}`).join(', ')}`)),
          item.pr
            ? extLink(item.pr.url, `Pull request #${item.pr.number}`)
            : keyed(`actions:${item.id}`, h('button', { class: 'button small', type: 'button', onclick: (e) => updateActions([item], e.currentTarget) }, t('Ouvrir la PR')))))),
      todo.length > 1
        ? keyed('actions:all', h('button', { class: 'button small button-primary', type: 'button', onclick: (e) => updateActions(todo, e.currentTarget) }, t('Ouvrir les {n} pull requests', { n: todo.length })))
        : null,
    ),
  );
}

