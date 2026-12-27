// -----------------------------------------------------------------------------
// Shared by the screens: the state of the page, the small per-browser
// preferences, labels and badges used by several views.
// -----------------------------------------------------------------------------

import { locale, t, ts } from '../i18n.js';
import { extLink, h, navId, notify } from '../ui.js';

export const state = {
  status: null,
  dashboard: null,
  search: '',
  category: '',
  limits: { free: 60, progress: 60, exists: 60 },
  selection: new Map(), // ideas chosen for a batch: key -> name
  showExists: readPref('showExists') === '1', // « Existe » column folded by default
  showHidden: readPref('showHidden') === '1', // ideas put aside with « Masquer »
};

/** Small per-browser preferences (folded panels…); never required. */
export function readPref(key) {
  try {
    return localStorage.getItem(`eic:${key}`);
  } catch {
    return null;
  }
}

export function writePref(key, value) {
  try {
    localStorage.setItem(`eic:${key}`, value);
  } catch {
    /* private window: not kept */
  }
}

export const BATCH_MAX = 10;

// --- helpers -----------------------------------------------------------------

export function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

// Store categories: the server gives their French label (src/categories.js).
const CATEGORY_LABELS = {
  climate: t('Chauffage et climatisation'),
  lighting: t('Éclairage, prises et volets'),
  energy: t('Énergie'),
  security: t('Sécurité et caméras'),
  multimedia: t('Multimédia'),
  appliances: t('Électroménager et jardin'),
  environment: t('Météo et environnement'),
  protocols: t('Protocoles et passerelles'),
  network: t('Réseau et présence'),
  notifications: t('Messagerie et notifications'),
  assistants: t('Assistants vocaux'),
  services: t('Services et vie quotidienne'),
  transport: t('Transports'),
  vehicles: t('Véhicules'),
  servers: t('Serveurs et informatique'),
  leisure: t('Loisirs'),
};

export function categoryLabel(key) {
  return CATEGORY_LABELS[key] ?? state.status?.categories.find((c) => c.key === key)?.label ?? key;
}

// Statuses of the community tracker (written in French there), and the one of the app.
const STATUS_LABELS = {
  Libre: t('Libre'),
  'En cours (dépôt GitHub)': t('En cours (dépôt GitHub)'),
  'Annoncée sur le forum': t('Annoncée sur le forum'),
  'Publiée (store)': t('Publiée (store)'),
  'Native Gladys': t('Native Gladys'),
  'Hors store, inactive': t('Hors store, inactive'),
  'Topic store posé, pas encore indexée': t('Topic store posé, pas encore indexée'),
  'Archivée, dépréciée ou supprimée': t('Archivée, dépréciée ou supprimée'),
  'Lancée depuis cette appli': t('Lancée depuis cette appli'),
};

/** A tracker status in the language of the page (an unknown one as it is). */
export function statusLabel(status) {
  return STATUS_LABELS[status] ?? status;
}

// --- shared bits for the next screens ---------------------------------------------

