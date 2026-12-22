// -----------------------------------------------------------------------------
// « Mes intégrations »: branches left open on the repositories (a line of
// « À faire » and its detail), with « Ouvrir la PR » and « Supprimer ».
// -----------------------------------------------------------------------------

import { api, ask, extLink, formatDate, h, hold, isLoggedOut, keyed, notify, notifyError, release } from '../ui.js';
import { firstDevelopment, mine } from './mine-list.js';
import { updateTodo } from './mine.js';
import { locale, t, tn, tParts, ts } from '../i18n.js';

const commitCount = (n) => tn(n, '{n} commit', '{n} commits');
const branchCount = (n) => tn(n, '{n} branche', '{n} branches');

/** Branches of the repositories (read with GraphQL by the server, kept 30 minutes). */
let branchesTimer = null;

/**
 * Branches of the repositories. The server answers within a few seconds with what it knows
 * (kept on disk across restarts) and reads the rest in the background: asked again every
 * 5 seconds while it reads. On an error, the branches known so far stay shown.
 */
export async function loadBranches({ force = false } = {}) {
  if (!mine.list.some((i) => !i.simulate && i.repoCreated)) return;
  clearTimeout(branchesTimer);
  try {
    const { branches, progress } = await api(`branches?progress=1${force ? '&force=1' : ''}`);
    mine.branches = branches;
    mine.branchesProgress = progress;
  } catch {
    mine.branchesProgress = null; // out of reach: what was known stays, the next visit asks again
  }
  if (mine.branchesProgress && location.hash.startsWith('#/mes-integrations') && !isLoggedOut()) branchesTimer = setTimeout(() => loadBranches(), 5000);
  updateTodo();
}

/** « lecture des dépôts 340 / 1131 » while the branches are read, else null. */
export function branchesReading() {
  const p = mine.branchesProgress;
  return p ? t('lecture des branches sur GitHub : {done} / {total}', { done: p.done.toLocaleString(locale), total: p.total.toLocaleString(locale) }) : null;
}

/**
 * Branches to sort out among `list` (the integrations shown): all but those with an open
 * pull request. Never those of an integration in first development (not published yet):
 * its branches are the work in progress, sorted out once it is published.
 */
export function branchesToSort(list) {
  return list.filter((integ) => !firstDevelopment(integ))
    .flatMap((integ) => (mine.branches?.[integ.id]?.branches ?? []).filter((b) => b.state !== 'open').map((b) => ({ integ, b })));
}

/** « 3 sans pull request · 5 déjà fusionnées · 2 vides » */
export function branchesSummary(items) {
  const n = (states) => items.filter(({ b }) => states.includes(b.state)).length;
  const alone = n(['alone', 'closed']);
  const merged = n(['merged']);
  const empty = n(['empty']);
  return [
    alone ? t('{n} avec du travail sans pull request', { n: alone }) : null,
    merged ? tn(merged, '{n} déjà fusionnée', '{n} déjà fusionnées') : null,
    empty ? t('{n} sans rien de plus que la branche principale', { n: empty }) : null,
  ].filter(Boolean).join(' · ');
}

function stateText(b, base) {
  const commits = b.ahead == null ? '' : commitCount(b.ahead);
  const pr = () => extLink(b.pr.url, `PR #${b.pr.number}`);
  switch (b.state) {
    case 'open':
      return h('span', {}, tParts('{pr} ouverte', { pr: pr() }));
    case 'merged':
      return h('span', {}, tParts('Déjà fusionnée ({pr})', { pr: pr() }));
    case 'empty':
      return t('Rien de plus que {base}', { base });
    case 'closed':
      return h('span', {}, tParts('{pr} fermée sans fusion', { pr: pr() }), commits ? ` · ${commits}` : '');
    default:
      return commits ? t('{commits} sans pull request', { commits }) : t('Sans pull request');
  }
}

