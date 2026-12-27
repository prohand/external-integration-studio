// -----------------------------------------------------------------------------
// « Mes intégrations »: the import panel (repositories, invitations).
// -----------------------------------------------------------------------------

import { api, emptyState, errorBox, extLink, formatDate, h, icon, navId, notify, notifyError, skeleton } from '../ui.js';
import { fmtTime, normalize } from './shared.js';
import { mine } from './mine-list.js';
import { loadInvitations, showMine } from './mine.js';
import { t, tn, tParts, ts } from '../i18n.js';

const IMPORT_TABS = {
  owner: { label: t('Mon compte'), path: 'import/candidates' },
  shared: { label: t('Avec mes droits'), path: 'import/candidates?scope=shared' },
  invites: { label: t('Invitations'), path: 'import/invitations' },
};

/** Closes the panel. `focusBack`: closed by the user, the focus goes back to « Importer ». */
export function closeImport({ focusBack = false } = {}) {
  const drawer = document.getElementById('import-drawer');
  drawer?.remove();
  const trigger = document.getElementById('import-button');
  trigger?.setAttribute('aria-expanded', 'false');
  document.removeEventListener('keydown', importKeys);
  if (drawer && focusBack) trigger?.focus();
}

const closeByUser = () => closeImport({ focusBack: true });

