// -----------------------------------------------------------------------------
// Shared browser helpers: DOM builder, API calls, small view helpers.
// Every text coming from outside is inserted with textContent (see `h()`),
// never with innerHTML.
// -----------------------------------------------------------------------------

import { locale, t, ts } from './i18n.js';

/** Called when the API answers 401 (session expired): shows the login page. */
let onLoggedOut = () => {};
export function setLoggedOutHandler(fn) {
  onLoggedOut = fn;
}

/** The login page (or a forced step) is shown: the app pages must not draw over it. */
export const isLoggedOut = () => document.body.classList.contains('logged-out');

// Navigation counter: +1 at each page change (and at logout). A page keeps the value
// it started with and checks it after each wait: a slow answer for a page left since
// never draws over the current one.
let navCount = 0;
export const navId = () => navCount;
let unsaved = null; // of the page shown: () => true while leaving it would lose what was typed
/** The page shown says when it holds something not saved (null: nothing to say). */
export const guardLeave = (fn) => { unsaved = fn; };
export const hasUnsaved = () => Boolean(unsaved?.());
/** Before leaving the page: true at once when nothing would be lost, else asked. */
export const leaveOk = async () => !hasUnsaved()
  || ask(t('Quitter cette page ? Les modifications non enregistrées seront perdues.'), { ok: t('Quitter'), cancel: t('Rester'), danger: true, title: t('Modifications non enregistrées') });

let headingWanted = false; // a new page: its title gets the focus once drawn
export function newNav() {
  unsaved = null; // the page that had something unsaved is left
  navCount += 1;
  headingWanted = true;
  return navCount;
}

/** Builds an element. Strings and numbers become text nodes. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'href') el.setAttribute('href', safeHref(value));
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

/** Only http(s) links and in-app hashes are allowed. */
export function safeHref(value) {
  const s = String(value);
  if (s.startsWith('#')) return s;
  try {
    const url = new URL(s, document.baseURI);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '#';
  } catch {
    return '#';
  }
}

export function extLink(href, label) {
  return h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label);
}

/** The answer of the server, whatever it holds; an error (as api() throws it) when it refuses. */
async function request(path, { method = 'GET', body } = {}) {
  const init = {
    method,
    headers: {
      accept: 'application/json',
      ...(method !== 'GET' ? { 'x-requested-with': 'integration-studio' } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  };
  // No answer at all (no `status` on the error): said in the language of the page, not of the browser.
  const response = await fetch(`api/${path}`, init).catch(() => {
    throw new Error(t('Serveur injoignable : vérifiez la connexion, puis réessayez.'));
  });
  if (response.ok) return response;
  const data = await response.json().catch(() => ({}));
  const loggedOut = response.status === 401 && data.details?.login;
  if (loggedOut) onLoggedOut();
  // The message of the server, in the language of the page; `raw`: as written (French).
  const error = new Error(data.error ? ts(data.error) : t('Erreur {status}', { status: response.status }));
  error.raw = data.error ?? '';
  error.details = data.details;
  error.status = response.status;
  if (loggedOut) error.loggedOut = true; // the login page is shown: nothing more to draw
  throw error;
}

export async function api(path, options) {
  return (await request(path, options)).json().catch(() => ({}));
}

/** A file made by the server, saved by the browser under `name`. */
export async function downloadFile(path, name, options) {
  const blob = await (await request(path, options)).blob().catch(() => {
    throw new Error(t('Serveur injoignable : vérifiez la connexion, puis réessayez.'));
  });
  const url = URL.createObjectURL(blob);
  const link = h('a', { download: name, hidden: true });
  link.href = url; // h() only takes http(s) links
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // the browser may still be reading it
}

export function formatDate(iso) {
  return new Date(iso).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
}

/** Copies a text; false when the browser refuses (no clipboard over plain HTTP: the older command is tried). */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const back = document.activeElement;
    const area = h('textarea', { class: 'visually-hidden', readonly: true, 'aria-hidden': 'true' });
    area.value = text;
    document.body.append(area);
    area.select();
    let done = false;
    try {
      done = document.execCommand('copy');
    } catch {
      /* not supported either */
    }
    area.remove();
    back?.focus({ preventScroll: true });
    return done;
  }
}

// --- buttons redrawn while their action runs ----------------------------------------

const running = new Map(); // key of a button -> its text while its action runs (null: unchanged)
const before = new WeakMap(); // button -> { nodes, disabled } before its action

function showRunning(button, text) {
  if (!before.has(button)) before.set(button, { nodes: [...button.childNodes], disabled: button.disabled });
  button.disabled = true;
  if (text) button.textContent = text;
}

