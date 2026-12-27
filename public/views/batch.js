// -----------------------------------------------------------------------------
// Page of a batch (#/lot/…).
// -----------------------------------------------------------------------------

import { api, ask, errorBox, extLink, formatDate, h, icon, keepFocus, navId, notifyError, pageHead, setView, skeleton } from '../ui.js';
import { t, tn, tParts, ts } from '../i18n.js';
import { OVERALL_LABELS, phaseBadge, statusBadge } from './shared.js';
import { claudeStopped } from './mine-list.js';
import { closeStream } from './dev.js';

// --- my integrations ---------------------------------------------------------------------

/** Where the batch stands after its launches: development, publications, release message. */
function stageAlert(batch, progress) {
  if (batch.status === 'cancelled') return h('div', { class: 'alert alert-warn' }, t('Lot annulé avant son démarrage : rien n’a été créé sur GitHub.'));
  if (batch.status === 'scheduled') return null; // said above the list, with its buttons
  if (batch.status !== 'done') return h('div', { class: 'alert alert-info' }, t('Lancements en cours…'));
  if (batch.simulate) return h('div', { class: 'alert alert-ok' }, t('Simulation terminée : rien n’a été créé ni posté.'));
  if (!progress?.total) return h('div', { class: 'alert alert-warn' }, t('Aucun lancement réussi dans ce lot.'));
  const mine = h('a', { href: '#/mes-integrations' }, t('Mes intégrations'));
  if (progress.releaseMessage === 'waiting') {
    return h('div', { class: 'alert alert-info' },
      h('strong', {}, tn(progress.published, '{n} sur {total} publiée.', '{n} sur {total} publiées.', { total: progress.total })), ' ',
      t('Reste : {names}.', { names: progress.left.join(', ') }), ' ',
      progress.stopped?.length
        ? tParts('{stopped} : à relancer depuis {link}.', { stopped: h('strong', {}, t('Claude s’est arrêté sur {names}', { names: progress.stopped.join(', ') })), link: mine })
        : t('Claude y travaille.'),
      ' ',
      t('Le message de sortie sur le forum attend tout le lot : un seul message quand la dernière sera publiée.'));
  }
  if (progress.releaseMessage === 'posted') {
    return h('div', { class: 'alert alert-ok' },
      h('strong', {}, t('Tout le lot est publié.')), ' ',
      progress.releaseUrl
        ? tParts('Sorties annoncées sur le forum : {link}.', { link: extLink(progress.releaseUrl, t('voir le message')) })
        : t('Sorties annoncées sur le forum.'));
  }
  return h('div', { class: 'alert alert-ok' },
    h('strong', {}, t('Tout le lot est publié.')), ' ',
    tParts('Le message de sortie sur le forum est prêt : il part tout seul en mode automatique, sinon depuis {link}.', { link: mine }));
}

let batchTimer = null; // the one reading planned of the batch page

