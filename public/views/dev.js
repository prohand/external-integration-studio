// -----------------------------------------------------------------------------
// "Développement" tab of the follow screen, the live streams (SSE) of the
// follow screen and the entry point of the page (showFollow).
// -----------------------------------------------------------------------------

import { api, emptyState, errorBox, extLink, field, formatDate, h, hold, keepFocus, keyed, navId, notify, notifyError, release, setView, skeleton } from '../ui.js';
import { currentUser } from '../auth.js';
import { fmtTime, waitsForConsent } from './shared.js';
import { serviceProblem } from './services.js';
import { locale, t, tn, tParts, ts } from '../i18n.js';
import { follow, renderFollow } from './follow.js';

// --- "Développement" tab ---------------------------------------------------------------

let stream = null; // EventSource of the follow screen
let devStream = null; // EventSource of the "Développement" tab
let devWanted = null; // integration of the "Développement" tab shown (stream cut while the page is hidden)

// Live streams cut (server restarted, network lost): a notice until they are back.
// The browser reconnects by itself; a stream closed for good has an « Actualiser » button
// (an installed app has no reload button).
const lostStreams = new Set();
let lostNotice = null;
let lostClosed = false; // what the notice shown says

function showLost() {
  const closed = [...lostStreams].some((s) => s.readyState === EventSource.CLOSED);
  if (lostStreams.size && lostNotice?.isConnected && closed === lostClosed) return;
  lostNotice?.remove();
  lostNotice = null;
  if (!lostStreams.size) return;
  lostClosed = closed;
  lostNotice = closed
    ? notify(t('Connexion en direct perdue.'), { tone: 'warn', sticky: true, action: { label: t('Actualiser'), onclick: () => refreshFollow() } })
    : notify(t('Connexion en direct perdue, reconnexion…'), { tone: 'warn', sticky: true });
}

function watchStream(source) {
  source.addEventListener('error', () => {
    lostStreams.add(source);
    showLost();
  });
  source.addEventListener('open', () => {
    lostStreams.delete(source);
    showLost();
  });
  return source;
}

function endStream(source) {
  source.close();
  lostStreams.delete(source);
  showLost();
}

export function closeDevStream({ keep = false } = {}) {
  if (!keep) devWanted = null;
  if (devStream) {
    endStream(devStream);
    devStream = null;
  }
}

export function closeStream() {
  if (stream) {
    endStream(stream);
    stream = null;
  }
  closeDevStream();
}

const QUICK_MESSAGES = [
  // Posted to the issue for Claude, in the language of the person (Claude reads both).
  t('Explique ce que tu fais'),
  t('Ajoute des tests'),
  t('Fais plus simple'),
  t('Arrête-toi là et ouvre la PR'),
];

const RUN_LABELS = {
  queued: t('En attente'),
  in_progress: t('En cours'),
  completed: t('Terminée'),
  requested: t('Demandée'),
  waiting: t('En attente'),
  none: t('Pas encore lancée'),
};

const CONCLUSIONS = {
  failure: t('Échec'),
  cancelled: t('Annulée'),
  timed_out: t('Délai dépassé'),
  action_required: t('Action requise'),
  startup_failure: t('Échec au démarrage'),
  skipped: t('Sautée'),
  neutral: t('Neutre'),
};

function fmtDuration(ms) {
  if (ms === null || ms === undefined) return '';
  const s = Math.round(ms / 1000);
  const min = Math.floor(s / 60);
  return s < 60 ? `${s} s` : `${min} min ${String(s % 60).padStart(2, '0')} s`;
}

function runBadge(run) {
  if (!run) return h('span', { class: 'badge' }, t('Aucune'));
  if (run.status !== 'completed') return h('span', { class: 'badge st st-running' }, RUN_LABELS[run.status] ?? run.status);
  const ok = run.conclusion === 'success';
  return h('span', { class: `badge st ${ok ? 'st-done' : 'st-error'}` }, ok ? t('Réussie') : (CONCLUSIONS[run.conclusion] ?? run.conclusion));
}

function card(title, ...children) {
  return h('section', { class: 'dev-card' }, h('h2', {}, title), ...children);
}

async function devAction(path, body, button) {
  hold(button);
  try {
    const res = await api(`launches/${follow.integ.id}/dev/${path}`, { method: 'POST', body });
    if (res.simulated) notify(t('Mode simulation (DRY_RUN) : rien n’a été envoyé.'), { tone: 'warn' });
    return res;
  } catch (err) {
    notifyError(err.message);
    return null;
  } finally {
    release(button);
  }
}

