// -----------------------------------------------------------------------------
// « Mes intégrations » page: the page itself, the « À faire » block,
// the reminders and the forum batches.
// -----------------------------------------------------------------------------

import { api, ask, errorBox, extLink, formatDate, h, hold, icon, isLoggedOut, keepFocus, keyed, navId, notify, notifyError, pageHead, release, setView, skeleton } from '../ui.js';
import { authDisabled } from '../auth.js';
import { forumMismatch, MINE_SORTS, OVERALL_LABELS, readPref, state, statusBadge, writePref } from './shared.js';
import { closeStream } from './dev.js';
import { canAskFeatures, canFinish, claudeRepos, claudeStopped, claudeTarget, finishMany, mine, mineMatches, renderMineList, runBatch, toComplete, TYPE_LABELS_PLURAL, unqueue } from './mine-list.js';
import { closeImport, showImport } from './import.js';
import { branchesReading, branchesSummary, branchesToSort, deleteBranches, deletionProgress, followDeletion, loadBranches, renderBranches, safeBranches } from './branches.js';
import { onServices, serviceProblem } from './services.js';
import { actionsBehindOf, actionsToUpdate, loadActions, renderActions, updateActions } from './actions.js';
import { followRequests, markSeen, renderRequests, requestsOf, requestsSummary, unseenDone } from './requests.js';
import { claudeLimited, hm as hourMinute, onQuota, openQuotaPop, quotaShort, resetWhen, subscriptionName } from './quota.js';
import { locale, t, tn, tParts } from '../i18n.js';

let featuresTimer = null;

/**
 * Features of the repositories. The server answers within a few seconds with what it
 * knows, and reads the rest in the background (hundreds of repositories take minutes):
 * asked again every 4 seconds while it reads, the progress shown above the list.
 */
export async function loadMineFeatures({ force = false, again = false } = {}) {
  if (!mine.list.some((i) => !i.simulate && i.repoCreated)) return;
  clearTimeout(featuresTimer);
  try {
    const { features, progress } = await api(`features?progress=1${force ? '&force=1' : ''}`);
    mine.features = features;
    mine.featuresProgress = progress;
    mine.featuresError = null;
  } catch (err) {
    mine.featuresError = err.message;
    mine.featuresProgress = null;
  }
  const onPage = () => location.hash.startsWith('#/mes-integrations') && !isLoggedOut();
  if (mine.featuresProgress) {
    mine.featuresUnread = new Set();
    featuresTimer = setTimeout(() => onPage() && loadMineFeatures(), 4000);
  } else {
    // A repository created while the page loaded has no answer yet: asked once more a bit
    // later (only it is read, the others are kept by the server), then « non lu ».
    const unread = mine.list.filter((i) => !i.simulate && i.repoCreated && !mine.features[i.id]);
    mine.featuresUnread = again || mine.featuresError ? new Set(unread.map((i) => i.id)) : new Set();
    if (unread.length && !again && !mine.featuresError) featuresTimer = setTimeout(() => onPage() && loadMineFeatures({ again: true }), 15_000);
  }
  renderMineList();
}

