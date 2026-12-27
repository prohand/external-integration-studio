// -----------------------------------------------------------------------------
// « Issues et PR » page, and its counter in the menu.
// -----------------------------------------------------------------------------

import { api, ask, emptyState, errorBox, extLink, h, icon, keepFocus, keyed, navId, notify, notifyError, pageHead, setView, skeleton, statTiles } from '../ui.js';
import { currentUser } from '../auth.js';
import { fmtTime, normalize } from './shared.js';
import { locale, t, tn, ts } from '../i18n.js';

// « Issues et PR »: open issues and pull requests of the integrations (GitHub search, kept 5 minutes on the server).
// scope 'own' by default: my repositories, those in collaboration one choice away.
const threads = { data: null, kind: 'all', search: '', bots: false, scope: 'own' };

/** Waiting for an answer: a person's issue or pull request without any comment yet. */
const threadUnanswered = (th) => !th.bot && th.comments === 0;

export async function loadThreads({ refresh = false } = {}) {
  threads.data = await api(`threads${refresh ? '?refresh=1' : ''}`);
  renderThreadsBadge();
  return threads.data;
}

/** Forgets the list (logout, another user, read again). */
export function resetThreads() {
  threads.data = null;
  threads.search = '';
  renderThreadsBadge();
}

/** In the chosen repositories (Les miens / En collaboration / Tous). */
function threadInScope(th, scope = threads.scope) {
  if (scope === 'all') return true;
  const own = !threads.data?.owner || th.repo.split('/')[0].toLowerCase() === threads.data.owner.toLowerCase();
  return scope === 'own' ? own : !own;
}

/** Counter in the menu: what waits for an answer, in the chosen repositories. */
function renderThreadsBadge() {
  const badge = document.getElementById('threads-badge');
  if (!badge) return;
  const n = threads.data ? threads.data.items.filter((th) => threadInScope(th) && threadUnanswered(th)).length : 0;
  badge.hidden = !n;
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.title = t('{n} sans réponse', { n });
}

/** « il y a 3 j » */
function timeAgo(iso) {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 3600) return t('il y a {n} min', { n: Math.max(1, Math.round(s / 60)) });
  if (s < 86400) return t('il y a {n} h', { n: Math.round(s / 3600) });
  if (s < 86400 * 60) return t('il y a {n} j', { n: Math.round(s / 86400) });
  return t('il y a {n} mois', { n: Math.round(s / (86400 * 30)) });
}

function threadMatches(th, { ignoreKind = false } = {}) {
  if (!threads.bots && th.bot) return false;
  if (!threadInScope(th)) return false;
  if (!ignoreKind) {
    if (threads.kind === 'issue' && th.kind !== 'issue') return false;
    if (threads.kind === 'pr' && th.kind !== 'pr') return false;
    if (threads.kind === 'unanswered' && !threadUnanswered(th)) return false;
  }
  const q = normalize(threads.search.trim());
  return !q || [th.title, th.repo, th.displayName, th.author, ...th.labels.map((l) => l.name)].some((v) => normalize(v).includes(q));
}