/** Message box: created once, so a draft survives the live refreshes. */
function composeCard() {
  if (follow.compose) return follow.compose;
  const text = h('textarea', { rows: 3, placeholder: t('Votre message à Claude (posté dans l’issue avec @claude)'), 'aria-label': t('Message à Claude') });
  const send = h(
    'button',
    {
      class: 'button button-primary',
      type: 'button',
      onclick: async (e) => {
        if (!text.value.trim()) return;
        const res = await devAction('message', { text: text.value }, e.currentTarget);
        if (res && !res.simulated) {
          text.value = '';
          sent.textContent = t('Message posté. Claude démarre dans quelques secondes.');
        }
      },
    },
    t('Envoyer'),
  );
  const sent = h('p', { class: 'small muted' });
  follow.compose = card(
    t('Écrire à Claude'),
    h(
      'div',
      { class: 'quick' },
      QUICK_MESSAGES.map((m) =>
        h(
          'button',
          {
            class: 'button small',
            type: 'button',
            onclick: () => {
              text.value = m;
              text.focus();
            },
          },
          m,
        ),
      ),
    ),
    text,
    h('div', { class: 'form-actions' }, send),
    sent,
  );
  return follow.compose;
}

// What the automatic end of development did last, and why it waits (Réglages → « Fin du développement »).
const AUTOPILOT_TEXT = {
  'claude-working': t('Claude travaille : la pull request sera ouverte, puis fusionnée, quand il aura fini.'),
  'claude-resumed': t('Claude s’était arrêté avant la fin : il a été relancé.'),
  'claude-resume-sent': t('Claude a été relancé : en attente de sa nouvelle exécution.'),
  'claude-stopped': t('Claude s’est arrêté sur une erreur, ou après 3 relances automatiques : il n’est plus relancé tout seul. Voyez son exécution, puis « Relancer Claude » (ou plus de tours dans Réglages). Rien n’est fusionné.'),
  'claude-limit': t('Limite de l’abonnement Claude : relance automatique après la remise à zéro.'),
  'pr-opened': t('Pull request de Claude ouverte, la CI va tourner.'),
  'ci-requested': t('CI lancée sur la pull request de Claude.'),
  'ci-running': t('CI en cours : la pull request sera fusionnée dès qu’elle sera verte.'),
  'fix-asked': t('CI en échec : correction demandée à Claude.'),
  'ci-failed': t('CI en échec, corrections déjà demandées à Claude : à vous de voir. Rien n’est fusionné.'),
  'conflict-asked': t('Pull request en conflit avec la branche principale : Claude s’en occupe.'),
  conflict: t('Pull request toujours en conflit après les demandes à Claude : à régler à la main. Rien n’est fusionné.'),
  merged: t('CI verte : pull request fusionnée, publication lancée.'),
  publish: t('Pull request fusionnée : publication lancée.'),
  'already-published': t('Publication déjà lancée pour cette pull request.'),
  'wait-merge': t('En attente de votre fusion de la pull request (mode « publication dès la fusion »).'),
  nothing: t('Rien à faire pour l’instant : pas encore de branche ni de pull request de Claude.'),
  off: t('Fin du développement à la main : rien n’est fusionné ni publié tout seul.'),
};

const REQUEST_NAMES = {
  scene_triggers: t('déclencheurs'),
  scene_actions: t('actions de scène'),
  widgets: t('widgets'),
  translations: t('langues DE/ES'),
};