export async function showMine() {
  const nav = navId();
  closeStream();
  closeImport();
  const refreshButton = h(
    'button',
    {
      class: 'button',
      type: 'button',
      onclick: async (e) => {
        const button = e.currentTarget;
        button.disabled = true;
        try {
          mine.list = await api('launches');
          renderMineList();
          api('batches').then((batches) => document.getElementById('mine-batches') && mine.drawBatches?.(batches)).catch(() => {});
          await loadMineFeatures({ force: true });
          renderForumBatch();
          renderWatchReminders();
          loadInvitations();
          loadBranches({ force: true });
          loadActions({ force: true });
        } catch (err) {
          notifyError(err.message);
        } finally {
          button.disabled = false;
        }
      },
    },
    icon('refresh'),
    t('Actualiser'),
  );
  const importButton = h(
    'button',
    {
      id: 'import-button',
      class: 'button button-primary',
      type: 'button',
      'aria-expanded': 'false',
      'aria-haspopup': 'dialog',
      title: t('Ajouter des intégrations Gladys de GitHub pas lancées depuis l’appli : votre compte, les dépôts où vous êtes collaborateur, vos invitations'),
      onclick: showImport,
    },
    icon('download'),
    t('Importer'),
  );
  // « Jeton Claude » for the repositories shown (filters and tab), those with claude.yml.
  const tokenButton = keyed('secret:shown', h(
    'button',
    {
      class: 'button',
      type: 'button',
      title: t('Enregistre votre jeton Claude comme secret CLAUDE_CODE_OAUTH_TOKEN des dépôts affichés (filtres et onglet) qui ont claude.yml. Remplace le secret actuel.'),
      onclick: (e) => {
        const list = mine.list.filter((i) => mineMatches(i) && i.claude && claudeTarget(i));
        if (!list.length) {
          notify(t('Aucun dépôt affiché n’a claude.yml : « Brancher Claude » sur la ligne d’abord.'), { tone: 'warn' });
          return;
        }
        claudeRepos('secret', list, e.currentTarget);
      },
    },
    icon('key'),
    t('Jeton Claude'),
  ));
  const head = () => pageHead({ title: t('Mes intégrations'), actions: [refreshButton, tokenButton, importButton], meta: h('span', { id: 'mine-meta' }) });
  setView(head(), skeleton('rows'));
  let list;
  try {
    list = await api('launches');
  } catch (err) {
    if (nav === navId()) setView(head(), errorBox(err.message));
    return;
  }
  if (nav !== navId()) return; // another page opened meanwhile
  // Owner unknown (GitHub did not answer at login): asked again, or the « Les miens » filter would keep everything.
  if (!state.status?.owner) state.status = await api('status').catch(() => state.status);
  const batches = await api('batches').catch(() => []);
  if (nav !== navId()) return;
  mine.list = list;
  mine.owner = state.status?.owner ?? null;
  // Above the list (at the bottom, hundreds of integrations had to be scrolled first), folded:
  // one line says what is still running; open or closed is remembered in this browser.
  const batchHost = h('div', { id: 'mine-batches' });
  const drawBatches = (batches) => {
    const batchesRunning = batches.filter((b) => !['done', 'cancelled'].includes(b.status) || (b.status === 'done' && !b.simulate && b.progress?.total && b.progress.published < b.progress.total)).length;
    const batchNames = (b) => `${b.launches.slice(0, 3).map((l) => l.displayName).join(', ')}${b.launches.length > 3 ? `… (+${b.launches.length - 3})` : ''}`;
    batchHost.replaceChildren(...(batches.length ? [h('details', { class: 'fold', open: readPref('batchesOpen') === '1', ontoggle: (e) => writePref('batchesOpen', e.currentTarget.open ? '1' : '0') },
        h('summary', {},
          h('strong', {}, t('Lots récents')),
          h('span', { class: 'muted small' }, `${batches.length} · ${batchesRunning ? t('{n} en cours', { n: batchesRunning }) : t('tous terminés')}`)),
        h('ul', { class: 'list' }, batches.map((b) =>
          h('li', {},
            h('span', { class: 'list-main' },
              h('a', { href: `#/lot/${b.id}`, title: b.launches.map((l) => l.displayName).join(', ') }, t('Lot de {n} : {names}', { n: b.launches.length, names: batchNames(b) })),
              h('span', { class: 'muted small' }, ` ${formatDate(b.createdAt)}${b.simulate ? ` · ${t('simulation')}` : ''}`)),
            batchBadge(b)))))] : []));
  };
  mine.drawBatches = drawBatches; // « Actualiser » draws them again
  drawBatches(batches);
  const refilter = () => {
    mine.page = 0;
    renderMineList();
  };
  const search = h('input', {
    type: 'search',
    placeholder: t('Nom, dépôt, personne…'),
    value: mine.search,
    'aria-label': t('Rechercher par nom, dépôt ou personne'),
    oninput: (e) => {
      mine.search = e.target.value;
      refilter();
    },
  });
  const typeSelect = h(
    'select',
    { 'aria-label': t('Type'), onchange: (e) => { mine.type = e.target.value; refilter(); } },
    h('option', { value: '' }, t('Type : tous')),
    Object.entries(TYPE_LABELS_PLURAL).map(([key, label]) => h('option', { value: key, selected: mine.type === key }, label)),
  );
  const scopeSelect = h(
    'select',
    { id: 'mine-scope', 'aria-label': t('Dépôts'), onchange: (e) => { mine.scope = e.target.value; refilter(); } },
    h('option', { value: '' }, t('Dépôts : tous')),
    h('option', { value: 'own', selected: mine.scope === 'own' }, t('Les miens')),
    h('option', { value: 'shared', selected: mine.scope === 'shared' }, t('En collaboration')),
  );
  const SORT_LABELS = { '': t('Tri : plus récentes'), name: t('Tri : nom'), status: t('Tri : état'), release: t('Tri : dernière sortie') };
  const sortSelect = h(
    'select',
    {
      id: 'mine-sort',
      'aria-label': t('Trier la liste'),
      onchange: (e) => { mine.sort = e.target.value; writePref('mineSort', mine.sort); refilter(); },
    },
    MINE_SORTS.map((key) => h('option', { value: key, selected: mine.sort === key }, SORT_LABELS[key])),
  );
  mine.todo = {};
  const why = h(
    'ul',
    { class: 'todo-why muted small', hidden: true },
    h('li', {}, h('strong', {}, `${t('Ce qui manque :')} `),
      t('sans déclencheurs ni widgets, une intégration d’appareil ne sert ni dans les scènes ni sur les tableaux de bord (les calendriers et l’IA n’en ont pas). Les textes doivent aussi exister en allemand et en espagnol.')),
    h('li', {}, h('strong', {}, `${t('Demander à Claude :')} `),
      t('met à jour CLAUDE.md du dépôt et écrit à Claude dans l’issue de suivi. Une demande à la fois par abonnement Claude, les autres attendent leur tour. « Redemander à Claude » refait la demande si Claude n’a rien fait.')),
    h('li', {}, h('strong', {}, `${t('Brancher Claude :')} `),
      t('pour un dépôt sans Claude (pas de claude.yml) : ajoute claude.yml, autorise les Actions à ouvrir des pull requests, enregistre votre jeton Claude comme secret et crée l’issue de suivi. Rien ne démarre : « Demander à Claude » ensuite.')),
    h('li', {}, h('strong', {}, `${t('Jeton Claude :')} `),
      t('enregistre votre jeton Claude comme secret CLAUDE_CODE_OAUTH_TOKEN (sur la ligne, ou en haut pour tous les dépôts affichés). Utile après un jeton expiré, ou pour faire travailler Claude sur votre abonnement.')),
    h('li', {}, h('strong', {}, `${t('Relancer Claude :')} `),
      t('quand Claude s’est arrêté (erreur, ou 3 relances automatiques sans finir) : il reprend son travail là où il s’est arrêté.')),
    h('li', {}, h('strong', {}, `${t('Terminer :')} `),
      t('quand Claude a fini, ouvre sa pull request, la fusionne quand la CI est verte, puis publie la nouvelle version. L’appli suit ensuite toute seule ; en lot, un seul message sur le forum.')),
  );
  const todo = h(
    'section',
    { id: 'mine-todo', class: 'todo-box', hidden: true, 'aria-labelledby': 'todo-title' },
    h('div', { class: 'todo-head' },
      h('h2', { id: 'todo-title' }, t('À faire')),
      h('button', { class: 'link-button small', type: 'button', onclick: () => { why.hidden = !why.hidden; } }, t('Comment ça marche ?'))),
    why,
    h('div', { id: 'todo-rows' }),
    h('div', { id: 'watch-reminders', class: 'todo-detail', hidden: mine.todoOpen !== 'watch' }),
    h('div', { id: 'forum-batch', class: 'todo-detail', hidden: mine.todoOpen !== 'forum' }),
    h('div', { id: 'branches-detail', class: 'todo-detail', hidden: mine.todoOpen !== 'branches' }),
    h('div', { id: 'requests-detail', class: 'todo-detail', hidden: mine.todoOpen !== 'requests' }),
    h('div', { id: 'actions-detail', class: 'todo-detail', hidden: mine.todoOpen !== 'actions' }),
  );
  setView(
    head(),
    todo,
    batchHost,
    // Hidden while the list is empty, there as soon as « Actualiser » finds something.
    h('div', { class: 'mine-filters', id: 'mine-filters', hidden: !mine.list.length },
      h('div', { class: 'seg', id: 'mine-tabs', role: 'group', 'aria-label': t('Filtrer par état') }),
      h('div', { class: 'mine-filters-right' }, search, typeSelect, scopeSelect, sortSelect)),
    h('div', { id: 'mine-list' }),
  );
  renderMineList();
  renderForumBatch();
  renderWatchReminders();
  loadMineFeatures();
  loadInvitations();
  loadBranches();
  loadActions();
  api('settings').then((s) => { mine.endMode = s.autoPublish; updateTodo(); }).catch(() => {}); // said on the requests
  followDeletion(); // a deletion of branches still running: its progress again
}