/** A batch: its launches one after the other, then the forum message. */
export async function showBatch(id) {
  closeStream();
  clearTimeout(batchTimer); // left and opened again: one reading loop, not two
  const nav = navId();
  // Launches over: the page is no longer read by itself (publications go on) — « Actualiser ».
  let tick;
  let reading = false; // the button is not disabled for it: it would lose the focus every 2 seconds
  const refresh = h('button', {
    class: 'button',
    type: 'button',
    title: t('Relit le lot (lancements, publications, message du forum)'),
    onclick: () => { if (reading) return; clearTimeout(batchTimer); tick(); },
  }, icon('refresh'), t('Actualiser'));
  const head = () => pageHead({ back: { href: '#/mes-integrations', label: t('Mes intégrations') }, title: t('Lot de lancements'), actions: [refresh] });
  // A reading failed (server restarting, network): the page stays, read again a bit later.
  const notice = h('p', { class: 'alert alert-warn small', role: 'status', hidden: true });
  setView(head(), notice, skeleton('rows'));
  const labels = { waiting: t('En attente'), gone: t('Oubliée'), ...OVERALL_LABELS };
  const settled = (batch) => ['done', 'cancelled'].includes(batch.status);
  // A planned batch: « Lancer maintenant » or « Annuler » while it waits for its time.
  const act = (path, question, options) => async (e) => {
    const button = e.currentTarget;
    if (!(await ask(question, options))) return;
    button.disabled = true;
    try {
      await api(`batches/${encodeURIComponent(id)}/${path}`, { method: 'POST' });
    } catch (err) {
      notifyError(err.message);
    }
    drawn = ''; // drawn again whatever the answer: the button comes back when nothing changed
    clearTimeout(batchTimer);
    tick();
  };
  const plannedBox = (batch) =>
    h('div', { class: 'alert alert-info batch-planned' },
      h('p', {}, h('strong', {}, t('Programmé pour le {date}.', { date: formatDate(batch.startAt) })), ' ',
        t('Tout est vérifié, rien n’est encore créé sur GitHub. Les lancements démarreront tout seuls à cette heure, même si cette page est fermée.'),
        batch.forum?.status === 'posted' ? ` ${t('Le message « Je prends : » est déjà sur le forum : en cas d’annulation, modifiez-le à la main.')}` : ''),
      h('div', { class: 'row' },
        h('button', { class: 'button button-primary small', type: 'button', onclick: act('start', t('Lancer ce lot tout de suite, sans attendre son heure ?'), { ok: t('Lancer maintenant') }) }, t('Lancer maintenant')),
        h('button', { class: 'button small', type: 'button', onclick: act('cancel', t('Annuler ce lot ? Ses lancements sont oubliés : rien n’a été créé sur GitHub.'), { ok: t('Annuler le lot'), cancel: t('Garder'), danger: true }) }, t('Annuler le lot'))));
  const stateOf = (batch) => (settled(batch) ? true : batch.status === 'scheduled' ? 'scheduled' : false);
  let drawn = ''; // the answer on the page
  const render = (batch) => {
    const finished = batch.launches.filter((l) => !['waiting', 'running'].includes(l.status)).length;
    const forum = batch.forum;
    const progress = batch.progress;
    const watchLeft = batch.status === 'done' && !batch.simulate ? batch.launches.filter((l) => l.watchPending).length : 0;
    setView(
      pageHead({
        back: { href: '#/mes-integrations', label: t('Mes intégrations') },
        title: batch.simulate ? t('Lot de {n} lancements (simulation)', { n: batch.launches.length }) : t('Lot de {n} lancements', { n: batch.launches.length }),
        intro: `${batch.launchedBy && !batch.launchedBy.virtual
          ? t('Créé le {date} par {user}.', { date: formatDate(batch.createdAt), user: batch.launchedBy.username })
          : t('Créé le {date}.', { date: formatDate(batch.createdAt) })} ${t('Les lancements se font l’un après l’autre.')}`,
        actions: [refresh],
      }),
      batch.status === 'scheduled' ? plannedBox(batch) : null,
      h('div', { class: 'step-progress' },
        h('progress', { max: batch.launches.length, value: finished, 'aria-label': t('Lancements du lot') }),
        h('span', { class: 'muted small' }, t('{done} / {total} lancements terminés', { done: finished, total: batch.launches.length }))),
      batch.status === 'done' && progress?.total
        ? h('div', { class: 'step-progress' },
            h('progress', { max: progress.total, value: progress.published, 'aria-label': t('Publications du lot') }),
            h('span', { class: 'muted small' }, tn(progress.published, '{n} / {total} publiée', '{n} / {total} publiées', { total: progress.total })))
        : null,
      h('ul', { class: 'mine' }, batch.launches.map((l) =>
        h('li', { class: 'mine-item' },
          h('span', { class: 'mine-avatar', 'aria-hidden': 'true' }, (l.displayName || '?').trim().charAt(0).toUpperCase()),
          h('div', { class: 'mine-main' },
            l.status === 'gone' ? h('span', { class: 'mine-name' }, l.displayName) : h('a', { href: `#/suivi/${l.id}`, class: 'mine-name' }, l.displayName),
            h('span', { class: 'muted small' }, ts(l.message) ?? l.repo ?? '')),
          h('div', { class: 'mine-state' },
            ['waiting', 'gone'].includes(l.status) ? statusBadge(l.status, labels) : phaseBadge(l),
            claudeStopped(l) ? h('span', { class: 'badge st st-error', title: t('Claude s’est arrêté : « Relancer Claude » sur sa page de suivi ou dans Mes intégrations.') }, t('Claude arrêté')) : null)))),
      forum?.status === 'posted'
        ? h('div', { class: 'alert alert-ok' },
            tParts('Message « Je prends : » posté sur le forum avant les lancements, pour {integrations} : {link}', {
              integrations: tn(forum.count, '{n} intégration', '{n} intégrations'),
              link: extLink(forum.url, forum.postNumber ? t('message n° {number}', { number: forum.postNumber }) : t('en attente de validation par un modérateur')),
            }))
        : forum
          ? h('div', { class: `alert ${forum.status === 'error' ? 'alert-error' : 'alert-warn'}` }, ts(forum.message), ' ', h('a', { href: '#/mes-integrations' }, t('Mes intégrations')))
          : null,
      stageAlert(batch, progress),
      watchLeft
        ? h('div', { class: 'alert alert-info' },
            tParts('Alertes de sécurité à activer à la main (Watch → Custom → Security alerts) sur {repos} du lot : la liste est dans {link}.', {
              repos: tn(watchLeft, '{n} dépôt', '{n} dépôts'),
              link: h('a', { href: '#/mes-integrations' }, t('Mes intégrations')),
            }))
        : null,
      notice,
    );
  };
  let turn = 0; // the last reading started: an older one plans nothing (one reading loop, not two)
  tick = async () => {
    clearTimeout(batchTimer);
    batchTimer = null;
    if (nav !== navId()) return; // another page opened
    turn += 1;
    const mine = turn;
    let batch;
    reading = true;
    try {
      batch = await api(`batches/${encodeURIComponent(id)}`);
    } catch (err) {
      if (mine !== turn) return;
      reading = false;
      if (nav !== navId()) return;
      // Server or network out of reach: tried again. A refusal (lot not found…): said, no more reading.
      if (err.status && err.status < 500 && err.status !== 429) {
        drawn = '';
        setView(head(), errorBox(err.message)); // built again: « Actualiser » stays in it
        return;
      }
      notice.textContent = t('Lecture du lot impossible ({reason}) : nouvel essai dans quelques secondes…', { reason: err.status ? err.message : t('serveur injoignable') });
      notice.hidden = false;
      batchTimer = setTimeout(tick, 5000);
      return;
    }
    if (mine !== turn) return;
    reading = false;
    if (nav !== navId()) return;
    notice.hidden = true;
    // Planned: read again every 30 seconds (it starts by itself); running: every 2 seconds.
    // Same answer as last time: nothing drawn again (the focus and the selection stay).
    const answer = JSON.stringify(batch);
    if (answer !== drawn) keepFocus(() => render(batch)); // « Actualiser » is moved while the page is built
    drawn = answer;
    const state = stateOf(batch);
    if (state !== true) batchTimer = setTimeout(tick, state === 'scheduled' ? 30_000 : 2000);
  };
  tick();
}
