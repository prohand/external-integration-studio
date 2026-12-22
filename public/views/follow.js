// -----------------------------------------------------------------------------
// Follow screen of an integration: the steps of the launch, the publication.
// Its "Développement" tab and the page itself (showFollow) are in dev.js.
// -----------------------------------------------------------------------------

import { api, ask, extLink, formatDate, h, icon, navId, notifyError, pageHead, setView } from '../ui.js';
import { OVERALL_LABELS, phaseBadge, renderChecks, statusBadge } from './shared.js';
import { closeDevStream, openDevStream, refreshFollow, renderDev } from './dev.js';
import { locale, t, tn, ts } from '../i18n.js';

// --- follow screen ---------------------------------------------------------------------

export const follow = { integ: null, tab: 'lancement', open: new Set(), openLists: new Set(), live: {} };

function linkOrText(href, label, simulated) {
  return simulated ? h('span', { class: 'link-off', title: t('Simulation : n’existe pas') }, label) : extLink(href, label);
}

/** Launch progress: finished steps / all steps. */
function stepProgress(steps) {
  const finished = steps.filter((s) => ['done', 'skipped', 'warning'].includes(s.status)).length;
  return h(
    'div',
    { class: 'step-progress' },
    h('progress', { max: steps.length || 1, value: finished, 'aria-label': t('Avancement du lancement') }),
    h('span', { class: 'muted small' }, t('{done} / {total} étapes', { done: finished, total: steps.length })),
  );
}

/** Text with its https links made clickable (safe: text nodes + extLink). */
function linkify(text) {
  const parts = String(text ?? '').split(/(https:\/\/[^\s)]+[^\s).,;:])/g);
  return parts.map((part, i) => (i % 2 ? extLink(part, part.replace(/^https:\/\/(www\.)?/, '')) : part));
}

function renderStep(step, integ, { retryPath = `launches/${integ.id}/steps/${step.id}/retry`, busy = integ.status === 'running' } = {}) {
  const lines = step.status === 'running' ? (follow.live[step.id] ?? []) : step.log ?? [];
  const detailsOpen = follow.open.has(step.id) || step.status === 'running';
  const preview = step.data?.preview;
  const checks = step.data?.checks;

  const details = h(
    'details',
    { open: detailsOpen },
    h(
      'summary',
      {
        // Only a click by the user keeps a journal open across refreshes.
        onclick: (e) => {
          if (e.currentTarget.parentElement.open) follow.open.delete(step.id);
          else follow.open.add(step.id);
        },
      },
      t('Journal ({n})', { n: lines.length }),
    ),
    checks ? renderChecks(checks) : null,
    h(
      'pre',
      { class: 'log', dataset: { log: step.id } },
      lines.map((l) => h('span', { class: `log-${l.level}` }, `${new Date(l.t).toLocaleTimeString(locale)}  ${ts(l.message)}\n`)),
    ),
    preview
      ? h(
          'div',
          { class: 'files' },
          h('p', { class: 'small muted' }, t('Fichiers qui seraient écrits :')),
          Object.entries(preview).map(([path, content]) =>
            h('details', { class: 'file' }, h('summary', {}, path), h('pre', { class: 'log' }, content)),
          ),
        )
      : null,
  );

  return h(
    'li',
    { class: `step step-${step.status}` },
    h(
      'div',
      { class: 'step-head' },
      statusBadge(step.status),
      h('strong', {}, ts(step.title)),
      step.essential ? h('span', { class: 'badge', title: t('Une erreur ici arrête le lancement') }, t('essentielle')) : null,
      h('span', { class: 'spacer' }),
      // « Relancer » only where something went wrong (an error, or a step to check again).
      ['error', 'warning'].includes(step.status)
        ? h(
            'button',
            {
              class: `button small${step.status === 'error' ? ' button-primary' : ''}`,
              type: 'button',
              disabled: busy,
              onclick: async (e) => {
                const button = e.currentTarget;
                button.disabled = true;
                try {
                  await api(retryPath, { method: 'POST' });
                } catch (err) {
                  notifyError(err.message);
                  button.disabled = false;
                }
              },
            },
            t('Relancer'),
          )
        : null,
    ),
    step.message ? h('p', { class: 'step-msg' }, linkify(ts(step.message))) : null,
    step.status !== 'todo' && (lines.length || preview || checks) ? details : null,
  );
}