/** Modal panel: Escape closes it, Tab stays inside it. */
function importKeys(e) {
  if (e.key === 'Escape') {
    if (document.querySelector('dialog[open]')) return; // a confirmation over the panel: closed first
    closeByUser();
    return;
  }
  if (e.key !== 'Tab') return;
  const panel = document.querySelector('#import-drawer .drawer');
  if (!panel) return;
  const items = [...panel.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.disabled && el.getClientRects().length);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (!panel.contains(document.activeElement)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

window.addEventListener('hashchange', () => closeImport());

/**
 * « Importer des dépôts existants », in a panel on the right over the page:
 * the target account, other accounts where I can push, and the invitations
 * to collaborate waiting on GitHub.
 */
export function showImport(tab) {
  if (document.getElementById('import-drawer')) {
    if (typeof tab !== 'string') return closeByUser();
    document.querySelector(`#import-drawer [data-tab="${tab}"]`)?.click();
    return;
  }
  const trigger = document.getElementById('import-button');
  trigger?.setAttribute('aria-expanded', 'true');
  const body = h('div', { class: 'drawer-body', role: 'tabpanel' });
  const tabButtons = Object.entries(IMPORT_TABS).map(([key, info]) =>
    h('button', { type: 'button', role: 'tab', class: 'import-tab', dataset: { tab: key }, onclick: () => select(key) }, h('span', {}, info.label), h('span', { class: 'tab-count' })),
  );
  const select = (key) => {
    mine.importTab = key;
    for (const b of tabButtons) b.setAttribute('aria-selected', String(b.dataset.tab === key));
    renderImportTab(key, body, tabButtons);
  };
  const drawer = h(
    'div',
    { id: 'import-drawer', class: 'drawer-layer' },
    h('div', { class: 'drawer-backdrop', onclick: closeByUser }),
    h(
      'aside',
      { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'import-title' },
      h(
        'div',
        { class: 'drawer-head' },
        h('div', { class: 'import-head' },
          h('h2', { id: 'import-title' }, t('Importer des dépôts')),
          h('button', { class: 'button small icon-button', type: 'button', 'aria-label': t('Fermer'), onclick: closeByUser }, icon('close'))),
        h('p', { class: 'muted small' }, t('Intégrations Gladys pas encore suivies ici. Après l’import : Demander à Claude, Terminer, publication et forum. Une intégration jamais publiée attend votre accord : rien n’y est fusionné ni publié tout seul (Suivi → Développement).')),
        h('div', { class: 'import-tabs', role: 'tablist' }, tabButtons),
      ),
      body,
    ),
  );
  document.body.append(drawer);
  document.addEventListener('keydown', importKeys);
  select(typeof tab === 'string' ? tab : mine.importTab ?? 'owner');
  tabButtons.find((b) => b.dataset.tab === mine.importTab)?.focus();
  // Counts on the tabs, even for the ones not open.
  for (const key of Object.keys(IMPORT_TABS)) {
    if (key === mine.importTab) continue;
    api(IMPORT_TABS[key].path)
      .then((d) => setTabCount(tabButtons, key, key === 'invites' ? d.invitations.length : d.candidates.length), () => {});
  }
}

function setTabCount(tabButtons, key, n) {
  const b = tabButtons.find((button) => button.dataset.tab === key);
  if (b) b.querySelector('.tab-count').textContent = n ? String(n) : '';
}

async function renderImportTab(key, body, tabButtons, { refresh = false } = {}) {
  body.replaceChildren(skeleton('rows', key === 'invites' ? t('Lecture des invitations GitHub…') : t('Recherche des intégrations Gladys sur GitHub…'), { shown: true }));
  let found;
  try {
    const path = IMPORT_TABS[key].path;
    found = await api(refresh ? `${path}${path.includes('?') ? '&' : '?'}refresh=1` : path);
  } catch (err) {
    if (mine.importTab === key) body.replaceChildren(errorBox(err.message));
    return;
  }
  if (mine.importTab !== key) return; // another tab chosen meanwhile
  if (key === 'invites') {
    setTabCount(tabButtons, 'invites', found.invitations.length);
    body.replaceChildren(invitationsView(found.invitations, () => renderImportTab(key, body, tabButtons)));
    return;
  }
  setTabCount(tabButtons, key, found.candidates.length);
  body.replaceChildren(importChooser(found, () => renderImportTab(key, body, tabButtons, { refresh: true })));
}

/** Invitations to collaborate: accepted one by one or all at once; the repositories then show in « Avec mes droits ». */
function invitationsView(invitations, reload) {
  const intro = h('p', { class: 'muted small' },
    t('Invitations à collaborer en attente sur GitHub (les dépôts gladys-… en premier). Une fois acceptées, les intégrations apparaissent dans l’onglet « Avec mes droits ».'));
  if (!invitations.length) return h('div', {}, intro, emptyState('inbox', t('Aucune invitation en attente')));
  const accept = async (inv, button) => {
    button.disabled = true;
    button.textContent = t('Acceptation…');
    try {
      await api(`import/invitations/${inv.id}/accept`, { method: 'POST' });
      return true;
    } catch (err) {
      notifyError(t('{repo} : {message}', { repo: inv.repo, message: err.message }));
      button.disabled = false;
      button.textContent = t('Accepter');
      return false;
    }
  };
  const rows = invitations.map((inv) => {
    const button = h('button', { class: 'button small', type: 'button', disabled: inv.expired }, inv.expired ? t('Expirée') : t('Accepter'));
    button.addEventListener('click', async () => {
      if (await accept(inv, button)) {
        notify(t('Invitation acceptée : {repo}', { repo: inv.repo }), { tone: 'ok' });
        reload();
        loadInvitations();
      }
    });
    const rights = inv.permissions ? ` · ${t('droit {permission}', { permission: inv.permissions })}` : '';
    return {
      inv,
      button,
      el: h('li', { class: 'invite' },
        h('div', {}, h('strong', {}, inv.repo), inv.gladys ? null : h('span', { class: 'badge' }, t('pas gladys-…')),
          h('div', { class: 'muted small' }, [
            inv.inviter ? t('invité par {name}', { name: inv.inviter }) : t('invitation'),
            rights,
            inv.private ? ` · ${t('privé')}` : '',
            inv.createdAt ? ` · ${t('le {date}', { date: formatDate(inv.createdAt) })}` : '',
          ].join(''))),
        h('div', { class: 'invite-actions' }, inv.url ? extLink(inv.url, t('Voir')) : null, button)),
    };
  });
  const open = rows.filter((r) => !r.inv.expired && r.inv.gladys);
  const all = open.length > 1
    ? h('button', { class: 'button button-primary', type: 'button' }, icon('download'), t('Accepter les {n} invitations gladys-…', { n: open.length }))
    : null;
  all?.addEventListener('click', async () => {
    all.disabled = true;
    let ok = 0;
    for (const [i, r] of open.entries()) {
      // A short pause between two accepts: GitHub limits writes close together.
      if (i) await new Promise((resolve) => setTimeout(resolve, 1500));
      all.textContent = t('Acceptation {done} / {total}…', { done: i + 1, total: open.length });
      if (await accept(r.inv, r.button)) ok += 1;
    }
    notify(t('{ok} invitation(s) acceptée(s) sur {total}.', { ok, total: open.length }), { tone: ok === open.length ? 'ok' : 'warn' });
    reload();
    loadInvitations();
  });
  return h('div', {}, intro, h('ul', { class: 'invite-list' }, rows.map((r) => r.el)), all ? h('div', { class: 'import-foot' }, all) : null);
}

/** Checkboxes of the repositories to import, then the import in batches of 10. */
function importChooser(found, refresh) {
  // gladys-… repositories not offered (no manifest, read error): listed, never silently dropped.
  const skipped = found.skipped?.length
    ? h('details', { class: 'small import-skipped' },
        h('summary', {}, tn(found.skipped.length, '{n} dépôt non proposé : voir pourquoi', '{n} dépôts non proposés : voir pourquoi')),
        h('ul', {}, found.skipped.map((s) => h('li', {}, tParts('{repo} : {message}', { repo: h('strong', {}, s.repo), message: ts(s.reason) })))))
    : null;
  const shared = found.scope === 'shared';
  const seen = found.seen ?? 0;
  const offered = found.candidates.length;
  const notOffered = found.skipped?.length ?? 0;
  // Counts that add up: seen = offered + not offered (+ imported since the list was read).
  const counts = t('{seen} : {details}.', {
    seen: shared
      ? tn(seen, 'Votre jeton voit {n} dépôt gladys-… d’autres comptes', 'Votre jeton voit {n} dépôts gladys-… d’autres comptes')
      : tn(seen, 'Il y a {n} dépôt gladys-…', 'Il y a {n} dépôts gladys-…'),
    details: [
      t('{n} à importer', { n: offered }),
      `${tn(notOffered, '{n} non proposé', '{n} non proposés')}${notOffered ? ` ${t('(raison en bas)')}` : ''}`,
      found.imported ? tn(found.imported, '{n} importé depuis', '{n} importés depuis') : null,
    ].filter(Boolean).join(', '),
  });
  const intro = h('div', {},
    h('p', { class: 'muted small' },
      shared
        ? t('Dépôts d’autres comptes que {owner} sur lesquels votre jeton GitHub peut pousser (collaborateur, membre d’une organisation). Ils seront marqués « Collaborateur » dans la liste.', { owner: found.owner })
        : t('Dépôts de {owner} pas encore suivis ici. Une intégration déjà publiée sera annoncée comme mise à jour.', { owner: found.owner })),
    h('p', { class: 'small' }, counts, ' ',
      h('span', { class: 'muted' }, found.fetchedAt ? `${t('Liste de {time}.', { time: fmtTime(found.fetchedAt) })} ` : ''),
      refresh ? h('button', { class: 'button button-ghost small', type: 'button', onclick: refresh }, t('Actualiser')) : null),
    found.truncated
      ? h('div', { class: 'alert alert-warn small' },
          t('Liste coupée : GitHub montre plus de {max} dépôts à ce jeton, les suivants ne sont pas lus. Certaines intégrations peuvent donc manquer ici.', { max: found.maxRepos ?? 3000 }))
      : null);
  const fineGrained = shared && found.fineGrained
    ? h('div', { class: 'alert alert-warn small' },
        t('Votre jeton GitHub est fine-grained : GitHub ne lui montre que les dépôts de son propriétaire, jamais ceux d’autres comptes. Pour voir les dépôts en collaboration, utilisez un jeton classique (ghp_…) avec les scopes repo et workflow (voir le README, « Accepter les invitations »).'))
    : null;
  if (!found.candidates.length) {
    return h('div', {}, intro, fineGrained,
      emptyState('inbox', t('Rien à importer'), shared
        ? t('Aucune autre intégration Gladys avec vos droits : voyez aussi l’onglet « Invitations ».')
        : t('Toutes les intégrations Gladys de {owner} sont déjà dans la liste.', { owner: found.owner })),
      skipped);
  }
  // Removed from « Mes intégrations » on purpose (« Retirer »): offered, but not checked.
  const boxes = found.candidates.map((c) => ({ c, input: h('input', { type: 'checkbox', checked: !c.removed }) }));
  // Filter of the list: hides rows, never unchecks them.
  const filter = h('input', {
    type: 'search',
    placeholder: t('Filtrer la liste…'),
    'aria-label': t('Filtrer la liste'),
    oninput: (e) => {
      const q = normalize(e.target.value.trim());
      for (const b of boxes) b.input.closest('li').hidden = Boolean(q) && !normalize(`${b.c.displayName} ${b.c.owner}/${b.c.repoName}`).includes(q);
      refreshLabel();
    },
  });
  const secret = h('input', { type: 'checkbox' });
  const go = h('button', { class: 'button button-primary', type: 'button' }, icon('download'), h('span', {}, ''));
  const goText = go.lastChild;
  const counter = h('span', { class: 'muted small' });
  const shown = (b) => !b.input.closest('li')?.hidden;
  const refreshLabel = () => {
    const n = boxes.filter((b) => b.input.checked).length;
    // Checked rows hidden by the filter are imported too: said, never a surprise.
    const hiddenChecked = boxes.filter((b) => b.input.checked && !shown(b)).length;
    goText.textContent = n ? (n > 1 ? t('Importer les {n} dépôts', { n }) : t('Importer le dépôt')) : t('Rien de coché');
    counter.textContent = `${tn(n, '{n} / {total} coché', '{n} / {total} cochés', { total: boxes.length })}${hiddenChecked
      ? ` ${tn(hiddenChecked, '(dont {n} masqué par le filtre)', '(dont {n} masqués par le filtre)')}`
      : ''}`;
    go.disabled = !n;
  };
  // « Tout cocher » / « Tout décocher »: the rows shown by the filter only.
  const checkAll = (value) => () => {
    for (const b of boxes) if (shown(b)) b.input.checked = value;
    refreshLabel();
  };
  for (const b of boxes) b.input.addEventListener('change', refreshLabel);
  go.addEventListener('click', async () => {
    const nav = navId();
    const repos = boxes.filter((b) => b.input.checked).map((b) => `${b.c.owner}/${b.c.repoName}`);
    go.disabled = true;
    for (const b of boxes) b.input.disabled = true;
    const progress = h('progress', { class: 'import-progress', max: repos.length, value: 0 });
    counter.replaceWith(progress);
    // Small batches: a long request could be cut, and every repository gets its line.
    const results = [];
    for (let i = 0; i < repos.length; i += 10) {
      const batch = repos.slice(i, i + 10);
      goText.textContent = t('Import en cours… {done} / {total}', { done: Math.min(i + batch.length, repos.length), total: repos.length });
      try {
        const done = await api('import', { method: 'POST', body: { repos: batch, claudeSecret: secret.checked } });
        results.push(...done.results);
        // GitHub limit reached: the next batches are not sent (every call would fail).
        if (done.stopped) {
          results.push(...repos.slice(i + 10).map((repo) => ({ repo, status: 'error', notTried: true, message: t('non tenté : {reason}', { reason: ts(done.stopped) }) })));
          break;
        }
      } catch (err) {
        results.push(...batch.map((repo) => ({ repo, status: 'error', message: err.message })));
      }
      progress.value = Math.min(i + batch.length, repos.length);
    }
    const count = (status) => results.filter((r) => r.status === status).length;
    const errors = count('error');
    const notTried = results.filter((r) => r.notTried).length;
    notify(
      [
        t('{imported} importé(s), {skipped} déjà présent(s), {errors} en erreur{notTried}.', {
          imported: count('imported'),
          skipped: count('skipped'),
          errors,
          notTried: notTried
            ? ` ${tn(notTried,
              '(dont {n} non tenté : relancez l’import après la remise à zéro, les dépôts déjà importés seront ignorés)',
              '(dont {n} non tentés : relancez l’import après la remise à zéro, les dépôts déjà importés seront ignorés)')}`
            : '',
        }),
        ...results.map((r) => `${r.status === 'imported' ? '✓' : r.status === 'skipped' ? '–' : '✗'} ${t('{repo} : {message}', { repo: r.repo, message: ts(r.message) })}`),
      ].join('\n'),
      { title: t('Import'), tone: errors ? 'warn' : 'ok' },
    );
    // Another page opened during the import (the panel closed with it): the result is in the notice only.
    if (nav !== navId()) return;
    closeImport();
    showMine();
  });
  refreshLabel();
  return h(
    'div',
    {},
    intro,
    fineGrained,
    boxes.length > 8 ? filter : null,
    h('div', { class: 'import-tools' },
      counter,
      h('button', { class: 'button button-ghost small', type: 'button', onclick: checkAll(true) }, t('Tout cocher')),
      h('button', { class: 'button button-ghost small', type: 'button', onclick: checkAll(false) }, t('Tout décocher'))),
    h('ul', { class: 'import-list' }, boxes.map(({ c, input }) =>
      h('li', {}, h('label', {}, input, h('strong', {}, c.displayName),
        c.removed ? h('span', { class: 'badge badge-warn', title: t('Retiré de « Mes intégrations » : cochez-le pour le reprendre') }, t('Retiré')) : null,
        h('span', { class: 'muted small' }, `${c.owner}/${c.repoName}${c.version ? ` · v${c.version}` : ''}${c.private ? ` · ${t('privé')}` : ''}`))))),
    skipped,
    h('label', { class: 'small import-secret' }, secret, ' ', t('Enregistrer mon jeton Claude comme secret CLAUDE_CODE_OAUTH_TOKEN des dépôts qui ont claude.yml (remplace le secret actuel)')),
    h('div', { class: 'import-foot' }, go),
  );
}
