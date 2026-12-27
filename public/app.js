// -----------------------------------------------------------------------------
// External Integration Studio — browser side. Plain JavaScript, no build step.
// Every text coming from the tracker, the forum or GitHub is inserted with
// textContent (see `h()`), never with innerHTML.
// -----------------------------------------------------------------------------

import { api, errorBox, hasUnsaved, leaveOk, newNav, notify, setView } from './ui.js';
import { locale, setupLangSwitch, t, tn, translatePage } from './i18n.js';
import { authDisabled, authStart, currentUser, showAccount, showUsers } from './auth.js';
import { readPref, state, writePref } from './views/shared.js';
import { showDashboard } from './views/dashboard.js';
import { showLaunch } from './views/launch.js';
import { purgeDrafts } from './views/drafts.js';
import { closeStream, showFollow } from './views/dev.js';
import { pageTrail } from './trail.js';
import { follow } from './views/follow.js';
import { showBatch } from './views/batch.js';
import { loadThreads, resetThreads, showThreads } from './views/threads.js';
import { showMine } from './views/mine.js';
import { resetMine } from './views/mine-list.js';
import { closeImport } from './views/import.js';
import { showSettings } from './views/settings.js';
import { showStats } from './views/stats.js';
import { loadServices } from './views/services.js';
import { loadQuota, setupQuota } from './views/quota.js';
import { setupThemeSwitch } from './appearance.js';

/** Left menu (computer): folded to its icons, or open. Remembered in this browser. */
function setupNavFold() {
  const button = document.getElementById('nav-fold');
  if (!button) return;
  const apply = (folded) => {
    document.body.classList.toggle('nav-folded', folded);
    const label = folded ? t('Déplier le menu') : t('Replier le menu');
    button.setAttribute('aria-expanded', String(!folded));
    button.setAttribute('aria-label', label);
    button.title = label;
  };
  apply(readPref('navFolded') === '1');
  button.addEventListener('click', () => {
    const folded = !document.body.classList.contains('nav-folded');
    apply(folded);
    writePref('navFolded', folded ? '1' : '0');
  });
}
translatePage(); // the fixed texts of index.html
setupLangSwitch();
setupThemeSwitch();
setupNavFold();

/** Height of the top bar (it grows on phones: simulation strip, wrapped items), for what sticks under it. */
function trackTopbarHeight() {
  const bar = document.querySelector('.topbar');
  if (!bar || typeof ResizeObserver !== 'function') return;
  const set = () => document.documentElement.style.setProperty('--topbar-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
  new ResizeObserver(set).observe(bar);
  set();
}
trackTopbarHeight();

// --- router --------------------------------------------------------------------

const trail = pageTrail(window);
// A tab of the page shown (Réglages): the address follows, the page is not drawn again.
window.addEventListener('eic:address', () => trail.draw());
let asking = false;

/** The address changed (link, back button, code): the page follows, unless it holds something to save. */
async function onHashChange() {
  if (asking) return; // the answer to the question below settles where to go
  if (trail.onShown()) return; // back on the page kept (« Rester »)
  if (hasUnsaved()) {
    asking = true;
    const ok = await leaveOk();
    asking = false;
    if (!ok) {
      trail.stay();
      return;
    }
  }
  route();
}

// Closing or reloading the tab: the browser asks, with its own words.
window.addEventListener('beforeunload', (e) => {
  if (!hasUnsaved()) return;
  e.preventDefault();
  e.returnValue = ''; // older browsers
});

function route() {
  newNav(); // the answers still awaited by the page left are not drawn
  trail.draw();
  if (!currentUser()) return undefined;
  const hash = location.hash.replace(/^#\/?/, '');
  const [page, ...rest] = hash.split('/');
  const nav = {
    '': 'dashboard',
    lancer: 'dashboard',
    'mes-integrations': 'mine',
    issues: 'threads',
    suivi: 'mine',
    lot: 'mine',
    statistiques: 'stats',
    reglages: 'settings',
    compte: 'account',
    utilisateurs: 'users',
  }[page];
  document.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page'); // an empty value would mean « no »
    else a.removeAttribute('aria-current');
  });
  // Phones: the tabs are at the bottom, the top bar says which page this is.
  const pageName = document.getElementById('page-name');
  if (pageName) {
    pageName.textContent = { account: t('Mon compte') }[nav]
      ?? document.querySelector(`[data-nav="${nav}"] .nav-label`)?.textContent ?? '';
  }
  // Phones: the tabs scroll sideways; keep the current one in view.
  const current = document.querySelector('.nav [aria-current]');
  const bar = current?.parentElement;
  if (bar && bar.scrollWidth > bar.clientWidth) {
    bar.scrollLeft = current.offsetLeft - (bar.clientWidth - current.offsetWidth) / 2;
  }
  if (page !== 'suivi') closeStream();
  if (page === 'lancer') return showLaunch(decodeURIComponent(rest.join('/')));
  if (page === 'suivi') return showFollow(decodeURIComponent(rest[0] ?? ''), rest[1]);
  if (page === 'mes-integrations') return showMine();
  if (page === 'issues') return showThreads();
  if (page === 'lot') return showBatch(decodeURIComponent(rest[0] ?? ''));
  if (page === 'statistiques') return showStats();
  if (page === 'reglages') return showSettings();
  if (page === 'compte') return showAccount();
  if (page === 'utilisateurs') return showUsers();
  return showDashboard();
}

