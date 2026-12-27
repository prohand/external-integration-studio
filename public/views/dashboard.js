// -----------------------------------------------------------------------------
// Dashboard: the ideas of the tracker in columns, the batch bar.
// -----------------------------------------------------------------------------

import { locale, t, tn, ts } from '../i18n.js';
import { api, ask, errorBox, extLink, formatDate, h, keyed, navId, notify, notifyError, pageHead, setView, skeleton } from '../ui.js';
import { BATCH_MAX, categoryLabel, defaultRepoName, normalize, openLaunched, state, statusLabel, writePref } from './shared.js';

// --- dashboard -----------------------------------------------------------------

// The ideas you can launch first, the existing ones last (folded: nothing to do there).
const COLUMNS = [
  { key: 'free', title: t('Libre'), hint: t('Personne ne travaille dessus') },
  { key: 'progress', title: t('En cours'), hint: t('Quelqu’un travaille dessus') },
  { key: 'exists', title: t('Existe'), hint: t('Publiée, native ou déjà dans le store') },
];

const PRIO_RANK = { P1: 1, P2: 2, P3: 3, P4: 4 };

/** Put aside with « Masquer » (per account, see /api/ideas/hidden). */
function isHidden(item) {
  return Boolean(state.dashboard?.hidden?.includes(item.key));
}