async function act(integ, b, kind, button) {
  const base = mine.branches[integ.id]?.base ?? 'main';
  const full = `${integ.owner}/${integ.repoName}`;
  let question;
  if (kind === 'pr') {
    question = t('Ouvrir une pull request de « {branch} » vers {base} sur {repo} ?', { branch: b.name, base, repo: full });
  } else {
    const lost = ['alone', 'closed'].includes(b.state)
      ? `\n\n${t('Son travail ({commits}) n’est sur aucune autre branche : plus aucune branche ne le montrera.', { commits: b.ahead == null ? t('des commits') : commitCount(b.ahead) })}`
      : '';
    question = `${t('Supprimer la branche « {branch} » de {repo} ?', { branch: b.name, repo: full })}${lost}`;
  }
  if (!(await ask(question, kind === 'pr' ? { ok: t('Ouvrir la PR') } : { ok: t('Supprimer'), danger: true }))) return;
  hold(button);
  try {
    const done = await api(`launches/${integ.id}/branches/${kind === 'pr' ? 'pr' : 'delete'}`, { method: 'POST', body: { branch: b.name } });
    if (done.simulated) notify(t('Mode simulation : rien n’a été changé sur GitHub.'), { tone: 'warn' });
    else if (kind === 'pr') notify(t('Pull request #{number} ouverte.', { number: done.number }), { title: integ.displayName, tone: 'ok' });
    else notify(done.alreadyGone ? t('{branch} était déjà supprimée.', { branch: b.name }) : t('Branche {branch} supprimée.', { branch: b.name }), { title: integ.displayName, tone: 'ok' });
  } catch (err) {
    notifyError(err.message);
    release(button);
    return;
  }
  await loadBranches();
  release(button);
}

// --- several at once ---------------------------------------------------------------------

const SAFE = ['merged', 'empty'];
const CHUNK = 25; // branches per call (the server takes 25 at most)
const keyOf = (integ, b) => `${integ.id}|${b.name}`;

/** Branches that can go without losing anything (already merged, or nothing more than the main branch). */
export function safeBranches(items) {
  return items.filter(({ b }) => SAFE.includes(b.state));
}

/**
 * Deletes `items` ([{ integ, b }]) in the background on the server, one after the other:
 * the page follows it (« À faire » shows the progress) and can be left meanwhile. With
 * `safeOnly`, the server keeps a branch that got work since it was read.
 */
export async function deleteBranches(items, { safeOnly = false } = {}) {
  if (!items.length) return;
  const work = items.filter(({ b }) => !SAFE.includes(b.state));
  const repos = new Set(items.map(({ integ }) => integ.id)).size;
  const question = [
    t('Supprimer {branches} sur {repos} ?', { branches: branchCount(items.length), repos: tn(repos, '{n} dépôt', '{n} dépôts') }),
    work.length
      ? t('Dont {branches} avec du travail sans pull request : ce travail ne sera plus sur aucune branche.', { branches: branchCount(work.length) })
      : t('Toutes déjà fusionnées ou sans rien de plus que la branche principale : rien n’est perdu.'),
    t('Chaque branche est relue juste avant : une branche dont la pull request est ouverte n’est jamais supprimée. La suppression continue même si vous quittez la page.'),
  ].join('\n');
  if (!(await ask(question, { ok: t('Supprimer ({n})', { n: items.length }), danger: true }))) return;
  try {
    const done = await api('branches/delete-job', { method: 'POST', body: { safeOnly, items: items.map(({ integ, b }) => ({ id: integ.id, branch: b.name })) } });
    if (done.simulated) {
      notify(t('Mode simulation : rien n’a été supprimé.'), { tone: 'warn' });
      return;
    }
    mine.deleteJob = done.job;
    for (const { integ, b } of items) mine.branchSel.delete(keyOf(integ, b));
    updateTodo();
    followDeletion();
  } catch (err) {
    notifyError(err.message);
  }
}

let deletionTimer = null;

