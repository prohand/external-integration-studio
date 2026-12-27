// -----------------------------------------------------------------------------
// « Mes intégrations »: following the requests sent with « Demander à Claude »:
// queue, Claude's work, pull request and CI, merge, publication. Everything comes
// from what the server already keeps on each integration (no call to GitHub).
// -----------------------------------------------------------------------------

import { api, extLink, formatDate, h, isLoggedOut, keyed } from '../ui.js';
import { locale, t, tn, ts } from '../i18n.js';
import { readPref, waitsForConsent, writePref } from './shared.js';
import { claudeStopped, isOwnRepo, mine, renderMineList, retryClaude, unqueueButton } from './mine-list.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const DONE_SHOWN_MS = 3 * 24 * 3600_000; // published ones stay listed 3 days
const REFRESH_MS = 30_000;

// Same rule as the server (one request at a time per Claude subscription).
// Whose token is in the repository: the person who sent it (« Jeton Claude », « Brancher Claude »), else the launcher.
const subscriptionOf = (integ) => (integ.claudeTokenSource === 'personal' ? `user:${integ.claudeTokenBy?.id ?? integ.launchedBy?.id}` : 'shared');
const recent = (iso) => iso && Date.now() - new Date(iso).getTime() < DONE_SHOWN_MS;

/** Where a request stands: { key, label, detail, tone }. */
export function requestStage(integ, queuePos) {
  const req = integ.featuresRequest;
  if (integ.featuresQueued) {
    return {
      key: 'queued',
      label: t('En file d’attente'),
      tone: 'wait',
      detail: queuePos
        ? queuePos.pos === 1
          ? t('1ʳᵉ sur {total} : part quand Claude a fini la précédente', { total: queuePos.total })
          : t('{pos}ᵉ sur {total} : part quand Claude a fini la précédente', { pos: queuePos.pos, total: queuePos.total })
        : t('part quand Claude a fini la précédente'),
    };
  }
  if (integ.featuresQueueError) return { key: 'error', label: t('Non envoyée'), tone: 'error', detail: ts(integ.featuresQueueError.message) };
  if (req?.at && integ.release?.at && integ.release.at > req.at) {
    return { key: 'done', label: t('Publiée v{version}', { version: integ.release.version ?? '' }), tone: 'done', detail: t('le {date}', { date: formatDate(integ.release.at) }) };
  }
  const last = integ.featuresFinish?.last;
  const at = last?.at ? ` ${t('(vu à {time})', { time: new Date(last.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) })}` : '';
  switch (last?.outcome) {
    case 'claude-working':
    case 'claude-resumed':
    case 'claude-resume-sent':
      return { key: 'working', label: t('Claude travaille'), tone: 'running', detail: `${last.outcome === 'claude-working' ? '' : t('relancé après un arrêt')}${at}` };
    case 'nothing':
      return { key: 'working', label: t('Envoyée'), tone: 'running', detail: `${t('Claude n’a encore rien poussé')}${at}` };
    case 'claude-stopped':
      return { key: 'stopped', label: t('Claude arrêté'), tone: 'error', detail: `${t('sur une erreur, ou après 3 relances : à relancer')}${at}` };
    case 'claude-limit':
      return { key: 'stopped', label: t('Limite d’abonnement'), tone: 'warning', detail: `${t('relancé tout seul après la remise à zéro')}${at}` };
    case 'pr-opened':
    case 'ci-requested':
    case 'ci-running':
    case 'fix-asked':
      return { key: 'pr', label: t('Pull request, CI'), tone: 'running', detail: `${last.outcome === 'fix-asked' ? t('CI en échec : correction demandée à Claude') : t('CI en cours')}${at}` };
    case 'pr-draft':
      return { key: 'stopped', label: t('PR en brouillon'), tone: 'warning', detail: `${t('à passer en « Ready for review »')}${at}` };
    case 'ci-failed':
      return { key: 'stopped', label: t('CI en échec'), tone: 'error', detail: `${t('corrections déjà demandées : à vous de voir')}${at}` };
    case 'conflict-asked':
      return { key: 'pr', label: t('Pull request, conflit'), tone: 'running', detail: `${t('conflit avec la branche principale : Claude s’en occupe')}${at}` };
    case 'conflict':
      return { key: 'stopped', label: t('Conflit'), tone: 'error', detail: `${t('toujours là après les demandes à Claude : à régler à la main')}${at}` };
    case 'wait-merge':
      return { key: 'ready', label: t('À fusionner'), tone: 'warning', detail: `${t('CI verte : « Terminer » fusionne et publie')}${at}` };
    case 'merged':
    case 'publish':
    case 'publishing':
      return { key: 'publishing', label: t('Publication en cours'), tone: 'running', detail: at.trim() };
    case 'publish-error':
      return { key: 'error', label: t('Publication en échec'), tone: 'error', detail: t('voir la page de suivi') };
    case 'error':
      return { key: 'error', label: t('Erreur'), tone: 'error', detail: ts(last.message) ?? '' };
    default:
      return {
        key: 'sent',
        label: t('Envoyée'),
        tone: 'running',
        detail: integ.imported && !isOwnRepo(integ)
          ? t('dépôt d’un autre compte, rien d’automatique : « Terminer » quand Claude a fini')
          : waitsForConsent(integ) || (integ.autoPublish ?? mine.endMode) === 'off'
            ? t('fin du développement à la main : « Terminer » quand Claude a fini')
            : t('en attente du premier passage de la fin automatique'),
      };
  }
}