// A click on the menu item of the page shown (same address, no hashchange): read again.
document.addEventListener('click', async (e) => {
  const link = e.target.closest?.('a[data-nav]');
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  const page = (hash) => hash.replace(/^#\/?/, '');
  if (page(link.getAttribute('href') ?? '') !== page(location.hash)) return;
  e.preventDefault();
  if (!(await leaveOk())) return;
  if (link.dataset.nav === 'dashboard') state.dashboard = null;
  if (link.dataset.nav === 'threads') resetThreads();
  route();
});

/** What the previous user saw: cleared at logout, at a 401 and at each login. */
function resetUserState() {
  newNav(); // the pending answers are not drawn
  closeStream(); // live streams: their events would redraw the page over the login page
  closeImport();
  state.dashboard = null;
  state.selection.clear();
  resetThreads();
  resetMine();
  follow.integ = null; // the follow page starts afresh (message draft included)
}

/** A token in its last 7 days: said once a day in this browser (the alerts say it too). */
function warnTokens() {
  const today = new Date().toDateString();
  for (const [kind, view] of Object.entries({ GitHub: state.status.tokens?.github, Claude: state.status.tokens?.claude })) {
    if (!view?.soon || readPref(`tokenWarned${kind}`) === today) continue;
    writePref(`tokenWarned${kind}`, today);
    const over = view.days < 0 || new Date(view.expiresAt).getTime() <= Date.now();
    const when = new Date(view.expiresAt).toLocaleDateString(locale);
    notify(
      over
        ? t('Votre jeton {kind} a expiré le {when}.', { kind, when })
        : t('Votre jeton {kind} expire le {when} ({left}).', {
          kind,
          when,
          left: view.days < 1 ? t('aujourd’hui') : tn(view.days, 'dans {n} jour', 'dans {n} jours'),
        }),
      { tone: over ? 'error' : 'warn', title: t('Jeton à refaire'), sticky: true, action: { label: t('Ouvrir Mon compte'), onclick: () => { location.hash = authDisabled() ? '#/reglages' : '#/compte'; } } },
    );
  }
}

let routing = false;
let quotaReady = false;

/** Called once the user is logged in (and again after each new login). */
async function onLoggedIn() {
  resetUserState();
  try {
    state.status = await api('status');
    state.dashboard = null;
    document.getElementById('mode').hidden = !state.status.dryRun;
    document.body.classList.toggle('dry-run', Boolean(state.status.dryRun));
  } catch (err) {
    setView(errorBox(err.message));
    return;
  }
  warnTokens();
  purgeDrafts();
  if (!routing) {
    window.addEventListener('popstate', trail.mark);
    window.addEventListener('hashchange', onHashChange);
    routing = true;
  }
  route();
  if (state.status.githubTokenSet) loadThreads().catch(() => {}); // the counter of the menu
  loadServices(); // state of GitHub and Claude, in the menu
  if (!quotaReady) {
    quotaReady = true;
    setupQuota(); // GitHub quotas, in the menu (top bar on phones)
  } else {
    loadQuota(); // stopped while logged out
  }
}

authStart(onLoggedIn, resetUserState);