/** Invitations to collaborate waiting on GitHub: a line of « À faire » (silent when GitHub refuses). */
export function loadInvitations() {
  api('import/invitations')
    .then((d) => {
      mine.todo.invites = d.invitations.filter((i) => !i.expired).length;
      updateTodo();
    })
    .catch(() => {});
}

/**
 * « Security alerts » of GitHub's custom Watch: no API can turn it on, so the
 * new repositories are listed here until they are marked as done.
 */
async function renderWatchReminders() {
  const host = document.getElementById('watch-reminders');
  if (!host) return;
  let list;
  try {
    list = await api('watch-reminders');
  } catch (err) {
    host.replaceChildren(errorBox(err.message));
    return;
  }
  mine.todo.watch = list.length;
  updateTodo();
  if (!list.length) {
    host.replaceChildren();
    return;
  }
  const done = async (body, button) => {
    button.disabled = true;
    try {
      await api('watch-reminders/done', { method: 'POST', body });
      renderWatchReminders();
    } catch (err) {
      notifyError(err.message);
      button.disabled = false;
    }
  };
  const n = list.length;
  host.replaceChildren(
    h('section', { class: 'panel' },
      h('h2', {}, tn(n, 'Alertes de sécurité à activer sur GitHub : {n} dépôt', 'Alertes de sécurité à activer sur GitHub : {n} dépôts')),
      h('p', { class: 'muted small' },
        tParts('GitHub ne permet pas de le faire automatiquement (et pas du tout avec un jeton fine-grained). Pour chaque dépôt : ouvrez-le, cliquez sur {watch} → {custom}, cochez {issues}, {prs} et {alerts}, puis {apply}. Cliquez ensuite sur « Fait ».', {
          // GitHub's own (English) button and option names
          watch: h('strong', {}, 'Watch'),
          custom: h('strong', {}, 'Custom'),
          issues: h('strong', {}, 'Issues'),
          prs: h('strong', {}, 'Pull requests'),
          alerts: h('strong', {}, 'Security alerts'),
          apply: h('strong', {}, 'Apply'),
        })),
      h('ul', { class: 'list' }, list.map((r) =>
        h('li', {},
          h('span', { class: 'list-main' },
            h('strong', {}, r.displayName),
            h('span', { class: 'muted small' }, ` ${r.repo}`)),
          h('span', { class: 'row' },
            extLink(r.url, t('Ouvrir le dépôt')),
            h('button', { class: 'button small', type: 'button', onclick: (e) => done({ ids: [r.id] }, e.currentTarget) }, t('Fait')))))),
      n > 1
        ? h('button', {
            class: 'button small',
            type: 'button',
            onclick: async (e) => {
              const button = e.currentTarget;
              if (await ask(t('Marquer les {n} dépôts comme faits ?', { n }))) done({ all: true }, button);
            },
          }, t('Tout marquer comme fait'))
        : null,
    ),
  );
}