const ORDER = ['stopped', 'error', 'ready', 'pr', 'working', 'sent', 'publishing', 'queued', 'done'];

/** The requests to follow among `list`: queued, sent and not out yet, out these last 3 days. */
export function requestsOf(list) {
  const active = list.filter((i) =>
    !i.simulate && (i.featuresQueued || (i.featuresQueueError && recent(i.featuresQueueError.at)) || (i.featuresRequest?.at && (!i.release?.at || i.release.at < i.featuresRequest.at || recent(i.release.at)))));
  // Place in the queue, per subscription (oldest first), over every integration.
  const queues = new Map();
  for (const integ of mine.list.filter((i) => i.featuresQueued).sort((a, b) => String(a.featuresQueued.at).localeCompare(String(b.featuresQueued.at)))) {
    const sub = subscriptionOf(integ);
    if (!queues.has(sub)) queues.set(sub, []);
    queues.get(sub).push(integ.id);
  }
  const posOf = (integ) => {
    const q = queues.get(subscriptionOf(integ)) ?? [];
    const i = q.indexOf(integ.id);
    return i < 0 ? null : { pos: i + 1, total: q.length };
  };
  return active
    .map((integ) => ({ integ, stage: requestStage(integ, posOf(integ)), pos: posOf(integ)?.pos ?? 0 }))
    .sort((a, b) => ORDER.indexOf(a.stage.key) - ORDER.indexOf(b.stage.key) || a.pos - b.pos || a.integ.displayName.localeCompare(b.integ.displayName));
}

// Finished requests (published) marked « Vu » in this browser: no longer a line of « À faire ».
const seenKey = (integ) => `${integ.id}@${integ.featuresRequest?.at ?? ''}`;
function seenSet() {
  try {
    return new Set(JSON.parse(readPref('requestsSeen') ?? '[]'));
  } catch {
    return new Set();
  }
}

/** Published requests not marked « Vu » yet. */
export function unseenDone(items) {
  const seen = seenSet();
  return items.filter((r) => r.stage.key === 'done' && !seen.has(seenKey(r.integ)));
}

/** « Vu »: these published requests leave « À faire » (the 200 last kept). */
export function markSeen(items) {
  const seen = [...seenSet(), ...items.map((r) => seenKey(r.integ))];
  writePref('requestsSeen', JSON.stringify([...new Set(seen)].slice(-200)));
}