function slugify(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

export function defaultRepoName(name) {
  const slug = slugify(name).replace(/^gladys-/, '');
  return slug ? `gladys-${slug}` : '';
}

const STEP_LABELS = {
  todo: t('À faire'),
  running: t('En cours'),
  done: t('Fait'),
  warning: t('Attention'),
  error: t('Erreur'),
  skipped: t('Sautée'),
};

export const OVERALL_LABELS = {
  running: t('En cours'),
  done: t('Terminé'),
  warning: t('Terminé avec avertissements'),
  error: t('Erreur'),
  todo: t('Incomplet'),
};

/**
 * Where an integration really is: the launch (repository, issue…) is only the
 * start; after it come Claude's development, then the publication.
 */
export function phaseBadge(integ) {
  const launch = integ.status;
  if (launch === 'running') return h('span', { class: 'badge st st-running' }, t('Lancement en cours'));
  if (launch === 'error') return h('span', { class: 'badge st st-error' }, t('Erreur au lancement'));
  if (!['done', 'warning'].includes(launch)) return statusBadge(launch, OVERALL_LABELS);
  const publish = integ.publish?.status;
  if (publish === 'running') return h('span', { class: 'badge st st-running' }, t('Publication en cours'));
  if (publish === 'error') return h('span', { class: 'badge st st-error' }, t('Erreur de publication'));
  if (integ.release) return h('span', { class: 'badge st st-done' }, t('Publiée v{version}', { version: integ.release.version }));
  if (integ.simulate) return h('span', { class: 'badge st st-done' }, t('Lancement terminé'));
  return h('span', { class: 'badge st st-running', title: t('Lancement terminé ; Claude développe l’intégration, puis vient la publication') }, t('En développement'));
}

export function statusBadge(status, labels = STEP_LABELS) {
  return h('span', { class: `badge st st-${status}` }, labels[status] ?? status);
}

const named = (text, name) => new RegExp(`(^|[^\\p{L}\\p{N}-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}-])`, 'iu').test(text);

/**
 * What a forum message no longer matches: { extra, missing } among `items`
 * ([{ id, displayName, repo }]). extra: not chosen, but a line of the text begins with it
 * (or links its repository); missing: chosen, but nowhere in the text. `original`: the
 * message of the server; a name it does not write that way itself is never « missing ».
 */
export function forumMismatch(text, items, chosen, original) {
  const plain = (s) => String(s ?? '').replace(/\\(?=[^\p{L}\p{N}\s])/gu, ''); // markdown escapes
  const linked = (s, item) => Boolean(item.repo) && named(s, `github.com/${item.repo}`);
  const lines = plain(text).split('\n').map((l) => l.replace(/^[\s>*_•–+-]+/, ''));
  // The longest name first: a line « Zed 2 : … » is not about « Zed ».
  const byLength = [...items].sort((a, b) => b.displayName.length - a.displayName.length);
  const told = new Set();
  for (const line of lines) {
    const first = byLength.find((i) => line.toLowerCase().startsWith(i.displayName.toLowerCase()) && named(line.slice(0, i.displayName.length + 1), i.displayName));
    if (first) told.add(first.id);
    for (const i of items) if (linked(line, i)) told.add(i.id);
  }
  const cited = (s, item) => named(plain(s), item.displayName) || linked(plain(s), item);
  return {
    extra: items.filter((i) => !chosen.has(i.id) && told.has(i.id)),
    missing: items.filter((i) => chosen.has(i.id) && !told.has(i.id) && !cited(text, i) && (i.waiting || cited(original, i))),
  };
}

/** The orders of « Mes intégrations »; '' = most recent first. */
export const MINE_SORTS = ['', 'name', 'status', 'release'];

/**
 * `list` in the order `sort`. `rankOf`: place of the status of an integration (the lowest
 * first). Same place: most recent first. Never published: after the published ones.
 */
export function sortMine(list, sort, rankOf, lang) {
  const text = (v) => String(v ?? '');
  const newest = (a, b) => (text(a) < text(b) ? 1 : text(a) > text(b) ? -1 : 0); // ISO dates
  const recent = (a, b) => newest(a.createdAt, b.createdAt);
  const { compare } = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  const order = {
    name: (a, b) => compare(text(a.displayName), text(b.displayName)) || recent(a, b),
    status: (a, b) => rankOf(a) - rankOf(b) || recent(a, b),
    release: (a, b) => Boolean(b.release) - Boolean(a.release) || newest(a.release?.at, b.release?.at) || recent(a, b),
  }[sort] ?? recent;
  return [...list].sort(order);
}

export function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

export function fmtTime(iso) {
  return iso ? new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
}

const CHECK_ICONS = { true: '✓', false: '✗', null: '?' };

export function renderChecks(checks) {
  return h(
    'ul',
    { class: 'checks' },
    checks.map((c) =>
      h(
        'li',
        { class: `check check-${c.warn ? 'warn' : c.ok === true ? 'ok' : c.ok === false ? 'ko' : 'unknown'}` },
        h('span', { class: 'check-icon', 'aria-hidden': 'true' }, c.warn ? '!' : CHECK_ICONS[String(c.ok)]),
        h('strong', {}, ts(c.label)),
        ' ',
        h('span', {}, ts(c.message)),
        c.link ? [' ', extLink(c.link, t('voir'))] : null,
        c.notes?.length
          ? h(
              'ul',
              { class: 'check-notes' },
              c.notes.map((n) => h('li', { class: 'small' }, ts(n.text), ' ', n.link ? extLink(n.link, t('lire')) : null)),
            )
          : null,
      ),
    ),
  );
}

/** Imported and never published: nothing is merged nor published by itself until someone says so (as autoPublishMode on the server). */
export const waitsForConsent = (integ) => Boolean(integ.imported && !integ.release && !integ.autoPublish);

/** A launch or a batch just started: its page, or a notice with a link when another page was opened meanwhile. */
export function openLaunched(nav, hash, title) {
  if (nav === navId()) location.hash = hash;
  else notify(t('Lancement démarré.'), { title, tone: 'ok', action: { label: t('Voir le suivi'), onclick: () => { location.hash = hash; } } });
}