const BATCH_TEXTS = {
  reserve: {
    title: (n) => tn(n, 'Annonces sur le forum : {n} intégration à annoncer', 'Annonces sur le forum : {n} intégrations à annoncer'),
    intro: t('Le message « Je prends : » réserve les intégrations lancées.'),
  },
  release: {
    title: (n) => tn(n, 'Sorties à annoncer sur le forum : {n} intégration publiée', 'Sorties à annoncer sur le forum : {n} intégrations publiées'),
    intro: t('Le message de sortie donne la version et le lien de chaque intégration publiée.'),
  },
};

/** One batch message ("Je prends :" or "sorties") for the community topic. */
function batchSection(kind, batch, info) {
  // Releases waiting for the rest of their batch: unchecked, unless nothing else is there.
  const someReady = batch.pending.some((p) => !p.waiting);
  const checkedFirst = (p) => !p.waiting || !someReady;
  const chosen = new Set(batch.pending.filter(checkedFirst).map((p) => p.id));
  const text = h('textarea', { rows: Math.min(14, 4 + batch.pending.length), spellcheck: 'true', 'aria-label': t('Message à poster sur le forum') });
  text.value = batch.message;
  // The text is written once: after a tick or an edit, says what it no longer matches.
  const title = h('h2');
  const mismatch = h('div', { role: 'status' });
  const refresh = () => {
    title.textContent = BATCH_TEXTS[kind].title(chosen.size);
    const { extra, missing } = forumMismatch(text.value, batch.pending, chosen, batch.message);
    const names = (list) => list.map((p) => p.displayName).join(', ');
    const warning = extra.length || missing.length
      ? [
          t('Le message ne correspond plus à la sélection :'),
          extra.length ? t('{names} : encore dans le texte, mais pas coché.', { names: names(extra) }) : null,
          missing.length ? t('{names} : coché, mais absent du texte.', { names: names(missing) }) : null,
          t('Corrigez le texte avant de poster.'),
        ].filter(Boolean).join(' ')
      : '';
    if (mismatch.textContent !== warning) mismatch.replaceChildren(...(warning ? [h('p', { class: 'alert alert-warn' }, warning)] : []));
  };
  text.addEventListener('input', () => {
    if (text.value === batch.message) delete text.dataset.edited;
    else text.dataset.edited = '1';
    refresh();
  });
  refresh();
  const result = h('div');
  const post = h(
    'button',
    {
      class: 'button button-primary',
      type: 'button',
      disabled: !info.connected,
      onclick: async (e) => {
        const nav = navId();
        const count = chosen.size;
        if (!count) return;
        if (!(await ask(tn(count, 'Poster ce message public dans le sujet des intégrations du forum Gladys ({n} intégration) ?', 'Poster ce message public dans le sujet des intégrations du forum Gladys ({n} intégrations) ?'), { ok: t('Poster') }))) return;
        e.target.disabled = true;
        try {
          const done = await api('forum/batch', { method: 'POST', body: { kind, ids: [...chosen], raw: text.value } });
          if (done.simulated) {
            result.replaceChildren(h('p', { class: 'alert alert-warn' }, t('Mode simulation : rien n’a été posté.')));
            e.target.disabled = false;
          } else if (nav === navId()) {
            showMine();
          }
        } catch (err) {
          result.replaceChildren(errorBox(err.message));
          e.target.disabled = false;
        }
      },
    },
    someReady || !batch.pending.length ? t('Poster sur le forum') : t('Poster quand même'),
  );
  const texts = BATCH_TEXTS[kind];
  const early = !someReady && batch.pending.length
    ? h('p', { class: 'alert alert-warn' },
        info.auto
          ? t('Rien à faire : l’appli poste un seul message quand tout le lot sera sorti. En postant maintenant, le reste du lot aura un message à part.')
          : t('Le lot n’est pas fini : attendez qu’il soit sorti pour un seul message. En postant maintenant, le reste du lot aura un message à part.'))
    : null;
  return h(
    'section',
    { class: 'batch' },
    title,
    early,
    h(
      'p',
      { class: 'muted small' },
      tParts('{intro} On annonce par lot dans {topic}. Relisez et modifiez le message avant de le poster.', {
        intro: texts.intro,
        topic: extLink(info.topicUrl, t('le sujet des intégrations candidates')),
      }),
    ),
    h(
      'div',
      { class: 'options' },
      batch.pending.map((p) =>
        h(
          'label',
          { class: 'check-line' },
          h('input', {
            type: 'checkbox',
            checked: checkedFirst(p),
            onchange: (e) => {
              if (e.target.checked) chosen.add(p.id);
              else chosen.delete(p.id);
              refresh();
            },
          }),
          ` ${p.displayName} `,
          h('span', { class: 'muted small' }, p.repo),
          p.waiting ? h('span', { class: 'muted small' }, ` · ${t('attend le reste de son lot ({done} sur {total} sorties)', { done: p.waiting.done, total: p.waiting.total })}`) : null,
        ),
      ),
    ),
    text,
    mismatch,
    info.connected
      ? null
      : h(
          'p',
          { class: 'alert alert-warn' },
          tParts('Connectez d’abord votre compte du forum dans {page} : le message est posté à votre nom.', {
            page: authDisabled() ? h('a', { href: '#/reglages' }, t('Réglages')) : h('a', { href: '#/compte' }, t('Mon compte')),
          }),
        ),
    result,
    h('div', { class: 'form-actions' }, post),
  );
}