const twins = (button) => (button.dataset.key ? new Set([button, ...document.querySelectorAll(`[data-key="${CSS.escape(button.dataset.key)}"]`)]) : [button]);

/**
 * Names a control: a redraw gives the focus back to the new one (keepFocus), and a
 * button drawn again while its action runs (hold) stays disabled, with its progress.
 */
export function keyed(key, el) {
  el.dataset.key = key;
  if (running.has(key)) showRunning(el, running.get(key));
  return el;
}

/** The action of a button starts, or goes on: disabled, `text` shown instead of its own. */
export function hold(button, text = null) {
  if (!button) return;
  if (button.dataset.key) running.set(button.dataset.key, text);
  for (const b of twins(button)) showRunning(b, text);
}

/** The action of a button is over. */
export function release(button) {
  if (!button) return;
  if (button.dataset.key) running.delete(button.dataset.key);
  for (const b of twins(button)) {
    const was = before.get(b);
    if (!was) continue;
    b.disabled = was.disabled;
    b.replaceChildren(...was.nodes);
    before.delete(b);
  }
}

/** Finds a control (keyed) or a link of the page again after a redraw: selector and rank. */
function placeOf(el) {
  const selector = el?.dataset?.key
    ? `[data-key="${CSS.escape(el.dataset.key)}"]`
    : el?.tagName === 'A' && el.hasAttribute('href') ? `#view a[href="${CSS.escape(el.getAttribute('href'))}"]` : null;
  return selector && { selector, rank: [...document.querySelectorAll(selector)].indexOf(el) };
}

/**
 * Runs a redraw, then gives the focus back to the field that had it (caret included)
 * when that field is still on the page: moved by the redraw, not rebuilt. A control
 * rebuilt (keyed, or a link): the focus goes to the new one.
 */
export function keepFocus(redraw) {
  const active = document.activeElement;
  const place = placeOf(active);
  let range = null;
  try {
    if (typeof active?.selectionStart === 'number') range = [active.selectionStart, active.selectionEnd, active.selectionDirection];
  } catch {
    /* no caret in this field */
  }
  const scroll = active?.scrollTop;
  redraw();
  if (!active || active === document.body || document.activeElement === active) return;
  // Rebuilt: the new one, unless something else took the focus meanwhile.
  const target = active.isConnected
    ? active
    : place && document.activeElement === document.body ? document.querySelectorAll(place.selector)[place.rank] : null;
  if (!target) return;
  target.focus({ preventScroll: true });
  try {
    if (range) target.setSelectionRange(...range);
  } catch {
    /* no caret in this field */
  }
  if (scroll) target.scrollTop = scroll;
}

function drawView(children) {
  const view = document.getElementById('view');
  const nodes = children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false);
  if (!headingWanted) {
    keepFocus(() => view.replaceChildren(...nodes));
    return;
  }
  view.replaceChildren(...nodes);
  // A new page: its title gets the focus (screen readers say where we are). Kept for
  // the next draw while the page is still loading (no title yet, or « Chargement… »).
  const title = view.querySelector('h1');
  if (title) {
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }
  headingWanted = !title || nodes.some((n) => n.classList?.contains('loading'));
}

/** Draws the page. Refused while the login page is shown (a late answer, a 401). */
export function setView(...children) {
  if (isLoggedOut()) return;
  drawView(children);
}

/** Draws the login page (and the other steps before the app). */
export function setAuthView(...children) {
  headingWanted = false;
  drawView(children);
}

export function errorBox(message) {
  return h('div', { class: 'alert alert-error', role: 'alert' }, message);
}