/**
 * Steps of a launch or a publication: the finished ones folded in one line
 * (« ✓ 15 étapes faites »), the others (error, warning, running, to do) shown.
 */
function stepList(steps, integ, { publish = false, busy } = {}, key = 'launch') {
  const options = (step) =>
    publish ? { retryPath: `launches/${integ.id}/publish/${step.id}/retry`, busy } : {};
  const running = steps.some((st) => st.status === 'running');
  const finished = steps.filter((st) => ['done', 'skipped'].includes(st.status));
  const fold = !running && finished.length >= 3;
  const shown = fold ? steps.filter((st) => !finished.includes(st)) : steps;
  const folded = fold
    ? h(
        'details',
        {
          class: 'steps-folded',
          open: follow.openLists.has(key),
          ontoggle: (e) => (e.currentTarget.open ? follow.openLists.add(key) : follow.openLists.delete(key)),
        },
        h('summary', {}, h('span', { class: 'steps-folded-mark', 'aria-hidden': 'true' }, '✓'),
          tn(finished.length, '{n} étape faite', '{n} étapes faites'),
          h('span', { class: 'muted small' }, ` · ${t('voir le détail')}`)),
        h('ol', { class: 'steps' }, finished.map((step) => renderStep(step, integ, options(step)))),
      )
    : null;
  return [folded, shown.length ? h('ol', { class: 'steps' }, shown.map((step) => renderStep(step, integ, options(step)))) : null];
}

/** "Publier": one click, then every publication step follows. */
function renderPublish(integ) {
  if (integ.simulate) {
    return h('p', { class: 'muted small' }, t('Simulation : la publication n’est possible que pour un vrai lancement.'));
  }
  const publish = integ.publish ?? { status: null, stepList: [] };
  const running = publish.status === 'running';
  const launchOk = ['done', 'warning'].includes(integ.status);
  const failed = publish.status === 'error';
  const button = h(
    'button',
    {
      class: 'button button-primary',
      type: 'button',
      disabled: running || !launchOk,
      title: !launchOk
        ? t('Le lancement doit être terminé')
        : failed
          ? t('Refait toute la publication depuis le début, sur le code actuel de la branche principale')
          : null,
      onclick: async () => {
        const nav = navId();
        const what = integ.release
          ? t('Publier « {name} » dans le store Gladys (nouvelle version après la v{version}) ?', { name: integ.displayName, version: integ.release.version })
          : t('Publier « {name} » dans le store Gladys ?', { name: integ.displayName });
        const restart = failed ? `${t('La publication repart du début (étapes déjà faites refaites, sans danger).')}\n\n` : '';
        if (
          !(await ask(
            restart +
              `${what}\n\n` +
              t('L’appli lance le contrôle du store, la release, vérifie l’image, ajoute le topic officiel, puis suit l’indexeur.'),
            { ok: t('Publier') },
          ))
        ) {
          return;
        }
        button.disabled = true;
        try {
          const started = await api(`launches/${integ.id}/publish`, { method: 'POST' });
          if (nav !== navId()) return; // another page opened meanwhile (maybe another integration)
          follow.integ = started;
          renderFollow();
        } catch (err) {
          notifyError(err.message);
          button.disabled = false;
        }
      },
    },
    failed ? t('Recommencer la publication') : integ.release ? t('Publier une nouvelle version') : t('Publier'),
  );
  return h(
    'section',
    { class: 'publish' },
    h(
      'div',
      { class: 'follow-head' },
      h('h2', {}, t('Publication')),
      publish.status ? statusBadge(publish.status, OVERALL_LABELS) : null,
      h('span', { class: 'spacer' }),
      button,
    ),
    publish.status === 'error'
      ? h('p', { class: 'muted small' }, t('Corrigez le problème indiqué (sur la branche principale si c’est un fichier du dépôt), puis cliquez sur « Relancer » sur l’étape en erreur : la publication reprend là où elle s’est arrêtée, sans refaire de version. Ou « Recommencer la publication » pour tout refaire.'))
      : null,
    publish.stepList.length
      ? stepList(publish.stepList, integ, { busy: running, publish: true }, 'publish')
      : h(
          'p',
          { class: 'muted small' },
          t('Quand le développement est fusionné sur la branche principale : un clic lance le contrôle du store, la release, la vérification de l’image, le topic officiel et le suivi de l’indexeur.'),
        ),
  );
}