async function renderForumBatch() {
  const host = document.getElementById('forum-batch');
  if (!host) return;
  let info;
  try {
    info = await api('forum/batch');
  } catch (err) {
    host.replaceChildren(errorBox(err.message));
    return;
  }
  // « Actualiser »: a message being written is not replaced (posted, the page is drawn again).
  if (!host.querySelector('[data-edited]')) host.replaceChildren(
    ...['reserve', 'release'].filter((kind) => info[kind].pending.length).map((kind) => batchSection(kind, info[kind], info)),
  );
  mine.todo.reserve = info.reserve.pending.length;
  mine.todo.release = info.release.pending.filter((p) => !p.waiting).length;
  mine.todo.waiting = info.release.pending.filter((p) => p.waiting);
  mine.todo.auto = info.auto;
  updateTodo();
}

/** « Lancements en cours », « 4 / 5 publiées », « Tout publié » (not « Terminé » while some are in development). */
function batchBadge(b) {
  if (b.status === 'scheduled') return h('span', { class: 'badge st st-todo', title: t('Les lancements démarreront tout seuls à cette heure') }, t('Programmé : {when}', { when: formatDate(b.startAt) }));
  if (b.status === 'cancelled') return h('span', { class: 'badge st' }, t('Annulé'));
  if (b.status !== 'done') return statusBadge('running', { running: t('Lancements en cours') });
  const p = b.progress;
  if (b.simulate || !p?.total) return statusBadge('done', OVERALL_LABELS);
  if (p.published < p.total) return h('span', { class: 'badge st st-running', title: t('Reste : {names}', { names: p.left.join(', ') }) }, tn(p.published, '{n} / {total} publiée', '{n} / {total} publiées', { total: p.total }));
  return statusBadge('done', { done: t('Tout publié') });
}

/** « leur lot (2 sur 5 sorties) », or « leurs lots » when they belong to several. */
function waitingBatchText(waiting) {
  const totals = new Set(waiting.map((p) => `${p.waiting.done}/${p.waiting.total}`));
  if (totals.size > 1) return t('leurs lots');
  const [{ waiting: w }] = waiting;
  return waiting.length > 1
    ? tn(w.total, 'leur lot ({done} sur {n} sortie)', 'leur lot ({done} sur {n} sorties)', { done: w.done })
    : tn(w.total, 'son lot ({done} sur {n} sortie)', 'son lot ({done} sur {n} sorties)', { done: w.done });
}

// The state of GitHub and Claude is read every 5 minutes: « À faire » follows.
onServices(() => updateTodo());
onQuota(() => updateTodo());

/** « À faire » of « Mes intégrations »: one short line per thing to do, with its button. */
export function updateTodo() {
  if (document.getElementById('todo-rows')) keepFocus(drawTodo);
}