export function loading(text = t('Chargement…')) {
  return h('p', { class: 'muted loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), text);
}

/** The address of a tab of the page shown: no new entry in the history, nothing drawn again. */
export function replaceAddress(hash) {
  if (location.hash === hash) return;
  history.replaceState(history.state, '', `${location.href.split('#')[0]}${hash}`);
  window.dispatchEvent(new Event('eic:address'));
}

const bone = (kind) => h('span', { class: `bone bone-${kind}` });
const times = (n, make) => Array.from({ length: n }, make);
// Outline of what is coming, by kind of page.
const SKELETONS = {
  rows: () => times(6, () => h('div', { class: 'bone-row' }, bone('round'), h('span', { class: 'bone-lines' }, bone('title'), bone('text')), bone('pill'))),
  board: () => h('div', { class: 'bone-board' }, times(3, (_, col) => h('div', { class: 'bone-block' }, bone('title'), times(3 - col, () => h('div', { class: 'bone-card' }, bone('title'), bone('text'), bone('pill')))))),
  tiles: () => [
    h('div', { class: 'bone-tiles' }, times(4, () => h('div', { class: 'bone-block' }, bone('text'), bone('number')))),
    h('div', { class: 'bone-block' }, bone('title'), bone('chart')),
  ],
  form: () => times(2, () => h('div', { class: 'bone-block' }, bone('title'), times(3, () => [bone('text'), bone('field')]))),
};

/**
 * A page or a panel being read: the outline of what is coming ('rows', 'board',
 * 'tiles', 'form'). `text`: said to screen readers; `shown`: written above too (long readings).
 */
export function skeleton(kind, text = t('Chargement…'), { shown = false } = {}) {
  return h('div', { class: 'loading skeleton', role: 'status' },
    h('p', { class: shown ? 'muted small' : 'visually-hidden' }, text),
    h('div', { class: 'skeleton-shapes', 'aria-hidden': 'true' }, SKELETONS[kind]()));
}

/** Page header: optional back link, title with badges, intro text. `wide`: the page uses the whole width. */
export function pageHead({ title, back, badges, intro, meta, actions, wide = false } = {}) {
  return h(
    'header',
    { class: `page-head${wide ? ' page-head-wide' : ''}` },
    back ? h('a', { class: 'back-link', href: back.href }, h('span', { 'aria-hidden': 'true' }, '←'), back.label) : null,
    h('div', { class: 'page-title' }, h('h1', {}, title), badges ?? null, actions ? h('div', { class: 'page-actions' }, actions) : null),
    meta ? h('p', { class: 'page-meta' }, meta) : null,
    intro ? h('p', { class: 'page-intro', title: t('Toucher pour tout lire'), onclick: (e) => e.currentTarget.classList.toggle('is-open') }, intro) : null,
  );
}

/** Row of small summary tiles: [{ label, value, tone: 'ok' | 'warn' | 'error' | undefined }]. `big`: the numbers are what the page is about. */
export function statTiles(items, { big = false } = {}) {
  return h(
    'dl',
    { class: `stat-tiles${big ? ' stat-tiles-big' : ''}` },
    items.filter(Boolean).map(({ label, value, tone, hint }) =>
      h('div', { class: `stat-tile${tone ? ` stat-${tone}` : ''}` }, h('dt', {}, label), h('dd', {}, value), hint ? h('p', { class: 'stat-hint' }, hint) : null),
    ),
  );
}

// Line icons (24×24, stroke = currentColor). Fixed strings written here, never outside input.
const ICONS = {
  key: '<path d="m21 2-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
  flask:
    '<path d="M10 2v7.5a2 2 0 0 1-.2.9L4.7 20.5a1 1 0 0 0 .9 1.5h12.8a1 1 0 0 0 .9-1.5l-5.1-10.1a2 2 0 0 1-.2-.9V2"/><path d="M8.5 2h7M7 16h10"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z"/>',
  contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M12 7l6.7-1M12 12h9M12 17l6.7 1"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  download: '<path d="M12 3v12m0 0-4-4m4 4 4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  inbox:
    '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
};

/** An inline SVG icon from ICONS. */
export function icon(name, size = 16) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" ` +
    `stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] ?? ''}</svg>`;
  const el = document.importNode(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement, true);
  el.setAttribute('aria-hidden', 'true');
  el.classList.add('icon');
  return el;
}

/** Friendly block for a page or tab with nothing to show. */
export function emptyState(iconName, title, ...text) {
  return h(
    'div',
    { class: 'empty-state' },
    h('span', { class: 'empty-icon' }, icon(iconName, 22)),
    h('p', { class: 'empty-title' }, title),
    text.length ? h('p', { class: 'muted' }, text) : null,
  );
}

/** A long help text: its first sentence, « en savoir plus » shows the rest. */
export function hintText(text) {
  if (typeof text !== 'string' || text.length <= 160) return h('span', { class: 'muted small' }, text);
  const cut = text.search(/[.:;] /);
  if (cut < 20 || cut > 180) return h('span', { class: 'muted small' }, text);
  const rest = h('span', { class: 'hint-rest', hidden: true }, text.slice(cut + 1));
  const more = h(
    'button',
    {
      class: 'link-more',
      type: 'button',
      onclick: (e) => {
        e.preventDefault();
        rest.hidden = !rest.hidden;
        more.textContent = rest.hidden ? t('en savoir plus') : t('moins');
      },
    },
    t('en savoir plus'),
  );
  return h('span', { class: 'muted small' }, text.slice(0, cut + 1), rest, ' ', more);
}

export function field(label, control, { hint, error } = {}) {
  return h(
    'label',
    { class: 'field' },
    h('span', { class: 'field-label' }, label),
    control,
    hint ? hintText(hint) : null,
    error,
  );
}


// --- notifications and confirmations (instead of alert() and confirm()) -------------

function toastHost() {
  let host = document.getElementById('toasts'); // in index.html: a live region must exist before its messages
  if (!host) {
    host = h('div', { id: 'toasts', class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(host);
  }
  return host;
}

/** Lines of a message: one line, or a list when it has several (« ✓ X : … »). */
function messageBody(message) {
  const lines = String(message ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length <= 1) return h('p', { class: 'toast-text' }, lines[0] ?? '');
  // Paragraphs (a question with its details), or a list of results (« ✓ … », « ✗ … »).
  if (!lines.some((l) => /^[✓✗•–]/.test(l))) return h('div', { class: 'toast-paras' }, lines.map((l) => h('p', { class: 'toast-text' }, l)));
  return h('ul', { class: 'toast-list' }, lines.map((l) => {
    const mark = /^([✓✗•–])\s*/.exec(l);
    const tone = mark?.[1] === '✓' ? 'ok' : mark?.[1] === '✗' ? 'error' : '';
    return h('li', { class: tone ? `is-${tone}` : '' }, mark ? h('span', { class: 'toast-mark', 'aria-hidden': 'true' }, mark[1]) : null, mark ? l.slice(mark[0].length) : l);
  }));
}

/**
 * A notification in the corner of the page; closes by itself (errors and long
 * messages stay longer). tone: 'info' | 'ok' | 'warn' | 'error'.
 */
export function notify(message, { tone = 'info', title, sticky = false, action = null } = {}) {
  const close = () => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 200);
  };
  const lines = String(message ?? '').split('\n').length;
  const el = h(
    'div',
    { class: `toast toast-${tone}`, role: tone === 'error' ? 'alert' : 'status' },
    h('div', { class: 'toast-body' }, title ? h('p', { class: 'toast-title' }, title) : null, messageBody(message),
      // action: { label, onclick } — one button under the text (« Actualiser »…).
      action ? h('button', { class: 'button small toast-action', type: 'button', onclick: action.onclick }, action.label) : null),
    h('button', { class: 'toast-close', type: 'button', 'aria-label': t('Fermer'), onclick: close }, '×'),
  );
  toastHost().append(el);
  if (sticky) return el; // closed by the caller (or the × button)
  const ms = tone === 'error' ? 12_000 : lines > 2 ? 15_000 : 5_000;
  let timer = setTimeout(close, ms);
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', () => {
    timer = setTimeout(close, 4000);
  });
  return el;
}