function matches(item) {
  if (!state.showHidden && isHidden(item)) return false;
  if (state.category && !item.categories?.includes(state.category)) return false;
  if (!state.search) return true;
  const haystack = normalize(
    [item.name, item.gladysName, item.description, item.repo, item.author, item.rawCategory].join(' '),
  );
  return normalize(state.search)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

function sortItems(key, items) {
  if (key !== 'free') return items;
  return [...items].sort(
    (a, b) =>
      // Possible duplicates of an integration already made: last.
      Number(Boolean(a.similar)) - Number(Boolean(b.similar)) ||
      (PRIO_RANK[a.prio] ?? 9) - (PRIO_RANK[b.prio] ?? 9) ||
      (b.installs ?? 0) - (a.installs ?? 0) ||
      a.name.localeCompare(b.name, locale),
  );
}

function renderCard(item, column) {
  const links = [];
  if (item.docUrl) links.push(extLink(item.docUrl, t('Doc HA')));
  if (item.repo) links.push(extLink(`https://github.com/${item.repo}`, item.repo));

  const hidden = isHidden(item);
  const hideButton =
    column === 'free' || hidden
      ? h(
          'button',
          {
            class: 'button small button-ghost card-quiet',
            type: 'button',
            title: hidden ? t('Remettre cette idée dans la liste') : t('Mettre cette idée de côté (Bluetooth, WebRTC… pas pour maintenant). Bouton « Masquées » pour la revoir.'),
            onclick: (e) => hideIdeas([item.key], !hidden, e.currentTarget, item.name),
          },
          hidden ? t('Réafficher') : t('Masquer'),
        )
      : null;
  return h(
    'article',
    { class: `card card-${column}${state.selection.has(item.key) ? ' card-picked' : ''}${hidden ? ' card-hidden' : ''}` },
    h(
      'div',
      { class: 'card-head' },
      h('h3', {}, item.name),
      item.prio ? h('span', { class: 'badge', title: t('Priorité dans le tracker') }, item.prio) : null,
      column === 'free'
        ? h('label', { class: 'card-pick', title: t('Ajouter au lot') },
            h('input', {
              type: 'checkbox',
              checked: state.selection.has(item.key),
              'aria-label': t('Ajouter {name} au lot', { name: item.name }),
              onchange: (e) => {
                if (e.target.checked && state.selection.size >= BATCH_MAX) {
                  e.target.checked = false;
                  notify(t('{max} idées au plus par lot.', { max: BATCH_MAX }), { tone: 'warn' });
                  return;
                }
                if (e.target.checked) state.selection.set(item.key, item.name);
                else state.selection.delete(item.key);
                e.target.closest('.card').classList.toggle('card-picked', e.target.checked);
                renderBatchBar();
              },
            }),
            h('span', { class: 'small' }, t('Ajouter au lot')))
        : null,
    ),
    h(
      'div',
      { class: 'card-tags' },
      // « Libre » in the « Libre » column: said by the column already.
      column === 'free' && !item.unknownStatus && statusLabel(item.status) === t('Libre') ? null : h(
        'span',
        { class: `badge status${item.unknownStatus ? ' badge-warn' : ''}`, title: item.unknownStatus ? t('Statut inconnu de l’appli') : null },
        statusLabel(item.status),
      ),
      hidden ? h('span', { class: 'badge badge-warn' }, t('Masquée')) : null,
      item.reservedLocally ? h('span', { class: 'badge badge-info' }, t('Réservée ici')) : null,
      item.similar
        ? h('span', { class: 'badge badge-warn', title: t('Même marque que « {name} » ({status})', { name: item.similar.name, status: statusLabel(item.similar.status) }) }, t('Doublon possible'))
        : null,
      (item.categories ?? []).map((c) => h('span', { class: 'badge badge-cat' }, categoryLabel(c))),
      item.noHardware ? h('span', { class: 'badge' }, t('Sans matériel')) : null,
      item.access ? h('span', { class: 'badge' }, item.access) : null,
    ),
    item.description ? h('p', { class: 'card-desc' }, item.description) : null,
    item.gladysName && item.gladysName !== item.name
      ? h(
          'p',
          { class: 'muted small' },
          item.author
            ? t('Côté Gladys : {name} (par {author})', { name: item.gladysName, author: item.author })
            : t('Côté Gladys : {name}', { name: item.gladysName }),
        )
      : item.author
        ? h('p', { class: 'muted small' }, t('Par {author}', { author: item.author }))
        : null,
    (item.notes ?? []).map((note) => h('p', { class: 'note small' }, h('span', { class: 'note-icon', 'aria-hidden': 'true' }, '⚠'), ts(note))),
    h(
      'div',
      { class: 'card-foot' },
      h('span', { class: 'card-links' }, links),
      column === 'free'
        ? h(
            'span',
            { class: 'card-actions' },
            hideButton,
            h('a', { class: 'small card-quiet', href: `#/lancer/${encodeURIComponent(item.key)}` }, t('Personnaliser…')),
            h('button', { class: 'button button-primary', type: 'button', onclick: (e) => quickLaunch(item, e.currentTarget) }, t('Lancer')),
          )
        : hideButton
          ? h('span', { class: 'card-actions' }, hideButton)
          : null,
    ),
  );
}

/** « Masquer » / « Réafficher » one idea or several (kept on the server, per account). */
async function hideIdeas(keys, hide, button, name) {
  if (button) button.disabled = true;
  try {
    const { hidden } = await api('ideas/hidden', { method: 'PUT', body: { keys, hidden: hide } });
    if (state.dashboard) state.dashboard.hidden = hidden; // null: read again on the next visit
    if (hide) {
      for (const k of keys) state.selection.delete(k);
      renderBatchBar();
    }
    renderColumns();
    if (hide) {
      const many = keys.length > 1;
      notify(
        many
          ? t('{n} idées masquées.\nBouton « Masquées » en haut pour les revoir.', { n: keys.length })
          : t('« {name} » masquée.\nBouton « Masquées » en haut pour la revoir.', { name }),
        { tone: 'ok' },
      );
    }
  } catch (err) {
    notifyError(err.message);
    if (button) button.disabled = false;
  }
}

/** Above the columns: show the hidden ideas again, or hide all the free ideas of a search. */
function renderHiddenTools() {
  const host = document.getElementById('hidden-tools');
  const data = state.dashboard;
  if (!host || !data) return;
  const count = data.hidden?.length ?? 0;
  const filtering = Boolean(state.search.trim() || state.category);
  const free = filtering ? data.columns.free.filter((item) => matches(item) && !isHidden(item)) : [];
  // replaceChildren() would write « null »: empty parts dropped first.
  const parts = [
    count
      ? h(
          'button',
          {
            class: `button small${state.showHidden ? ' button-primary' : ' button-ghost'}`,
            type: 'button',
            'aria-pressed': String(state.showHidden),
            title: state.showHidden ? t('Ne plus montrer les idées masquées') : t('Montrer aussi les idées masquées'),
            onclick: () => {
              state.showHidden = !state.showHidden;
              writePref('showHidden', state.showHidden ? '1' : '0');
              renderColumns();
            },
          },
          t('Masquées ({count})', { count }),
        )
      : null,
    free.length
      ? h(
          'button',
          {
            class: 'button small button-ghost',
            type: 'button',
            title: t('Masque toutes les idées « Libre » de cette recherche (Bluetooth, WebRTC…)'),
            onclick: async (e) => {
              const n = free.length;
              if (!(await ask(tn(n, 'Masquer l’idée « Libre » de cette recherche ?', 'Masquer les {n} idées « Libre » de cette recherche ?'), { ok: t('Masquer') }))) return;
              await hideIdeas(free.map((item) => item.key), true, e.currentTarget);
            },
          },
          tn(free.length, 'Masquer cette idée', 'Masquer ces {n} idées'),
        )
      : null,
  ];
  host.replaceChildren(...parts.filter(Boolean));
}

/** One click: everything is filled from the tracker, one confirmation. */
async function quickLaunch(item, button) {
  const s = state.status;
  const simulated = s.dryRun || !s.realLaunch;
  if (!simulated && !s.owner) {
    notify(t('Réglez d’abord un jeton GitHub (le vôtre dans « Mon compte », ou le jeton commun dans « Réglages ») et le compte cible.'));
    return;
  }
  const repo = `${s.owner ?? t('votre-compte')}/${defaultRepoName(item.name)}`;
  const message = simulated
    ? t('Simuler le lancement de « {name} » ? Rien ne sera créé.', { name: item.name })
    : s.claudeTokenSet
      ? t('Lancer « {name} » ?\n\nLe dépôt public {repo} va être créé sur GitHub, avec son issue de suivi, et Claude se met au travail (votre abonnement Claude).\n\nTout est rempli depuis le tracker ; Claude rédige ensuite les descriptions.', { name: item.name, repo })
      : t('Lancer « {name} » ?\n\nLe dépôt public {repo} va être créé sur GitHub, avec son issue de suivi.\n\nTout est rempli depuis le tracker ; Claude rédige ensuite les descriptions.', { name: item.name, repo });
  if (!(await ask(message, { ok: simulated ? t('Simuler') : t('Lancer') }))) return;
  button.disabled = true;
  const nav = navId();
  try {
    const launch = await api('launches/quick', { method: 'POST', body: { ideaKey: item.key } });
    state.dashboard = null;
    openLaunched(nav, `#/suivi/${launch.id}`, item.name);
  } catch (err) {
    notifyError(err.message);
    button.disabled = false;
  }
}

function renderColumns() {
  const data = state.dashboard;
  const host = document.getElementById('columns');
  if (!host || !data) return;
  renderHiddenTools();
  host.replaceChildren(
    ...COLUMNS.map(({ key, title, hint }) => {
      const all = data.columns[key];
      const filtered = sortItems(key, all.filter(matches));
      const shown = filtered.slice(0, state.limits[key]);
      const count = filtered.length === all.length ? `${all.length}` : `${filtered.length} / ${all.length}`;
      // « Existe »: folded unless opened (or a search is typed).
      const folded = key === 'exists' && !state.showExists && !state.search.trim();
      const toggle =
        key === 'exists'
          ? h(
              'button',
              {
                class: 'button small button-ghost',
                type: 'button',
                'aria-expanded': String(!folded),
                onclick: () => {
                  state.showExists = !state.showExists;
                  writePref('showExists', state.showExists ? '1' : '0');
                  renderColumns();
                },
              },
              folded ? t('Afficher') : t('Replier'),
            )
          : null;
      if (folded) {
        return h(
          'section',
          { class: `column column-${key} is-folded`, 'aria-label': title },
          h('header', { class: 'column-head' }, h('h2', {}, title), h('span', { class: 'counter' }, count), toggle),
          h('p', { class: 'muted small' }, t('{hint}\u00a0: rien à lancer ici.', { hint })),
        );
      }
      return h(
        'section',
        { class: `column column-${key}`, 'aria-label': title },
        h('header', { class: 'column-head' }, h('h2', {}, title), h('span', { class: 'counter' }, count), toggle),
        h('p', { class: 'muted small' }, hint),
        shown.length ? shown.map((item) => renderCard(item, key)) : h('p', { class: 'muted' }, t('Aucun résultat.')),
        filtered.length > shown.length
          ? h(
              'button',
              {
                class: 'button',
                type: 'button',
                onclick: () => {
                  state.limits[key] += 60;
                  renderColumns();
                },
              },
              t('Afficher plus ({n} restantes)', { n: filtered.length - shown.length }),
            )
          : null,
      );
    }),
  );
}

function renderDashboard() {
  const data = state.dashboard;
  const categories = state.status?.categories ?? [];

  const search = keyed('dash:search', h('input', {
    type: 'search',
    placeholder: t('Rechercher (nom, description, dépôt…)'),
    value: state.search,
    'aria-label': t('Rechercher'),
    oninput: (e) => {
      state.search = e.target.value;
      resetLimits();
      renderColumns();
    },
  }));

  const select = keyed('dash:category', h(
    'select',
    {
      'aria-label': t('Catégorie'),
      onchange: (e) => {
        state.category = e.target.value;
        resetLimits();
        renderColumns();
      },
    },
    h('option', { value: '' }, t('Toutes les catégories')),
    categories.map((c) => h('option', { value: c.key, selected: state.category === c.key }, categoryLabel(c.key))),
  ));

  const refresh = h(
    'button',
    {
      class: 'button',
      type: 'button',
      onclick: async (e) => {
        const button = e.currentTarget;
        const nav = navId();
        button.disabled = true;
        button.textContent = t('Actualisation…');
        try {
          state.dashboard = await api('refresh', { method: 'POST' });
          if (nav === navId()) renderDashboard();
        } catch (err) {
          // The tracker read last time stays on screen.
          notifyError(t('Actualisation impossible : {message}', { message: err.message }));
          button.disabled = false;
          button.textContent = t('Actualiser');
        }
      },
    },
    t('Actualiser'),
  );

  const totals = h(
    'p',
    { class: 'totals' },
    COLUMNS.map(({ key, title }) => h('span', { class: `total total-${key}` }, h('strong', {}, data.counts[key]), ` ${title.toLowerCase()}`)),
  );

  setView(
    pageHead({
      title: t('Tableau de bord'),
      wide: true,
      intro: t('Choisissez une idée « Libre » et lancez-la. Les idées d’intégrations externes pour Gladys sont classées par état. Une idée absente du tracker : « Nouvelle intégration ».'),
      // An idea of your own, not in the tracker: the same form, empty.
      actions: [
        h('a', { class: 'button button-primary', href: '#/lancer/', title: t('Lancer une intégration qui n’est pas dans le tracker : vous remplissez le nom, les descriptions et le cahier des charges') }, t('Nouvelle intégration')),
      ],
    }),
    h(
      'div',
      { class: 'toolbar' },
      search,
      select,
      refresh,
      h('span', { id: 'hidden-tools', class: 'hidden-tools' }),
      h('span', { class: 'muted small' }, t('Tracker lu le {date}', { date: formatDate(data.fetchedAt) })),
    ),
    data.warning ? h('div', { class: 'alert alert-warn' }, ts(data.warning)) : null,
    totals,
    // Above the columns, stuck to the top while scrolling: always in sight.
    h('div', { id: 'batch-bar' }),
    h('div', { id: 'columns', class: 'columns' }),
  );
  renderColumns();
  renderBatchBar();
}

/**
 * The checks of a batch, when one idea or more has something to read: each idea with its
 * box (checked only when nothing was found; never when its name is taken), what was found,
 * and the links. Resolves with the keys to launch, or null.
 */
function chooseBatch(results) {
  return new Promise((resolve) => {
    const chosen = new Set(results.filter((r) => !r.conflicts.length && !r.warnings.length).map((r) => r.key));
    const go = h('button', { class: 'button button-primary', value: 'ok' });
    const count = () => {
      go.textContent = t('Lancer la sélection ({n})', { n: chosen.size });
      go.disabled = chosen.size < 2;
    };
    const finding = (f, tone) => h('li', { class: `small batch-check-${tone}` }, ts(f.text), f.link ? [' ', extLink(f.link, t('voir'))] : null);
    const dialog = h('dialog', { class: 'dialog batch-check' },
      h('form', { method: 'dialog' },
        h('h2', { class: 'dialog-title' }, t('Avant de lancer le lot')),
        h('p', { class: 'muted small' },
          t('Ces idées ont quelque chose à vérifier : une intégration proche (même marque ou même sigle), un message du forum, ou un nom déjà pris.'),
          ' ',
          t('Elles sont décochées : cochez celles à lancer quand même.')),
        h('ul', { class: 'batch-check-list' }, results.map((r) => {
          const box = h('input', {
            type: 'checkbox',
            checked: chosen.has(r.key),
            disabled: r.conflicts.length > 0,
            onchange: (e) => {
              if (e.target.checked) chosen.add(r.key);
              else chosen.delete(r.key);
              count();
            },
          });
          return h('li', {},
            h('label', { class: 'check-line' }, box, ' ', h('strong', {}, r.name),
              r.conflicts.length ? h('span', { class: 'badge st st-error' }, t('Nom déjà pris')) : r.warnings.length ? h('span', { class: 'badge st st-warning' }, t('À vérifier')) : h('span', { class: 'badge st st-done' }, t('Libre'))),
            r.conflicts.length || r.warnings.length
              ? h('ul', { class: 'batch-check-findings' }, r.conflicts.map((f) => finding(f, 'ko')), r.warnings.map((f) => finding(f, 'warn')))
              : null);
        })),
        h('div', { class: 'dialog-actions' }, h('button', { class: 'button', value: 'cancel' }, t('Annuler')), go)));
    count();
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'ok' ? [...chosen] : null);
      dialog.remove();
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

/** Bar shown while ideas are chosen: launch them together. */
function renderBatchBar() {
  const host = document.getElementById('batch-bar');
  if (!host) return;
  const n = state.selection.size;
  if (!n) {
    // An empty batch: the next one starts from the default choices.
    state.batchAnnounce = undefined;
    state.batchClaude = undefined;
    host.replaceChildren();
    return;
  }
  const s = state.status;
  const simulated = s.dryRun || !s.realLaunch;
  // Drawn again at each idea chosen: what the person ticked or unticked is kept.
  const announce = h('input', {
    type: 'checkbox',
    checked: !simulated && (state.batchAnnounce ?? s.forumAnnounce !== 'manual'),
    disabled: simulated,
    onchange: (e) => { state.batchAnnounce = e.target.checked; },
  });
  const claude = h('input', {
    type: 'checkbox',
    checked: s.claudeTokenSet && (state.batchClaude ?? true),
    disabled: !s.claudeTokenSet,
    onchange: (e) => { state.batchClaude = e.target.checked; },
  });
  // « Démarrer à »: empty = now. The time of this device, sent as a date the server understands.
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const startAt = h('input', {
    type: 'datetime-local',
    'aria-label': t('Démarrer le lot à (vide : tout de suite)'),
    value: state.batchStartAt ?? '',
    min: local(new Date()),
    max: local(new Date(Date.now() + 7 * 24 * 3600_000)),
    oninput: (e) => { state.batchStartAt = e.target.value; },
  });
  const planned = () => {
    const at = startAt.value ? new Date(startAt.value) : null;
    return at && Number.isFinite(at.getTime()) && at.getTime() > Date.now() + 30_000 ? at : null;
  };
  const launch = h('button', {
    class: 'button button-primary',
    type: 'button',
    disabled: n < 2,
    onclick: async (e) => {
      const names = [...state.selection.values()];
      const message = simulated
        ? t('Simuler le lancement de {n} intégrations ?\n\n- {names}\n\nRien ne sera créé.', { n, names: names.join('\n- ') })
        : t('Lancer {n} intégrations ?\n\n- {names}\n\n{n} dépôts publics seront créés sur {owner}, l’un après l’autre.', { n, names: names.join('\n- '), owner: s.owner ?? '?' }) +
          `${announce.checked ? `\n${t('Avant les lancements, un seul message « Je prends : » est posté sur le forum avec la liste (noms vérifiés d’abord).')}` : ''}` +
          `${claude.checked ? `\n\n${t('Claude travaillera sur les {n} dépôts en même temps : cela consomme vite les limites de l’abonnement.', { n })}` : ''}` +
          `${planned() ? `\n\n${t('Les lancements démarreront le {date} : d’ici là, rien n’est créé sur GitHub (le lot se lance ou s’annule depuis sa page).', { date: formatDate(planned().toISOString()) })}` : ''}`;
      const launchButton = e.currentTarget;
      // Each idea checked first (names, close integrations, forum): only when something is
      // found, a list to choose from; else the usual question.
      let keys = [...state.selection.keys()];
      launchButton.disabled = true;
      const label = launchButton.textContent;
      launchButton.textContent = t('Vérification des noms…');
      let checks = [];
      try {
        checks = await api('batches/check', { method: 'POST', body: { ideaKeys: keys } });
      } catch (err) {
        notifyError(t('Vérification impossible : {message}', { message: err.message }));
      } finally {
        launchButton.disabled = false;
        launchButton.textContent = label;
      }
      if (checks.some((r) => r.conflicts.length || r.warnings.length)) {
        keys = await chooseBatch(checks);
        if (!keys) return;
      } else if (!(await ask(message, { ok: planned() ? t('Programmer les {n}', { n }) : t('Lancer les {n}', { n }) }))) {
        return;
      }
      launchButton.disabled = true;
      const nav = navId();
      try {
        const batch = await api('batches', {
          method: 'POST',
          body: { ideaKeys: keys, simulate: simulated, announce: announce.checked, claude: claude.checked, ...(planned() ? { startAt: planned().toISOString() } : {}) },
        });
        state.batchStartAt = '';
        state.selection.clear();
        state.dashboard = null;
        openLaunched(nav, `#/lot/${batch.id}`, t('Lot de lancements'));
      } catch (err) {
        notifyError(err.message);
        launchButton.disabled = false;
      }
    },
  }, n < 2 ? t('Choisissez au moins 2 idées') : t('Lancer le lot ({n})', { n }));
  host.replaceChildren(
    h('div', { class: 'batch-bar' },
      h('div', { class: 'batch-bar-main' },
        h('strong', {}, tn(n, '{n} idée dans le lot', '{n} idées dans le lot')),
        h('span', { class: 'muted small' }, [...state.selection.values()].join(', ')),
      ),
      h('label', { class: 'check-line small' }, announce, ` ${t('Un message « Je prends : » sur le forum avant les lancements')}`),
      h('label', { class: 'check-line small' }, claude, ` ${t('Confier à Claude')}`),
      h('label', { class: 'check-line small batch-start', title: t('Vide : tout de suite. Pratique pour la nuit, ou juste après la remise à zéro de l’abonnement Claude. 7 jours à l’avance au plus.') }, `${t('Démarrer à')} `, startAt),
      h('button', {
        class: 'button small',
        type: 'button',
        onclick: () => {
          state.selection.clear();
          renderColumns();
          renderBatchBar();
        },
      }, t('Vider')),
      launch,
    ),
  );
}



function resetLimits() {
  state.limits = { free: 60, progress: 60, exists: 60 };
}

export async function showDashboard() {
  const nav = navId();
  if (!state.dashboard) {
    setView(pageHead({ title: t('Tableau de bord'), wide: true }), skeleton('board', t('Lecture du tracker…'), { shown: true }));
    let data;
    try {
      data = await api('dashboard');
    } catch (err) {
      if (nav !== navId()) return;
      setView(
        errorBox(err.message),
        h('button', { class: 'button', type: 'button', onclick: showDashboard }, t('Réessayer')),
      );
      return;
    }
    if (nav !== navId()) return; // another page opened meanwhile
    state.dashboard = data;
  }
  renderDashboard();
}
