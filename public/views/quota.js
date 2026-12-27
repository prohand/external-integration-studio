// -----------------------------------------------------------------------------
// GitHub quotas at hand: a gauge in the menu (a chip in the top bar on phones),
// a panel opened from it, and what « À faire » says when it gets short.
// Read every minute from /api/quota: no call to GitHub (the server knows the
// quotas from GitHub's answers).
// -----------------------------------------------------------------------------

import { locale, t, tn, ts } from '../i18n.js';
import { api, h, isLoggedOut } from '../ui.js';
import { state } from './shared.js';

export const num = (n) => Number(n ?? 0).toLocaleString(locale);
export const hm = (iso) => (iso ? new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : '');
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const resetOf = (q) => (q?.resetAt ? new Date(q.resetAt).toISOString() : null);

/**
 * A bar filled to `share` (0 to 1). Its width is set through the CSSOM: the
 * Content-Security-Policy (style-src 'self') ignores a style attribute.
 */
export function shareBar(share, attrs = {}) {
  const fill = h('span');
  fill.style.width = `${(Math.max(0, Math.min(1, share)) * 100).toFixed(1)}%`;
  return h('span', { class: 'quota-bar', ...attrs }, fill);
}

/** One GitHub quota: what is left, a bar, and when it starts again. */
export function quotaRow(label, q, hint) {
  if (!q) {
    return h('div', { class: 'quota-row' },
      h('div', { class: 'quota-head' }, h('strong', {}, label), h('span', { class: 'muted small' }, t('pas encore connu (aucun appel)'))),
      hint ? h('p', { class: 'muted small' }, hint) : null);
  }
  const share = q.limit ? Math.max(0, Math.min(1, q.remaining / q.limit)) : 1;
  return h('div', { class: `quota-row${share < 0.1 ? ' is-low' : ''}` },
    h('div', { class: 'quota-head' },
      h('strong', {}, label),
      h('span', {}, h('strong', {}, num(q.remaining)), q.limit ? ` / ${t('{limit} restants', { limit: num(q.limit) })}` : ` ${t('restants')}`,
        q.resetAt ? h('span', { class: 'muted small' }, ` · ${t('remis à zéro à {time}', { time: hm(resetOf(q)) })}`) : null)),
    shareBar(share, { role: 'img', 'aria-label': t('{n} % restants', { n: Math.round(share * 100) }) }),
    hint ? h('p', { class: 'muted small' }, hint) : null);
}

const REFRESH_MS = 60_000;
const listeners = new Set();
let timer = null;
let pop = null;
// « Tout voir » asked: Réglages scrolls to its « Quotas GitHub » block once drawn.
let scrollWanted = false;

/** Called again after each read (« À faire » redraws its line). */
export function onQuota(fn) {
  listeners.add(fn);
}

/** True once: Réglages was opened from the panel (« Tout voir »). */
export function takeQuotaScroll() {
  const wanted = scrollWanted;
  scrollWanted = false;
  return wanted;
}

/** « Tout voir »: on Réglages already, no page change to wait for. */
function openQuotaSettings() {
  const block = document.getElementById('reglages-quotas');
  if (block) block.scrollIntoView({ block: 'start' });
  else scrollWanted = true;
  closePop();
}

/** « à 14:30 », or « mardi à 09:00 » when it is not today. */
export function resetWhen(iso) {
  const d = new Date(iso);
  const today = d.toDateString() === new Date().toDateString();
  return today ? t('à {time}', { time: hm(iso) }) : t('{day} à {time}', { day: d.toLocaleDateString(locale, { weekday: 'long' }), time: hm(iso) });
}

/** « Abonnement de alice » ; the token of Réglages (accounts off) ; a common token of an older version. */
export const subscriptionName = (s) => (s.shared ? (s.old ? t('Ancien jeton commun') : t('Jeton de Réglages')) : t('Abonnement de {name}', { name: s.username ?? '?' }));