/** « Demander à Claude » sent from « Mes intégrations »: where it stands (Développement tab). */
function featuresRequestLine(integ) {
  const request = integ?.featuresRequest;
  const queued = integ?.featuresQueued;
  if (!request && !queued) return '';
  if (queued) {
    return h('p', { class: 'alert alert-info small' }, h('strong', {}, `${t('Demande à Claude :')} `),
      t('en file d’attente depuis {date} (une à la fois par abonnement Claude).', { date: formatDate(queued.at) }));
  }
  const published = integ.release?.at && integ.release.at > request.at;
  const what = (request.missing ?? []).map((k) => REQUEST_NAMES[k] ?? k).join(', ');
  const last = integ.featuresFinish?.last;
  const state = published
    ? t('nouvelle version v{version} publiée.', { version: integ.release.version })
    : last
      ? `${ts(last.text) ?? last.outcome}${integ.featuresFinish.follow ? ` ${t('Suivi automatique toutes les 10 minutes.')}` : ''} ${t('(vérifié à {time})', { time: fmtTime(last.at) })}`
      : integ.release
        ? t('en attente de Claude. « Terminer » dans « Mes intégrations » ouvre sa pull request, fusionne et publie.')
        : t('en attente de Claude.');
  return h('p', { class: `alert ${['error', 'claude-stopped', 'conflict'].includes(last?.outcome) ? 'alert-warn' : 'alert-info'} small` },
    h('strong', {}, `${what
      ? t('Demande à Claude du {date} ({what}) :', { date: formatDate(request.at), what })
      : t('Demande à Claude du {date} :', { date: formatDate(request.at) })} `),
    state,
    request.url ? h('span', {}, ' ', extLink(request.url, t('voir le message'))) : null);
}

const END_MODES = { merge: t('Tout automatique'), publish: t('Publier une fois fusionnée'), off: t('À la main') };

/** « Fin du développement » of this integration: its own choice, or the one of Réglages. Made once per integration. */
function endModeField(integ) {
  if (!integ || integ.simulate || !integ.repoCreated) return null;
  // Imported: whose account it is comes with the first reading of GitHub.
  if (integ.imported && !follow.dev && !follow.devError) return null;
  if (follow.dev?.autoPublishBlocked) {
    return h('p', { class: 'alert alert-info small' }, h('strong', {}, `${t('Fin du développement :')} `),
      t('dépôt d’un autre compte, rien n’y est automatique. L’appli ne fusionne et ne publie rien toute seule.'));
  }
  // Imported, never published: by hand until someone chooses here (or publishes it).
  const byHand = Boolean(integ.imported && !integ.release);
  const made = `${integ.id}${byHand ? ':by-hand' : ''}`;
  if (follow.endMode?.dataset.id !== made) {
    const shared = h('option', { value: '' }, byHand ? t('À la main tant qu’elle n’a jamais été publiée') : t('Comme dans Réglages'));
    const select = h('select', {
      disabled: currentUser()?.role === 'viewer',
      onchange: async () => {
        const mode = select.value || null;
        select.disabled = true;
        try {
          const done = await api(`launches/${integ.id}/auto-publish`, { method: 'PUT', body: { mode } });
          if (follow.integ?.id === integ.id) follow.integ.autoPublish = done.autoPublish;
          notify(t('Fin du développement enregistrée.'), { title: integ.displayName, tone: 'ok' });
        } catch (err) {
          notifyError(err.message);
        }
        select.disabled = false;
        if (follow.integ?.id === integ.id) endModeField(follow.integ); // the choice of the server, refused or not
        if (document.activeElement === document.body) select.focus({ preventScroll: true });
      },
    }, shared, Object.entries(END_MODES).map(([value, label]) => h('option', { value }, label)));
    if (!byHand) api('settings').then((s) => {
      if (END_MODES[s.autoPublish]) shared.textContent = t('Comme dans Réglages ({mode})', { mode: END_MODES[s.autoPublish] });
    }).catch(() => {});
    follow.endMode = h('div', { class: 'end-mode', 'data-id': made },
      byHand ? h('p', { class: 'alert alert-info small' }, t('Importée et jamais publiée : rien n’est fusionné ni publié tout seul. Choisissez « Tout automatique » pour laisser faire l’appli.')) : null,
      field(t('Fin du développement de cette intégration'), select, {
        hint: t('Tout automatique : fusion quand la CI est verte, puis publication. Publier une fois fusionnée : vous fusionnez, l’appli publie. À la main : rien n’est fait tout seul.'),
      }));
  }
  const waiting = follow.endMode.querySelector('.alert');
  if (waiting) waiting.hidden = !waitsForConsent(integ);
  const select = follow.endMode.querySelector('select');
  if (!select.disabled || currentUser()?.role === 'viewer') select.value = integ.autoPublish ?? '';
  return follow.endMode;
}