/** « Demander à Claude »: an @claude comment on the issue or pull request (repositories with claude.yml). */
function askCell(th) {
  if (th.bot || !th.claude) return null;
  if (th.asked) return h('span', { class: 'badge thread-asked', title: t('Demandé à Claude le {when}', { when: new Date(th.asked).toLocaleString(locale) }) }, t('Demandé à Claude'));
  if (currentUser()?.role === 'viewer') return null;
  return h('button', {
    class: 'button small thread-ask',
    type: 'button',
    title: th.kind === 'pr'
      ? t('Claude relit cette pull request et dit ce qui va et ce qui ne va pas (il ne la fusionne pas)')
      : t('Claude répond à l’auteur ; pour un bug qu’il retrouve, il ouvre une pull request'),
    onclick: async (e) => {
      const button = e.currentTarget;
      const question = th.kind === 'pr'
        ? t('Demander à Claude de relire cette pull request ?')
        : t('Demander à Claude de répondre à cette issue (et corriger si c’est un bug) ?');
      const ref = t('{ref} : {title}', { ref: `${th.repo}#${th.number}`, title: th.title });
      const how = t('Un commentaire « @claude … » y est posté avec votre jeton GitHub ; Claude travaille sur l’abonnement du dépôt.');
      if (!(await ask(`${question}\n${ref}\n${how}`, { ok: t('Demander à Claude') }))) return;
      button.disabled = true;
      try {
        const done = await api('threads/ask', { method: 'POST', body: { integrationId: th.integrationId, number: th.number } });
        if (done.simulated) notify(t('Mode simulation : rien n’a été posté.'), { tone: 'warn' });
        else {
          th.asked = done.at;
          notify(t('Demande envoyée à Claude : sa réponse arrivera sur GitHub.'), { tone: 'ok' });
        }
        renderThreadsList();
      } catch (err) {
        notifyError(err.message);
        button.disabled = false;
      }
    },
  }, t('Demander à Claude'));
}

function threadRow(th) {
  const kindLabel = th.kind === 'pr' ? (th.draft ? t('PR brouillon') : t('Pull request')) : t('Issue');
  return h(
    'li',
    { class: `thread${threadUnanswered(th) ? ' is-unanswered' : ''}` },
    h('span', { class: `thread-kind thread-${th.kind}${th.draft ? ' is-draft' : ''}`, title: kindLabel }, th.kind === 'pr' ? 'PR' : t('Issue')),
    h(
      'div',
      { class: 'thread-main' },
      h('div', { class: 'thread-title' },
        extLink(th.url, th.title),
        ...th.labels.map((l) => {
          const badge = h('span', { class: 'badge thread-label' }, l.name);
          if (l.color) badge.style.setProperty('--label', `#${l.color}`); // CSSOM: allowed by the CSP (no style attribute)
          return badge;
        })),
      h('div', { class: 'thread-meta muted small' },
        h('a', { href: `#/suivi/${th.integrationId}` }, th.displayName),
        ` · ${th.repo}#${th.number} · ${th.author}${th.bot ? ` ${t('(robot)')}` : ''} · ${timeAgo(th.updatedAt)}`),
    ),
    askCell(th),
    h('span', { class: `thread-comments${th.comments ? '' : ' is-zero'}`, title: tn(th.comments, '{n} commentaire', '{n} commentaires') },
      icon('message', 14), String(th.comments)),
  );
}

function renderThreadsList() {
  if (document.getElementById('threads-list') && threads.data) keepFocus(drawThreadsList);
}

function drawThreadsList() {
  const host = document.getElementById('threads-list');
  const base = threads.data.items.filter((th) => threadMatches(th, { ignoreKind: true }));
  const counts = {
    all: base.length,
    issue: base.filter((th) => th.kind === 'issue').length,
    pr: base.filter((th) => th.kind === 'pr').length,
    unanswered: base.filter(threadUnanswered).length,
  };
  const tabs = document.getElementById('threads-tabs');
  if (tabs) {
    tabs.replaceChildren(
      ...[['all', t('Tout')], ['issue', t('Issues')], ['pr', t('Pull requests')], ['unanswered', t('Sans réponse')]].map(([key, label]) =>
        keyed(`threads-tab:${key}`, h('button', {
          type: 'button',
          class: 'seg-item',
          'aria-pressed': String(threads.kind === key),
          onclick: () => {
            threads.kind = key;
            renderThreadsList();
          },
        }, label, h('span', { class: 'seg-count' }, String(counts[key])))),
      ),
    );
  }
  const shown = threads.data.items.filter((th) => threadMatches(th));
  host.replaceChildren(
    shown.length
      ? h('ul', { class: 'threads' }, shown.map(threadRow))
      : emptyState('inbox', t('Rien à afficher'), threads.data.items.length ? t('Aucune issue ni pull request avec ces filtres.') : t('Aucune issue ni pull request ouverte sur vos intégrations.')),
  );
}