/** « 8 en file · 1 Claude travaille · 2 à fusionner » */
export function requestsSummary(items) {
  const n = (keys) => items.filter((r) => keys.includes(r.stage.key)).length;
  return [
    [n(['queued']), (count) => t('{n} en file', { n: count })],
    [n(['working', 'sent']), (count) => tn(count, '{n} envoyée', '{n} envoyées')],
    [n(['pr']), (count) => t('{n} en PR / CI', { n: count })],
    [n(['ready']), (count) => t('{n} à fusionner', { n: count })],
    [n(['publishing']), (count) => t('{n} en publication', { n: count })],
    [n(['stopped', 'error']), (count) => t('{n} à regarder', { n: count })],
    [n(['done']), (count) => tn(count, '{n} publiée', '{n} publiées')],
  ].filter(([count]) => count).map(([count, text]) => text(count)).join(' · ');
}

/** Detail of the « À faire » line: one row per request. */
export function renderRequests(list) {
  const host = document.getElementById('requests-detail');
  if (!host || host.hidden) return; // closed: drawn when it is opened
  const items = requestsOf(list);
  if (!items.length) {
    host.replaceChildren();
    return;
  }
  host.replaceChildren(
    h('section', { class: 'batch requests' },
      h('h2', {}, t('Demandes à Claude ({n})', { n: items.length })),
      h('p', { class: 'muted small' },
        t('Une demande à la fois par abonnement Claude : la suivante part quand Claude a fini la précédente (vérifié chaque minute).'), ' ',
        t('Ensuite, la fin automatique (Réglages → Automatisation) suit chaque demande toutes les 10 minutes : pull request, CI, fusion, nouvelle version ; si elle est désactivée, « Terminer » fait avancer. Cette liste se met à jour toute seule.')),
      h('div', { class: 'table-wrap' },
        h('table', { class: 'table table-compact' },
          h('tbody', {}, items.map(({ integ, stage }) => {
            const req = integ.featuresRequest;
            const when = integ.featuresQueued
              ? t('en file depuis le {date}', { date: formatDate(integ.featuresQueued.at) })
              : req?.at ? t('envoyée le {date}', { date: formatDate(req.at) }) : '';
            return h('tr', {},
              h('td', {}, h('a', { href: `#/suivi/${integ.id}`, class: 'mine-name' }, integ.displayName), h('div', { class: 'muted small' }, `${integ.owner}/${integ.repoName}`)),
              h('td', {}, h('span', { class: `badge st st-${stage.tone}` }, stage.label), stage.detail ? h('div', { class: 'muted small' }, stage.detail) : null),
              h('td', { class: 'muted small' }, when, req?.url && !integ.featuresQueued ? h('div', {}, extLink(req.url, t('voir le message'))) : null),
              h('td', { class: 'request-actions' },
                claudeStopped(integ)
                  ? keyed(`retry:${integ.id}`, h('button', { class: 'button small button-primary', type: 'button', onclick: (e) => retryClaude(integ, e.currentTarget) }, t('Relancer Claude')))
                  : null,
                integ.featuresQueued ? unqueueButton(integ) : null));
          }))))),
  );
}

let timer = null;

/** While requests are in progress and the page is open: the list read again every 30 s. */
export function followRequests() {
  if (timer) return; // already planned (the page is drawn often: not pushed back each time)
  const active = requestsOf(mine.list).some((r) => r.stage.key !== 'done');
  if (!active) return;
  timer = setTimeout(async () => {
    timer = null;
    if (!location.hash.startsWith('#/mes-integrations') || isLoggedOut()) return;
    try {
      mine.list = await api('launches');
      renderMineList();
    } catch {
      // tried again at the next turn
    }
    followRequests();
  }, REFRESH_MS);
}