/** Follows the deletion running on the server (also after coming back to the page). */
export async function followDeletion() {
  clearTimeout(deletionTimer);
  try {
    const { job } = await api('branches/delete-job');
    const wasRunning = mine.deleteJob && !mine.deleteJob.finishedAt;
    mine.deleteJob = job;
    if (job && !job.finishedAt) {
      if (location.hash.startsWith('#/mes-integrations') && !isLoggedOut()) deletionTimer = setTimeout(followDeletion, 1500);
    } else if (job && wasRunning) {
      // Just over: the result, then the branches read again.
      const lines = job.kept.slice(0, 8).map((r) => `✗ ${t('{repo} · {branch} : {message}', { repo: r.repo, branch: r.branch, message: ts(r.message) ?? r.outcome })}`);
      if (job.keptCount > 8) lines.push(`✗ … ${t('et {n} autres', { n: job.keptCount - 8 })}`);
      const summary = [
        tn(job.deleted, '{n} branche supprimée', '{n} branches supprimées'),
        job.keptCount ? `, ${tn(job.keptCount, '{n} gardée', '{n} gardées')}` : '',
        job.stopped ? ` ${t('(arrêt : {reason})', { reason: ts(job.stopped) })}` : '',
        '.',
      ].join('');
      notify([summary, ...lines].join('\n'),
        { tone: job.keptCount ? 'warn' : 'ok', title: t('Branches') });
      await loadBranches();
    }
  } catch {
    // the server out of reach: tried again at the next visit
  }
  updateTodo();
}

/** « Suppression des branches : 12 / 45 », with a bar (null when none runs). */
export function deletionProgress() {
  const job = mine.deleteJob;
  if (!job || job.finishedAt) return null;
  const fill = h('span');
  const percent = job.total ? ((job.done / job.total) * 100).toFixed(1) : 0;
  fill.style.width = `${percent}%`;
  const wait = job.waitingUntil ? Math.max(0, Math.ceil((new Date(job.waitingUntil).getTime() - Date.now()) / 1000)) : 0;
  return {
    title: t('Suppression des branches : {done} / {total}', { done: job.done, total: job.total }),
    text: [
      tn(job.deleted, '{n} supprimée', '{n} supprimées'),
      job.keptCount ? tn(job.keptCount, '{n} gardée', '{n} gardées') : null,
      wait ? t('GitHub demande une pause : reprise dans {n} s', { n: wait }) : t('une à la fois, comme GitHub le demande ; vous pouvez quitter la page'),
    ].filter(Boolean).join(' · '),
    bar: h('span', { class: 'quota-bar deletion-bar' }, fill),
  };
}

/** The bar above the list: select the safe ones, delete the selection. */
function selectionBar(rows) {
  const selectable = rows.filter(({ b }) => b.state !== 'open');
  const chosen = selectable.filter(({ integ, b }) => mine.branchSel.has(keyOf(integ, b)));
  const safe = safeBranches(selectable);
  const redraw = () => updateTodo();
  const del = keyed('branches:delete', h('button', { class: 'button small button-danger', type: 'button', disabled: !chosen.length }, t('Supprimer la sélection ({n})', { n: chosen.length })));
  del.onclick = () => deleteBranches(chosen, { safeOnly: chosen.every(({ b }) => SAFE.includes(b.state)) });
  return h('div', { class: 'branches-bar' },
    keyed('branches:safe', h('button', { class: 'button small', type: 'button', disabled: !safe.length, onclick: () => { for (const r of safe) mine.branchSel.add(keyOf(r.integ, r.b)); redraw(); } },
      safe.length > 1 ? t('Cocher les {n} sans risque', { n: safe.length }) : t('Cocher celle sans risque'))),
    h('button', { class: 'button small button-ghost', type: 'button', disabled: !chosen.length, onclick: () => { mine.branchSel.clear(); redraw(); } }, t('Tout décocher')),
    del);
}