export async function showThreads() {
  const nav = navId();
  const refresh = h(
    'button',
    {
      class: 'button',
      type: 'button',
      onclick: async (e) => {
        const button = e.currentTarget;
        button.disabled = true;
        try {
          await loadThreads({ refresh: true });
          if (nav === navId()) showThreads();
        } catch (err) {
          notifyError(err.message);
          button.disabled = false;
        }
      },
    },
    icon('refresh'),
    t('Actualiser'),
  );
  const head = () =>
    pageHead({
      title: t('Issues et pull requests'),
      intro: t('Les issues et pull requests ouvertes de vos intégrations (vos dépôts et ceux en collaboration). Lues avec la recherche GitHub, qui a son propre quota : la limite de 5 000 appels par heure n’est pas entamée.'),
      actions: [refresh],
    });
  if (!threads.data) {
    setView(head(), skeleton('rows', t('Lecture des issues et pull requests…'), { shown: true }));
    try {
      await loadThreads();
    } catch (err) {
      if (nav === navId()) setView(head(), errorBox(err.message));
      return;
    }
    if (nav !== navId()) return; // another page opened meanwhile
  }
  const d = threads.data;
  const scoped = d.items.filter((th) => threadInScope(th));
  const people = scoped.filter((th) => !th.bot);
  const search = keyed('threads:search', h('input', {
    type: 'search',
    placeholder: t('Rechercher (titre, dépôt, auteur, étiquette…)'),
    'aria-label': t('Rechercher'),
    value: threads.search,
    oninput: (e) => {
      threads.search = e.target.value;
      renderThreadsList();
    },
  }));
  const select = (key, value, options, onchange, label) =>
    keyed(key, h('select', { 'aria-label': label, onchange: (e) => { onchange(e.target.value); renderThreadsList(); } },
      options.map(([v, text]) => h('option', { value: v, selected: v === value }, text))));
  setView(
    head(),
    d.warning ? h('div', { class: 'alert alert-warn' }, ts(d.warning)) : null,
    statTiles([
      { label: t('Issues ouvertes'), value: String(people.filter((th) => th.kind === 'issue').length) },
      { label: t('Pull requests ouvertes'), value: String(people.filter((th) => th.kind === 'pr').length) },
      { label: t('Sans réponse'), value: String(scoped.filter(threadUnanswered).length), tone: scoped.some(threadUnanswered) ? 'warn' : 'ok' },
      { label: t('Robots (Dependabot…)'), value: String(scoped.length - people.length) },
    ]),
    h('div', { class: 'toolbar threads-toolbar' },
      h('div', { id: 'threads-tabs', class: 'seg', role: 'group', 'aria-label': t('Type') }),
      search,
      keyed('threads:scope', h('select', {
        'aria-label': t('Dépôts'),
        onchange: (e) => {
          threads.scope = e.target.value;
          renderThreadsBadge();
          showThreads(); // the tiles follow the chosen repositories too
        },
      }, [['own', t('Les miens')], ['shared', t('En collaboration')], ['all', t('Tous les dépôts')]].map(([v, text]) =>
        h('option', { value: v, selected: v === threads.scope }, text)))),
      select('threads:bots', threads.bots ? 'show' : 'hide', [['hide', t('Robots masqués')], ['show', t('Robots affichés')]], (v) => { threads.bots = v === 'show'; }, t('Robots')),
    ),
    h('div', { id: 'threads-list', class: 'threads-box' }),
    h('p', { class: 'muted small' },
      t('Lu à {time} (gardé 5 minutes).', { time: fmtTime(d.fetchedAt) }),
      d.partial ? ` ${t('Liste partielle : GitHub limite la recherche à 300 résultats par compte.')}` : '',
      d.hiddenTracking
        ? ` ${tn(d.hiddenTracking, '{n} issue de suivi de l’appli (demandes à Claude) non affichée.', '{n} issues de suivi de l’appli (demandes à Claude) non affichées.')}`
        : ''),
  );
  renderThreadsList();
}