function autopilotLine(last) {
  if (!last) return '';
  const text = last.outcome === 'error' ? t('Erreur : {message}', { message: ts(last.message) }) : AUTOPILOT_TEXT[last.outcome] ?? last.outcome;
  return h('p', { class: `alert ${last.outcome === 'error' ? 'alert-error' : 'alert-info'} small` },
    h('strong', {}, `${t('Fin automatique :')} `), text, h('span', { class: 'muted' }, ` ${t('(vérifié à {time}, toutes les 5 minutes)', { time: fmtTime(last.at) })}`));
}

export function renderDev() {
  follow.devEl ??= h('div', { class: 'dev' });
  const el = follow.devEl;
  const snap = follow.dev;
  if (!snap) {
    el.replaceChildren(endModeField(follow.integ) ?? '', follow.devError ? errorBox(ts(follow.devError)) : skeleton('rows', t('Lecture de GitHub…'), { shown: true }));
    return el;
  }
  if (snap.simulated) {
    el.replaceChildren(
      emptyState('flask', t('Rien à suivre en simulation'), t('Aucun dépôt n’a été créé : il n’y a pas de développement réel. Faites un vrai lancement pour suivre Claude ici.')),
    );
    return el;
  }

  const alerts = snap.alerts.map((a) =>
    h(
      'div',
      { class: `alert ${a.kind === 'limit' || a.kind === 'max-turns' ? 'alert-warn' : 'alert-error'} dev-alert` },
      h('strong', {}, a.kind === 'limit' ? t('Limite d’abonnement') : a.kind === 'tests' ? t('Tests en échec') : a.kind === 'max-turns' ? t('Limite de tours atteinte') : t('Claude s’est arrêté')),
      ' ',
      ts(a.message),
      ' ',
      a.url ? extLink(a.url, t('Voir l’exécution')) : null,
      // An incident on Claude (or GitHub Actions) can be the cause: relaunching now may stop again.
      ...[serviceProblem('claude'), serviceProblem('github')].filter(Boolean).map((p) =>
        h('p', { class: 'small' }, h('strong', {}, t('Incident {name} en cours', { name: p.name })),
          ` ${t('({details}) : c’est peut-être la cause, attendez sa fin avant de relancer.', { details: p.details || p.text })} `, extLink(p.url, t('Page d’état')))),
      snap.claudeEnabled && snap.issue
        ? h(
            'div',
            {},
            keyed(`dev-retry:${follow.integ?.id}`, h(
              'button',
              {
                class: 'button button-primary small',
                type: 'button',
                title: a.kind === 'limit' ? t('À utiliser une fois la limite levée') : null,
                onclick: (e) => devAction('retry', {}, e.currentTarget),
              },
              t('Relancer Claude'),
            )),
          )
        : null,
    ),
  );

  const plan = snap.plan
    ? card(
        t('Plan de Claude'),
        h(
          'p',
          {},
          h('span', { class: `badge st ${snap.plan.state === 'finished' ? 'st-done' : snap.plan.state === 'error' ? 'st-error' : 'st-running'}` },
            snap.plan.state === 'finished' ? t('Terminé') : snap.plan.state === 'error' ? t('Erreur') : t('En cours')),
          snap.plan.total ? ` ${t('{done} / {total} fait', { done: snap.plan.done, total: snap.plan.total })}` : '',
          ' · ',
          extLink(snap.plan.url, t('voir le commentaire')),
        ),
        snap.plan.total
          ? h('progress', { max: snap.plan.total, value: snap.plan.done, 'aria-label': t('Avancement du plan') })
          : null,
        h(
          'ul',
          { class: 'todo' },
          snap.plan.items.map((i) =>
            h('li', { class: i.done ? 'done' : '' }, h('input', { type: 'checkbox', checked: i.done, disabled: true }), ` ${i.text}`),
          ),
        ),
      )
    : card(
        t('Plan de Claude'),
        h(
          'p',
          { class: 'muted' },
          snap.claudeEnabled
            ? t('Pas encore de plan : Claude publie son commentaire de suivi dans l’issue au démarrage.')
            : t('Claude n’est pas activé pour cette intégration (pas de jeton Claude au lancement).'),
        ),
      );

  const run = snap.claudeRun;
  const runCard = card(
    t('Exécution de Claude'),
    run
      ? [
          h('p', {}, runBadge(run), ` ${fmtDuration(run.durationMs)} · `, extLink(run.url, t('voir sur GitHub'))),
          h(
            'ul',
            { class: 'checks' },
            run.steps.map((st) =>
              h(
                'li',
                { class: `check check-${st.conclusion === 'success' || st.conclusion === 'skipped' ? 'ok' : st.conclusion === 'failure' ? 'ko' : 'unknown'}` },
                h('span', { class: 'check-icon', 'aria-hidden': 'true' }, st.status !== 'completed' ? '…' : st.conclusion === 'failure' ? '✗' : '✓'),
                st.name,
              ),
            ),
          ),
        ]
      : h('p', { class: 'muted' }, t('Aucune exécution de claude.yml pour l’instant.')),
  );

  const pr = snap.pr;
  const ci = snap.ci;
  const ciLine = ci
    ? h(
        'p',
        {},
        `${t('CI :')} `,
        ci.status === 'none'
          ? h('span', { class: 'badge' }, t('pas encore lancée'))
          : ci.status === 'requested'
            ? h('span', { class: 'badge st st-running' }, t('demandée'))
            : runBadge(ci),
        ci.url ? [' ', extLink(ci.url, t('détail'))] : null,
      )
    : null;
  const prCard = card(
    t('Pull request'),
    pr
      ? [
          h('p', {}, h('strong', {}, `#${pr.number} `), pr.title, ' ', h('span', { class: `badge st ${pr.state === 'merged' ? 'st-done' : pr.state === 'open' ? 'st-running' : ''}` }, pr.state === 'merged' ? t('fusionnée') : pr.state === 'open' ? (pr.draft ? t('brouillon') : t('ouverte')) : t('fermée'))),
          ciLine,
          h('p', { class: 'links' }, extLink(pr.url, t('Ouvrir la PR')), extLink(pr.diffUrl, t('Voir le diff'))),
        ]
      : [
          h('p', { class: 'muted' }, snap.branch ? t('Pas encore de pull request pour cette branche.') : t('Pas encore de branche de travail.')),
          ciLine,
          snap.branch
            ? keyed(`dev-pr:${follow.integ?.id}`, h('button', { class: 'button small', type: 'button', onclick: (e) => devAction('pr', {}, e.currentTarget) }, t('Ouvrir la PR')))
            : null,
        ],
  );

  const commitsCard = card(
    t('Commits et fichiers'),
    snap.branch ? h('p', { class: 'small' }, tParts('Branche {branch}', { branch: h('code', {}, snap.branch) })) : null,
    snap.commits.length
      ? h(
          'ul',
          { class: 'commits' },
          snap.commits.map((c) =>
            h('li', {}, extLink(c.url, h('code', {}, c.short)), ` ${c.message} `, h('span', { class: 'muted small' }, c.date ? formatDate(c.date) : '')),
          ),
        )
      : h('p', { class: 'muted' }, t('Aucun commit sur une branche de travail.')),
    snap.files.length
      ? [
          h('p', { class: 'small' }, `${tn(snap.files.length, '{n} fichier', '{n} fichiers')} · `, h('span', { class: 'plus' }, `+${snap.totals.additions}`), ' ', h('span', { class: 'minus' }, `−${snap.totals.deletions}`)),
          h(
            'ul',
            { class: 'files-list' },
            snap.files.map((f) =>
              h('li', {}, h('code', {}, f.filename), ' ', h('span', { class: 'plus' }, `+${f.additions}`), ' ', h('span', { class: 'minus' }, `−${f.deletions}`)),
            ),
          ),
        ]
      : null,
  );

  const activityCard = card(
    t('Fil d’activité'),
    snap.activity.length
      ? h(
          'ul',
          { class: 'activity' },
          snap.activity.map((a) =>
            h(
              'li',
              { class: `act act-${a.kind}` },
              h('span', { class: 'muted small' }, formatDate(a.t)),
              ' ',
              a.url ? extLink(a.url, ts(a.text)) : ts(a.text),
            ),
          ),
        )
      : h('p', { class: 'muted' }, t('Rien pour l’instant.')),
  );

  // The message box is moved, not rebuilt: a message being typed keeps its focus and caret.
  keepFocus(() => el.replaceChildren(
    ...alerts,
    endModeField(follow.integ) ?? '',
    autopilotLine(follow.integ?.autopilot?.last),
    featuresRequestLine(follow.integ),
    ...(follow.devError ? [h('p', { class: 'alert alert-warn' }, t('GitHub n’a pas répondu : {error}', { error: ts(follow.devError) }))] : []),
    h(
      'div',
      { class: 'dev-grid' },
      h('div', { class: 'dev-col' }, plan, runCard, snap.claudeEnabled && snap.issue ? composeCard() : null),
      h('div', { class: 'dev-col' }, prCard, commitsCard, activityCard),
    ),
    h('p', { class: 'muted small', id: 'dev-stamp' }, devStamp(snap.updatedAt)),
  ));
  return el;
}