/** Detail of the « À faire » line: the branches of each repository shown, those to sort out first. */
export function renderBranches(list) {
  const host = document.getElementById('branches-detail');
  if (!host || host.hidden) return; // closed: drawn when it is opened (hundreds of repositories: half a second)
  const repos = list
    .filter((integ) => !firstDevelopment(integ))
    .map((integ) => ({ integ, data: mine.branches?.[integ.id] }))
    .filter(({ data }) => data?.branches?.length)
    .map(({ integ, data }) => ({ integ, data, toSort: data.branches.filter((b) => b.state !== 'open').length }))
    .filter(({ toSort }) => toSort)
    .sort((a, b) => b.toSort - a.toSort || a.integ.displayName.localeCompare(b.integ.displayName));
  if (!repos.length) {
    host.replaceChildren();
    return;
  }
  const order = { alone: 0, closed: 1, merged: 2, empty: 3, open: 4 };
  const rows = repos.flatMap(({ integ, data }) => data.branches.map((b) => ({ integ, b })));
  host.replaceChildren(
    h('section', { class: 'batch branches' },
      h('h2', {}, t('Branches ouvertes sur les dépôts')),
      h('p', { class: 'muted small' },
        t('Toutes les branches autres que la branche principale. « Sans pull request » : du travail jamais proposé, à ouvrir en pull request ou à supprimer.'),
        ' ',
        t('« Déjà fusionnée » ou « rien de plus » : la branche peut partir sans rien perdre. Une branche dont la pull request est ouverte ne se supprime pas d’ici.'),
        ' ',
        t('Les intégrations en premier développement (pas encore publiées) ne sont pas listées : leurs branches sont le travail en cours.')),
      selectionBar(rows),
      repos.map(({ integ, data }) =>
        h('div', { class: 'branches-repo' },
          h('h3', {}, extLink(`https://github.com/${integ.owner}/${integ.repoName}/branches`, `${integ.owner}/${integ.repoName}`),
            data.total > data.branches.length ? h('span', { class: 'muted small' }, ` · ${t('{n} premières sur {total}', { n: data.branches.length, total: data.total })}`) : null),
          h('div', { class: 'table-wrap' },
            h('table', { class: 'table table-compact' },
              h('tbody', {},
                [...data.branches].sort((x, y) => order[x.state] - order[y.state] || x.name.localeCompare(y.name)).map((b) => {
                  const buttons = [];
                  if (['alone', 'closed'].includes(b.state) && b.ahead !== 0) {
                    const pr = keyed(`branch-pr:${keyOf(integ, b)}`, h('button', { class: `button small${b.state === 'alone' ? ' button-primary' : ''}`, type: 'button' }, t('Ouvrir la PR')));
                    pr.onclick = () => act(integ, b, 'pr', pr);
                    buttons.push(pr);
                  }
                  if (b.state !== 'open') {
                    const del = keyed(`branch-delete:${keyOf(integ, b)}`, h('button', { class: 'button small button-ghost', type: 'button' }, t('Supprimer')));
                    del.onclick = () => act(integ, b, 'delete', del);
                    buttons.push(del);
                  }
                  const check = b.state === 'open'
                    ? null
                    : keyed(`branch-pick:${keyOf(integ, b)}`, h('input', {
                        type: 'checkbox',
                        'aria-label': t('Choisir {branch}', { branch: b.name }),
                        checked: mine.branchSel.has(keyOf(integ, b)),
                        onchange: (e) => {
                          if (e.target.checked) mine.branchSel.add(keyOf(integ, b));
                          else mine.branchSel.delete(keyOf(integ, b));
                          updateTodo();
                        },
                      }));
                  return h('tr', { class: b.state === 'open' ? 'row-disabled' : null },
                    h('td', { class: 'branch-check' }, check),
                    h('td', { class: 'branch-name' }, extLink(`https://github.com/${integ.owner}/${integ.repoName}/tree/${b.name.split('/').map(encodeURIComponent).join('/')}`, b.name)),
                    h('td', {}, stateText(b, data.base)),
                    h('td', { class: 'muted' }, b.date ? formatDate(b.date) : ''),
                    h('td', { class: 'branch-actions' }, h('div', { class: 'row' }, buttons)));
                }))))))),
  );
}