/** An error notification (none over the login page: a 401 already says it). */
export const notifyError = (message) => (isLoggedOut() ? null : notify(message, { tone: 'error' }));

/**
 * Confirmation in the page (instead of confirm()). Resolves true or false.
 * danger: red confirm button (deletion…).
 */
export function ask(message, { ok = t('Confirmer'), cancel = t('Annuler'), danger = false, title } = {}) {
  return new Promise((resolve) => {
    const dialog = h(
      'dialog',
      { class: 'dialog' },
      h(
        'form',
        { method: 'dialog' },
        title ? h('h2', { class: 'dialog-title' }, title) : null,
        messageBody(message),
        h(
          'div',
          { class: 'dialog-actions' },
          h('button', { class: 'button', value: 'cancel' }, cancel),
          h('button', { class: `button ${danger ? 'button-danger' : 'button-primary'}`, value: 'ok', autofocus: true }, ok),
        ),
      ),
    );
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'ok');
      dialog.remove();
    });
    document.body.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else resolve(window.confirm(message)); // very old browsers
  });
}

/**
 * Phones: the filter tabs scroll sideways. A fade on the right says « there is more »,
 * and the selected tab is brought into view.
 */
function hintUpdate(bar) {
  bar.classList.toggle('has-more', bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 2);
}

let hintBar = null; // the bar on the page: one resize listener for all the bars drawn

export function scrollHint(bar) {
  if (!hintBar) window.addEventListener('resize', () => hintBar.isConnected && hintUpdate(hintBar), { passive: true });
  hintBar = bar;
  if (!bar.dataset.hint) {
    bar.dataset.hint = '1';
    bar.addEventListener('scroll', () => hintUpdate(bar), { passive: true });
  }
  const current = bar.querySelector('[aria-pressed="true"]');
  if (current && bar.scrollWidth > bar.clientWidth) {
    bar.scrollLeft = current.offsetLeft - (bar.clientWidth - current.offsetWidth) / 2;
  }
  hintUpdate(bar);
}