function devStamp(at) {
  return t('Mis à jour à {time} · GitHub est relu toutes les 20 s, seulement quand cette page est ouverte et visible.', { time: fmtTime(at) });
}

export function openDevStream(id) {
  devWanted = id;
  // Hidden page (another tab, minimized window): GitHub is not read for nobody.
  if (devStream || document.hidden) return;
  devStream = watchStream(new EventSource(`api/launches/${encodeURIComponent(id)}/dev/events`));
  devStream.addEventListener('dev', (e) => {
    follow.dev = JSON.parse(e.data);
    follow.devError = null;
    if (follow.tab === 'dev') renderDev();
  });
  devStream.addEventListener('dev-ping', (e) => {
    const { updatedAt } = JSON.parse(e.data);
    if (follow.dev) follow.dev.updatedAt = updatedAt;
    // GitHub answered again (nothing new): the « n’a pas répondu » warning goes.
    if (follow.devError) {
      follow.devError = null;
      if (follow.tab === 'dev') renderDev();
    }
    const stamp = document.getElementById('dev-stamp');
    if (stamp) stamp.firstChild.textContent = devStamp(updatedAt);
  });
  devStream.addEventListener('dev-error', (e) => {
    follow.devError = JSON.parse(e.data).message;
    if (follow.tab === 'dev') renderDev();
  });
}