function drawTodo() {
  const box = document.getElementById('mine-todo');
  const rows = document.getElementById('todo-rows');
  if (!box || !rows) return;
  const { watch = 0, reserve = 0, release = 0, invites = 0, waiting = [], auto = false } = mine.todo;
  // Same filters as the list (« Les miens », type, search): the numbers match the tabs below.
  const list = mine.list.filter((i) => mineMatches(i, { ignorePhase: true }));
  const requests = requestsOf(list);
  const activeRequests = requests.filter((r) => r.stage.key !== 'done');
  const doneRequests = unseenDone(requests);
  const queuedList = list.filter((i) => !i.simulate && i.featuresQueued);
  // Requests in progress (queued, Claude at work, pull request, publication) or stopped are
  // followed on their own lines: not « à compléter » again, never asked twice.
  const followed = new Set(requests.filter((r) => !['done', 'error'].includes(r.stage.key)).map((r) => r.integ.id));
  const missingAll = list.filter(toComplete);
  const missing = missingAll.filter((i) => !followed.has(i.id) && !mine.features[i.id].queued);
  const askable = missing.filter((i) => canAskFeatures(i) && !mine.features[i.id].request);
  const reaskable = missing.filter((i) => canAskFeatures(i) && mine.features[i.id].request);
  // No claude.yml: « Brancher Claude » in batch, then « Demander à Claude ».
  const unplugged = missing.filter((i) => !i.claude && claudeTarget(i));
  const manual = missing.length - askable.length - reaskable.length - unplugged.length;
  const finishable = list.filter(canFinish);
  const stopped = list.filter(claudeStopped);
  const branches = branchesToSort(list);
  const behind = actionsBehindOf(list);
  const behindTodo = actionsToUpdate(behind);
  const deleting = deletionProgress();
  const button = (label, onclick, primary = false) => h('button', { class: `button small${primary ? ' button-primary' : ''}`, type: 'button', onclick }, label);
  const showPhase = (phase) => () => {
    mine.phase = phase;
    mine.page = 0;
    renderMineList();
    document.getElementById('mine-list')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  // One detail open at a time; drawn again so every button says the right thing.
  const toggle = (key) => () => {
    mine.todoOpen = mine.todoOpen === key ? null : key;
    updateTodo();
  };
  const queue = (items, again) => async (e) => {
    const b = e.currentTarget;
    const n = items.length;
    const question = again
      ? tn(n, 'Redemander à Claude de compléter {n} intégration déjà demandée ?', 'Redemander à Claude de compléter {n} intégrations déjà demandées ?')
      : tn(n, 'Demander à Claude de compléter {n} intégration ?', 'Demander à Claude de compléter {n} intégrations ?');
    if (!(await ask(question, { ok: again ? t('Redemander') : t('Demander') }))) return;
    hold(b);
    try {
      const done = await api('features/queue', { method: 'POST', body: { ids: items.map((i) => i.id) } });
      notify(
        done.simulated
          ? t('Mode simulation : rien n’a été envoyé.')
          : tn(done.sent, '{n} demande envoyée tout de suite, {queued} en file d’attente : une à la fois par abonnement Claude.', '{n} demandes envoyées tout de suite, {queued} en file d’attente : une à la fois par abonnement Claude.', { queued: done.queued }),
        { tone: done.simulated ? 'warn' : 'ok' },
      );
    } catch (err) {
      notifyError(err.message);
    }
    // Only the queue changed: the list and what is known, not every repository read again.
    mine.list = await api('launches').catch(() => mine.list);
    await loadMineFeatures();
    release(b);
  };
  const finishAll = async (e) => {
    const b = e.currentTarget;
    const n = finishable.length;
    if (!(await ask(tn(n, 'Publier {n} mise à jour faite par Claude ?', 'Publier {n} mises à jour faites par Claude ?'), { ok: t('Terminer') }))) return;
    await runBatch(b, n > 1 ? [{ id: '', displayName: t('Lot'), batch: finishable }] : finishable, finishMany);
  };
  const openable = new Set(); // details with a line now
  const detailButton = (key, label) => {
    openable.add(key);
    return keyed(`todo:${key}`, button(mine.todoOpen === key ? t('Masquer') : label, toggle(key)));
  };
  const line = (tone, strong, text, ...buttons) =>
    h('div', { class: 'todo-row' },
      h('span', { class: `todo-dot dot-${tone}`, 'aria-hidden': 'true' }),
      h('p', {}, h('strong', {}, strong), h('span', { class: 'muted' }, ` — ${text}`)),
      h('div', { class: 'row' }, buttons));
  // Where each « à compléter » stands, so each button says what it acts on.
  const inProgress = missingAll.length - missing.length;
  const missingParts = [
    askable.length ? tn(askable.length, '{n} jamais demandée à Claude', '{n} jamais demandées à Claude') : null,
    reaskable.length ? tn(reaskable.length, '{n} déjà demandée sans résultat', '{n} déjà demandées sans résultat') : null,
    unplugged.length ? t('{n} sans Claude sur le dépôt : « Brancher Claude » d’abord', { n: unplugged.length }) : null,
    manual > 0 ? t('{n} à faire à la main', { n: manual }) : null,
    inProgress ? t('{n} déjà en cours (voir « Demandes à Claude »)', { n: inProgress }) : null,
  ].filter(Boolean);
  const titled = (b, title) => { b.title = title; return b; };
  const services = ['github', 'claude'].map(serviceProblem).filter(Boolean);
  const short = quotaShort();
  // Most urgent first: what is broken, then what to do, then what to know.
  const ranked = (rank, el) => el && { rank, el };
  const lines = [
    // GitHub calls short: the automatic loops wait for the reset.
    ranked(0, short
      ? line('error', t('GitHub : {n} appels restants', { n: short.remaining.toLocaleString(locale) }),
          t('jusqu’à {time} : sous {reserve}, les boucles automatiques (fin automatique, suivi) attendent la remise à zéro, vos clics passent d’abord', { time: hourMinute(short.resetAt), reserve: short.reserve }),
          button(t('Détail'), (e) => { e.stopPropagation(); openQuotaPop(); }))
      : null),
    // A Claude subscription at its limit: its integrations wait, started again by themselves after.
    ...claudeLimited().map((s) => ranked(1,
      line('warn', t('{name} : limite Claude atteinte', { name: subscriptionName(s) }),
        `${s.limited.resetAt ? t('reprise {when}', { when: resetWhen(s.limited.resetAt) }) : t('heure de reprise inconnue')} · ${tn(s.limited.count, '{n} intégration en attente ({names}) : relance automatique ensuite', '{n} intégrations en attente ({names}) : relance automatique ensuite', { names: `${s.limited.names.join(', ')}${s.limited.count > s.limited.names.length ? '…' : ''}` })}`,
        button(t('Détail'), (e) => { e.stopPropagation(); openQuotaPop(); })))),
    // GitHub or Claude in trouble (their status pages): launches, CI or Claude may fail meanwhile.
    ...services.map((p) => ranked(p.tone === 'error' ? 0 : 1,
      line(p.tone === 'error' ? 'error' : p.tone === 'info' ? 'info' : 'warn', t('{name} : {status}', { name: p.name, status: p.text }),
        `${p.details ? `${p.details}. ` : ''}${p.name === 'Claude' ? t('Claude peut s’arrêter en route : mieux vaut attendre la fin avant de relancer') : t('lancements, CI et publications peuvent échouer : mieux vaut attendre la fin avant de relancer')}`,
        h('a', { class: 'button small', href: p.url, target: '_blank', rel: 'noopener noreferrer' }, t('Page d’état ↗'))))),
    // Requests sent with « Demander à Claude »: where the ones in progress stand.
    ranked(requests.some((r) => ['stopped', 'error'].includes(r.stage.key)) ? 1 : 4, activeRequests.length
      ? line(requests.some((r) => ['stopped', 'error'].includes(r.stage.key)) ? 'error' : 'info',
          tn(activeRequests.length, '{n} demande à Claude en cours', '{n} demandes à Claude en cours'),
          requestsSummary(requests),
          detailButton('requests', t('Suivre')),
          queuedList.length ? keyed('todo-unqueue', button(t('Vider la file ({n})', { n: queuedList.length }), (e) => unqueue(queuedList, e.currentTarget))) : null)
      : null),
    // All finished (published): not a thing to do, a last green line until « Vu ».
    ranked(7, !activeRequests.length && doneRequests.length
      ? line('ok', tn(doneRequests.length, '{n} demande à Claude terminée', '{n} demandes à Claude terminées'),
          tn(doneRequests.length, 'publiée : {names}', 'publiées : {names}', { names: `${doneRequests.slice(0, 3).map((r) => r.integ.displayName).join(', ')}${doneRequests.length > 3 ? '…' : ''}` }),
          detailButton('requests', t('Voir')),
          button(t('Vu'), () => { markSeen(doneRequests); updateTodo(); }))
      : null),
    ranked(3, missing.length
      ? line('warn', tn(missing.length, '{n} intégration à compléter', '{n} intégrations à compléter'),
          t('il manque des déclencheurs, actions, widgets ou textes en allemand/espagnol. {parts}', { parts: missingParts.join(' · ') }),
          mine.phase === 'missing' ? null : button(t('Voir la liste'), showPhase('missing')),
          reaskable.length
            ? titled(keyed('todo-reask', button(t('Redemander à Claude ({n})', { n: reaskable.length }), queue(reaskable, true))), t('Déjà demandées : refait la demande, seulement si Claude n’a rien fait'))
            : null,
          askable.length
            ? titled(keyed('todo-ask', button(t('Demander à Claude ({n})', { n: askable.length }), queue(askable, false), true)), t('Jamais demandées : Claude ajoute ce qui manque dans chaque dépôt'))
            : null,
          unplugged.length
            ? titled(keyed('todo-connect', button(t('Brancher Claude ({n})', { n: unplugged.length }), (e) => claudeRepos('connect', unplugged, e.currentTarget), !askable.length)),
                t('Sans claude.yml : ajoute claude.yml, votre jeton Claude comme secret et l’issue de suivi ; « Demander à Claude » ensuite'))
            : null)
      : null),
    ranked(2, finishable.length
      ? line('info', tn(finishable.length, '{n} mise à jour à publier', '{n} mises à jour à publier'), t('Claude a fini : pull request, CI, fusion et publication'),
          mine.phase === 'pending' ? null : button(t('Voir la liste'), showPhase('pending')), keyed('todo-finish', button(t('Terminer ({n})', { n: finishable.length }), finishAll, true)))
      : null),
    ranked(1, stopped.length
      ? line('error', tn(stopped.length, '{n} intégration où Claude s’est arrêté', '{n} intégrations où Claude s’est arrêté'),
          t('sur une erreur, ou après 3 relances : rien n’avance tant qu’il n’est pas relancé (« Relancer Claude » sur la ligne, « Suivi » pour voir pourquoi)'),
          mine.phase === 'stopped' ? null : button(t('Voir la liste'), showPhase('stopped'), true))
      : null),
    ranked(3, invites
      ? line('info', tn(invites, '{n} invitation GitHub', '{n} invitations GitHub'), t('en attente : à accepter pour importer ces dépôts'), button(t('Voir'), () => showImport('invites'), true))
      : null),
    ranked(3, watch ? line('warn', tn(watch, '{n} dépôt', '{n} dépôts'), t('alertes de sécurité à activer à la main sur GitHub'), detailButton('watch', t('Ouvrir'))) : null),
    ranked(3, reserve || release
      ? line('info', reserve && release
            ? t('{reserve} et {release}', { reserve: t('{n} « Je prends »', { n: reserve }), release: tn(release, '{n} sortie', '{n} sorties') })
            : reserve ? t('{n} « Je prends »', { n: reserve }) : tn(release, '{n} sortie', '{n} sorties'),
          waiting.length
            ? tn(waiting.length, 'à annoncer sur le forum (et {n} sortie en attente de {batch})', 'à annoncer sur le forum (et {n} sorties en attente de {batch})', { batch: waitingBatchText(waiting) })
            : t('à annoncer sur le forum'),
          detailButton('forum', t('Relire et poster')))
      : null),
    // Releases of a batch not fully out: nothing to do yet, one message for the whole batch later.
    ranked(6, waiting.length && !reserve && !release
      ? line('wait', tn(waiting.length, '{n} sortie en attente de {batch}', '{n} sorties en attente de {batch}', { batch: waitingBatchText(waiting) }),
          auto ? t('un seul message sera posté sur le forum, tout seul, quand le lot sera sorti') : t('un seul message à poster sur le forum quand le lot sera sorti'),
          detailButton('forum', t('Voir')))
      : null),
    // A deletion of branches running on the server: its progress instead of the buttons.
    ranked(5, deleting
      ? h('div', { class: 'todo-row' },
          h('span', { class: 'todo-dot dot-info', 'aria-hidden': 'true' }),
          h('div', { class: 'deletion-progress' },
            h('p', {}, h('strong', {}, deleting.title), h('span', { class: 'muted' }, ` — ${deleting.text}`)),
            deleting.bar))
      : null),
    // Nothing known yet, read in the background: said, so the line is not just missing.
    ranked(6, !branches.length && !deleting && branchesReading()
      ? line('wait', t('Branches ouvertes'), `${branchesReading()}…`)
      : null),
    ranked(5, branches.length && !deleting
      ? line('info', tn(branches.length, '{n} branche à trier', '{n} branches à trier'),
          `${tn(new Set(branches.map(({ integ }) => integ.id)).size, 'sur {n} dépôt : {summary}', 'sur {n} dépôts : {summary}', { summary: branchesSummary(branches) })}${branchesReading() ? ` · ${branchesReading()}…` : ''}`,
          detailButton('branches', t('Voir')),
          safeBranches(branches).length
            ? (() => {
                const safe = safeBranches(branches);
                const b = keyed('todo-safe', button(safe.length > 1 ? t('Supprimer les {n} sans risque', { n: safe.length }) : t('Supprimer celle sans risque'), () => deleteBranches(safe, { safeOnly: true }), true));
                b.title = t('Déjà fusionnées, ou sans rien de plus que la branche principale : rien n’est perdu.');
                return b;
              })()
            : null)
      : null),
    // GitHub Actions behind the reference: a pull request with the new versions, per repository.
    ranked(5, behind.length
      ? line('info', tn(behind.length, '{n} dépôt avec des actions GitHub en retard', '{n} dépôts avec des actions GitHub en retard'),
          `${t('sur le modèle ({list}…)', { list: [...new Set(behind.flatMap((b) => b.changes.map((c) => `${c.action.split('/').pop()} ${c.to}`)))].slice(0, 3).join(', ') })}${behind.length > behindTodo.length ? ` · ${tn(behind.length - behindTodo.length, '{n} pull request déjà ouverte', '{n} pull requests déjà ouvertes')}` : ''}`,
          detailButton('actions', t('Voir')),
          behindTodo.length
            ? titled(keyed('actions:all', button(behindTodo.length > 1 ? t('Ouvrir les {n} PR', { n: behindTodo.length }) : t('Ouvrir la PR'), (e) => updateActions(behindTodo, e.currentTarget), true)),
                t('Une branche et une pull request par dépôt : seules les versions des actions changent, la branche principale n’est pas touchée'))
            : null)
      : null),
  ].filter(Boolean).sort((a, b) => a.rank - b.rank).map((l) => l.el);
  // A detail whose line is gone (nothing left to show) is closed, never an empty strip.
  if (mine.todoOpen && !openable.has(mine.todoOpen)) mine.todoOpen = null;
  for (const [key, id] of [['watch', 'watch-reminders'], ['forum', 'forum-batch'], ['branches', 'branches-detail'], ['requests', 'requests-detail'], ['actions', 'actions-detail']]) {
    const host = document.getElementById(id);
    if (host) host.hidden = mine.todoOpen !== key;
  }
  rows.replaceChildren(...lines);
  box.hidden = !lines.length;
  renderBranches(list);
  renderRequests(list);
  renderActions(list);
  followRequests();
}