/** « Lancement » tab: once the launch is over, the publication comes first (that is what is left to do). */
function launchTab(integ) {
  const launch = [stepProgress(integ.stepList), stepList(integ.stepList, integ)];
  const over = ['done', 'warning'].includes(integ.status) && !integ.simulate;
  if (!over) return [...launch, renderPublish(integ)];
  return [
    renderPublish(integ),
    h('section', { class: 'launch-section' }, h('div', { class: 'follow-head' }, h('h2', {}, t('Lancement')), statusBadge(integ.status, OVERALL_LABELS)), launch),
  ];
}

export function renderFollow() {
  const integ = follow.integ;
  if (!integ) return;
  const sim = Boolean(integ.simulate);
  const links = integ.links ?? {};
  const linkItems = [
    links.repo && linkOrText(links.repo, t('Dépôt'), sim),
    links.issue && linkOrText(links.issue, t('Issue de suivi'), sim),
    links.actions && linkOrText(links.actions, t('Actions'), sim),
    // github.dev: GitHub's editor in the browser, always available (Codespaces needs a quota).
    links.repo && linkOrText(links.repo.replace(/^https:\/\/github\.com\//, 'https://github.dev/'), t('Ouvrir dans github.dev'), sim),
    links.codespaces && linkOrText(links.codespaces, t('Ouvrir dans Codespaces'), sim),
    links.forum && linkOrText(links.forum, t('Annonce sur le forum'), sim),
    links.release && extLink(links.release, `Release v${integ.release?.version ?? ''}`),
  ].filter(Boolean);

  const tabs = h(
    'nav',
    { class: 'tabs', 'aria-label': t('Onglets') },
    h('a', { href: `#/suivi/${integ.id}`, 'aria-current': follow.tab === 'lancement' ? 'page' : null }, t('Lancement')),
    h('a', { href: `#/suivi/${integ.id}/dev`, 'aria-current': follow.tab === 'dev' ? 'page' : null }, t('Développement')),
  );

  if (follow.tab === 'dev') openDevStream(integ.id);
  else closeDevStream();

  const body =
    follow.tab === 'dev'
      ? renderDev()
      : launchTab(integ);

  setView(
    pageHead({
      back: { href: '#/mes-integrations', label: t('Mes intégrations') },
      title: integ.displayName,
      badges: [
        phaseBadge(integ),
        sim ? h('span', { class: 'badge badge-warn' }, t('Simulation')) : null,
      ],
      meta: [h('code', {}, `${integ.owner}/${integ.repoName}`), ` · ${t('lancé le {date}', { date: formatDate(integ.createdAt) })}`],
      // The page follows by itself (live streams); this reads everything again and reconnects.
      actions: [h('button', {
        class: 'button',
        type: 'button',
        title: t('Relit l’intégration et rouvre le suivi en direct'),
        onclick: (e) => { e.currentTarget.disabled = true; refreshFollow(); },
      }, icon('refresh'), t('Actualiser'))],
    }),
    linkItems.length ? h('p', { class: 'links' }, linkItems) : null,
    sim && linkItems.length ? h('p', { class: 'muted small' }, t('Simulation : ces liens ne mènent nulle part.')) : null,
    tabs,
    body,
  );
}