// The server reads GitHub every 20 s only while a stream is open: cut while the
// page is hidden, opened again (with a fresh read) when it is shown.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) closeDevStream({ keep: true });
  else if (devWanted && follow.tab === 'dev' && follow.integ?.id === devWanted) openDevStream(devWanted);
});

/** Journal of the steps running (launch, publication), as the server has it; the next lines come one by one. */
function liveLines() {
  const steps = [...(follow.integ.stepList ?? []), ...(follow.integ.publish?.stepList ?? [])];
  follow.live = Object.fromEntries(steps.filter((s) => s.status === 'running').map((s) => [s.id, [...(s.log ?? [])]]));
}

/** « Actualiser » of the follow page: read again, the live streams opened again. */
export function refreshFollow() {
  if (!follow.integ) return location.reload();
  closeStream();
  return showFollow(follow.integ.id, follow.tab);
}

export async function showFollow(id, tab) {
  const nav = navId();
  closeStream();
  follow.endMode = null; // made again: the choice of Réglages may have changed
  if (follow.integ?.id !== id) {
    follow.open = new Set();
    follow.live = {};
    follow.integ = null;
    follow.dev = null;
    follow.devError = null;
    follow.devEl = null;
    follow.compose = null;
    setView(skeleton('rows'));
  }
  follow.tab = tab === 'dev' ? 'dev' : 'lancement';
  let integ;
  try {
    integ = await api(`launches/${encodeURIComponent(id)}`);
  } catch (err) {
    if (nav === navId()) setView(errorBox(err.message), h('a', { class: 'button', href: '#/mes-integrations' }, t('Mes intégrations')));
    return;
  }
  // Another page opened meanwhile: nothing drawn, no stream opened.
  if (nav !== navId()) return;
  follow.integ = integ;
  liveLines();
  renderFollow();

  if (stream) return;
  stream = watchStream(new EventSource(`api/launches/${encodeURIComponent(id)}/events`));
  stream.addEventListener('launch', (e) => {
    follow.integ = JSON.parse(e.data);
    liveLines();
    renderFollow();
  });
  stream.addEventListener('log', (e) => {
    const entry = JSON.parse(e.data);
    (follow.live[entry.step] ??= []).push(entry);
    const pre = document.querySelector(`pre[data-log="${CSS.escape(entry.step)}"]`);
    if (pre) {
      const count = pre.closest('details')?.querySelector('summary');
      if (count) count.textContent = t('Journal ({n})', { n: follow.live[entry.step].length });
      pre.append(
        h('span', { class: `log-${entry.level}` }, `${new Date(entry.t).toLocaleTimeString(locale)}  ${ts(entry.message)}\n`),
      );
    } else {
      renderFollow();
    }
  });
}