/** Claude subscriptions whose limit is reached (seen by the automatic loops), mine first. */
export function claudeLimited() {
  return (state.quota?.claude ?? []).filter((s) => s.limited).sort((a, b) => Number(b.mine) - Number(a.mine));
}

/** One Claude subscription: limit reached or not, what runs, what waits. */
function claudeRow(s) {
  const parts = [
    s.working ? t('{n} en cours', { n: s.working }) : null,
    s.queued ? t('{n} en file', { n: s.queued }) : null,
    tn(s.repos, '{n} dépôt', '{n} dépôts'),
  ].filter(Boolean).join(' · ');
  return h('div', { class: `quota-row${s.limited ? ' is-low' : ''}` },
    h('div', { class: 'quota-head' },
      h('strong', {}, subscriptionName(s), s.mine ? h('span', { class: 'muted small' }, ` (${t('le vôtre')})`) : null),
      s.limited
        ? h('span', { class: 'badge st st-error' }, t('Limite atteinte'))
        : h('span', { class: 'badge st st-done' }, t('Pas de limite vue'))),
    h('p', { class: 'muted small' },
      s.limited
        ? `${s.limited.resetAt ? t('Reprise {when}', { when: resetWhen(s.limited.resetAt) }) : t('Heure de reprise inconnue')} · ${t('{n} en attente ({names})', { n: s.limited.count, names: `${s.limited.names.join(', ')}${s.limited.count > s.limited.names.length ? '…' : ''}` })} · ${parts}`
        : parts),
    s.old ? h('p', { class: 'small' }, t('À remplacer : « Jeton Claude » dans Mes intégrations met le vôtre sur ces dépôts.')) : null);
}

/** REST calls short (below the reserve of the automatic loops): { remaining, resetAt }, else null. */
export function quotaShort() {
  const q = state.quota;
  if (!q?.core || q.core.remaining >= q.reserve) return null;
  return { remaining: q.core.remaining, resetAt: resetOf(q.core), reserve: q.reserve };
}

/** ok, warn (under 20 %), error (under the reserve), unknown. */
function tone(q) {
  if (!q?.core) return 'unknown';
  if (q.core.remaining < q.reserve) return 'error';
  if (q.core.limit && q.core.remaining < q.core.limit * 0.2) return 'warn';
  return 'ok';
}

function renderGauge() {
  const button = document.getElementById('quota');
  if (!button) return;
  const q = state.quota;
  if (!q?.tokenSet) {
    button.hidden = true;
    return;
  }
  button.hidden = false;
  const core = q.core;
  const share = core?.limit ? Math.max(0, Math.min(1, core.remaining / core.limit)) : 1;
  button.className = `quota-gauge quota-${tone(q)}`;
  button.title = core
    ? core.resetAt
      ? t('Appels GitHub restants : {remaining} / {limit}, remis à zéro à {time}. Cliquez pour le détail.', { remaining: num(core.remaining), limit: num(core.limit), time: hm(resetOf(core)) })
      : t('Appels GitHub restants : {remaining} / {limit}. Cliquez pour le détail.', { remaining: num(core.remaining), limit: num(core.limit) })
    : t('Appels GitHub : pas encore connus (aucun appel depuis le démarrage). Cliquez pour le détail.');
  button.setAttribute('aria-expanded', String(Boolean(pop)));
  button.replaceChildren(
    h('span', { class: 'quota-gauge-head' },
      h('span', { class: 'quota-gauge-label' }, t('API GitHub')),
      h('span', { class: 'quota-gauge-value' }, core ? num(core.remaining) : '—', core?.limit ? h('span', { class: 'quota-gauge-limit' }, ` / ${num(core.limit)}`) : null)),
    core ? shareBar(share, { 'aria-hidden': 'true' }) : shareBar(0, { 'aria-hidden': 'true' }),
  );
  if (pop) fillPop();
}

function fillPop() {
  const q = state.quota ?? {};
  const short = quotaShort();
  pop.replaceChildren(...[
    h('div', { class: 'quota-pop-head' },
      h('strong', {}, t('Quotas GitHub')),
      h('button', { class: 'icon-button', type: 'button', 'aria-label': t('Fermer'), onclick: closePop }, '✕')),
    short ? h('p', { class: 'alert alert-warn small' }, t('Sous {n} appels : les boucles automatiques attendent la remise à zéro, vos clics passent d’abord.', { n: num(short.reserve) })) : null,
    quotaRow(t('REST (par heure)'), q.core),
    quotaRow(t('GraphQL (par heure)'), q.graphql),
    quotaRow(t('Recherche (par minute)'), q.search),
    h('div', { class: 'quota-pop-top' },
      h('strong', { class: 'small' }, t('Plus gros consommateurs, dernière heure')),
      q.top?.length
        ? h('ul', {}, q.top.map((c) => h('li', {},
            h('span', {}, capital(ts(c.source))),
            h('span', { class: 'muted' }, `${num(c.count)}${c.free ? ` ${t('(+{n} gratuits)', { n: num(c.free) })}` : ''}`))))
        : h('p', { class: 'muted small' }, t('Aucun appel pour l’instant.'))),
    h('a', { href: '#/reglages', class: 'small', onclick: openQuotaSettings }, t('Tout voir dans Réglages →')),
    q.claude?.length
      ? h('div', { class: 'quota-pop-claude' },
          h('strong', {}, t('Abonnements Claude')),
          q.claude.map(claudeRow),
          h('p', { class: 'muted small' }, t('Ce que l’appli a vu, sans appel en plus. Le pourcentage utilisé (5 h, semaine) n’est pas lisible avec un jeton « claude setup-token ».')))
      : null,
  ].filter(Boolean));
}

function onOutside(e) {
  if (pop && !pop.contains(e.target) && !document.getElementById('quota')?.contains(e.target)) closePop();
}
function onKey(e) {
  if (e.key === 'Escape') closePop();
}

function closePop() {
  if (!pop) return;
  pop.remove();
  pop = null;
  document.removeEventListener('click', onOutside, true);
  document.removeEventListener('keydown', onKey);
  window.removeEventListener('hashchange', closePop);
  document.getElementById('quota')?.setAttribute('aria-expanded', 'false');
}

/** The panel: the three quotas, the biggest users, a link to Réglages. */
export function openQuotaPop() {
  if (pop) return closePop();
  const button = document.getElementById('quota');
  pop = h('div', { class: 'quota-pop', role: 'dialog', 'aria-label': t('Quotas GitHub et abonnements Claude') });
  fillPop();
  document.body.append(pop);
  // Computer: next to the gauge of the menu; phone: under the top bar (CSS).
  const rect = button?.getBoundingClientRect();
  if (rect && window.matchMedia('(min-width: 641px)').matches) {
    pop.style.left = `${Math.round(rect.right + 10)}px`;
    pop.style.top = `${Math.max(10, Math.round(Math.min(rect.top, window.innerHeight - pop.offsetHeight - 10)))}px`;
  }
  button?.setAttribute('aria-expanded', 'true');
  document.addEventListener('click', onOutside, true);
  document.addEventListener('keydown', onKey);
  window.addEventListener('hashchange', closePop);
  loadQuota(); // fresh numbers
}

/** Reads the quotas now, then every minute. */
export async function loadQuota() {
  if (isLoggedOut()) return; // read again at the next login
  try {
    state.quota = await api('quota');
  } catch {
    // the app itself out of reach: the next read says it
  }
  if (isLoggedOut()) return;
  renderGauge();
  for (const fn of listeners) fn();
  clearTimeout(timer);
  timer = setTimeout(loadQuota, REFRESH_MS);
}

/** Once: the gauge opens the panel. */
export function setupQuota() {
  document.getElementById('quota')?.addEventListener('click', openQuotaPop);
  loadQuota();
}
