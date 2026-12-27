// -----------------------------------------------------------------------------
// « Mes intégrations »: branches left open on the repositories (work never merged,
// branches already merged and not deleted), with « Ouvrir la PR » and « Supprimer ».
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withSource } from '../github.js';
import { log } from '../log.js';
import { ApiError } from '../web.js';
import { inLang, msg, msgn } from '../i18n.js';

// Read with GraphQL (own quota), 20 repositories a call: kept 30 minutes, « Actualiser » forces.
const BRANCHES_TTL_MS = 30 * 60_000;
const READ_BRANCHES_PACK = 20; // repositories per GraphQL call
// Past BRANCHES_TTL_MS, a repository is read again only if it got a push since (its date
// asked to GitHub, 50 repositories a call); read again anyway once a day.
const FULL_READ_MS = 24 * 3600_000;
// Clocks of GitHub and of the server: a push this close to the read counts as « since ».
const CLOCK_SLACK_MS = 5 * 60_000;
// Branches deleted per call of « Supprimer la sélection » (the page sends the rest after: no long request).
export const DELETE_BATCH_MAX = 25;
// Branches of one deletion in the background (the page follows it).
export const DELETE_JOB_MAX = 1000;
const SAFE = ['merged', 'empty'];

/**
 * Where a branch stands:
 * - open: its pull request is open (nothing to do here);
 * - merged: its pull request was merged, nothing pushed since (the branch can go);
 * - empty: nothing more than the default branch (the branch can go);
 * - closed: its pull request was closed without merging;
 * - alone: commits without any pull request, or pushed after it was merged (work never proposed).
 */
export function branchState(branch) {
  if (branch.pr?.state === 'OPEN') return 'open';
  if (branch.pr?.state === 'MERGED' && !branch.newer) return 'merged';
  if (branch.ahead === 0) return 'empty';
  if (branch.pr?.state === 'CLOSED') return 'closed';
  return 'alone';
}

/** Can `name` be a branch (git check-ref-format)? « .. » in it would reach another address of GitHub. */
export function isBranchName(name) {
  if (/[\u0000-\u0020\u007f~^:?*[\\]|\.\.|@\{/.test(name)) return false;
  return name.split('/').every((part) => part && !part.startsWith('.') && !part.endsWith('.') && !part.endsWith('.lock'));
}

/** @param {object} app - what the parts share (see ../app.js) */
export function installBranches(app) {
  const { auth, config, db, ghFor, router, runner } = app;
  const known = new Map(); // integration id -> { at (ms), value }

  const repoPath = (integ) => `/repos/${integ.owner}/${integ.repoName}`;
  const base = (integ) => integ.defaultBranch || 'main';

  /** Branches of `list` not read for 30 minutes, read together (one GraphQL call per 20). */
  // Kept on disk: after a restart (update), the branches are shown at once, read again behind.
  const branchesFile = join(config.dataDir, 'branches-cache.json');
  try {
    const saved = JSON.parse(readFileSync(branchesFile, 'utf8'));
    for (const [id, at, value, readAt] of Array.isArray(saved?.entries) ? saved.entries : []) {
      if (typeof id === 'string' && typeof at === 'number' && value?.branches) known.set(id, { at, readAt: typeof readAt === 'number' ? readAt : at, value });
    }
  } catch {
    // first start, or an unreadable file: read from GitHub
  }
  async function saveBranches() {
    const tmp = `${branchesFile}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify({ version: 1, entries: [...known].map(([id, { at, value, readAt }]) => [id, at, value, readAt ?? at]) }), { mode: 0o600 });
      await rename(tmp, branchesFile);
    } catch (err) {
      log.warn(msg('Cache des branches non enregistré : {error}', { error: err.message }));
    }
  }

  const isStale = (integ) => !(Date.now() - (known.get(integ.id)?.at ?? 0) < BRANCHES_TTL_MS);

  /**
   * Branches of `list` not checked for 30 minutes (all with `force`). A repository read less
   * than a day ago is read again only if it got a push since (its date: one cheap GraphQL
   * call per 50); the others by packs of 20 (one GraphQL call each).
   */
  async function readMissing(list, force, onPack = () => {}) {
    const stale = list.filter((i) => force || isStale(i));
    const byClient = new Map();
    for (const integ of stale) {
      const gh = ghFor(integ.launchedBy?.id);
      if (!byClient.has(gh)) byClient.set(gh, []);
      byClient.get(gh).push(integ);
    }
    for (const [gh, group] of byClient) {
      if (!gh.token) continue;
      // Read less than a day ago: is there a push since?
      const recent = force ? [] : group.filter((i) => Date.now() - (known.get(i.id)?.readAt ?? 0) < FULL_READ_MS);
      const toRead = group.filter((i) => !recent.includes(i));
      if (recent.length) {
        const pushed = await gh.reposPushedAt(recent.map((i) => ({ owner: i.owner, repo: i.repoName }))).catch(() => []);
        let unchanged = 0;
        recent.forEach((integ, n) => {
          const kept = known.get(integ.id);
          if (pushed[n] !== undefined && kept && pushed[n] < kept.readAt - CLOCK_SLACK_MS) {
            known.set(integ.id, { ...kept, at: Date.now() }); // nothing pushed: still right
            unchanged += 1;
          } else {
            toRead.push(integ);
          }
        });
        if (unchanged) onPack(unchanged);
      }
      for (let at = 0; at < toRead.length; at += READ_BRANCHES_PACK) {
        const pack = toRead.slice(at, at + READ_BRANCHES_PACK);
        const read = await gh.readBranches(pack.map((i) => ({ owner: i.owner, repo: i.repoName, base: base(i) }))).catch(() => []);
        const now = Date.now();
        pack.forEach((integ, n) => {
          if (read[n]) known.set(integ.id, { at: now, readAt: now, value: read[n] });
        });
        onPack(pack.length);
      }
    }
  }

  // Reading every repository (hundreds take minutes): in the background, one at a time.
  let branchRead = null; // { promise, done, total }
  function startBranchRead(list, force) {
    if (branchRead) return branchRead;
    const total = list.filter((i) => force || isStale(i)).length;
    if (!total) return null;
    const job = { done: 0, total };
    let saved = Date.now();
    job.promise = withSource(msg('branches'), () =>
      readMissing(list, force, async (n) => {
        job.done += n;
        if (Date.now() - saved > 30_000) {
          saved = Date.now();
          await saveBranches();
        }
      }),
    )
      .then(() => saveBranches())
      .catch((err) => log.warn(msg('Lecture des branches interrompue : {error}', { error: err.message })))
      .finally(() => {
        if (branchRead === job) branchRead = null;
      });
    branchRead = job;
    return job;
  }

  // ?progress=1 (the page): answers within a few seconds with { branches, progress }, the rest
  // read in the background. Without it: waits for the whole read (scripts, tests).
  router.get('/api/branches', async ({ query }) => {
    const force = query.get('force') === '1';
    const progress = query.get('progress') === '1';
    const list = db.read().integrations.filter((i) => !i.simulate && i.repoCreated);
    const job = startBranchRead(list, force);
    if (job && !progress) await job.promise;
    else if (job) {
      let timer;
      await Promise.race([job.promise, new Promise((r) => { timer = setTimeout(r, 3000); })]);
      clearTimeout(timer);
    }
    const out = {};
    for (const integ of list) {
      const value = known.get(integ.id)?.value;
      if (!value) continue;
      out[integ.id] = {
        base: base(integ),
        total: value.total,
        branches: value.branches.map((b) => ({ ...b, state: branchState(b) })),
      };
    }
    if (!progress) return out;
    return { branches: out, progress: branchRead ? { done: branchRead.done, total: branchRead.total } : null };
  });

  /** The branch of a real integration, never its default branch. */
  function branchOf(params, body) {
    const integ = runner.find(params.id);
    if (integ.simulate || !integ.repoCreated) throw new ApiError(409, msg('Pas de dépôt réel pour cette intégration.'));
    const branch = String(body?.branch ?? '').trim();
    if (!branch || branch.length > 250) throw new ApiError(400, msg('Branche manquante.'));
    if (!isBranchName(branch)) throw new ApiError(400, msg('Nom de branche invalide.'));
    if (branch === base(integ)) throw new ApiError(409, msg('{branch} est la branche principale du dépôt : elle ne se supprime pas.', { branch }));
    return { integ, branch };
  }

  const forget = (integ) => known.delete(integ.id);

  // « Ouvrir la PR »: the work of a branch proposed on the default branch.
  router.post('/api/launches/:id/branches/pr', async ({ params, body }) => {
    const { integ, branch } = branchOf(params, body);
    if (config.dryRun) return { simulated: true };
    const lang = db.state.settings?.githubLang === 'en' ? 'en' : 'fr'; // language of the texts written on GitHub (Réglages)
    const title = branch.startsWith('claude/') ? inLang(lang, '{name} : travail de Claude ({branch})', { name: integ.displayName, branch }) : branch;
    const { data } = await ghFor(integ.launchedBy?.id).post(`${repoPath(integ)}/pulls`, {
      title,
      head: branch,
      base: base(integ),
      body: `${inLang(lang, 'Branche {branch} restée sans pull request.', { branch: `\`${branch}\`` })}\n\n${inLang(lang, 'Pull request ouverte par External Integration Studio.')}`,
    });
    forget(integ);
    return { number: data.number, url: data.html_url };
  });

  /**
   * « Supprimer la sélection »: up to DELETE_BATCH_MAX branches of any repositories. The
   * repositories are read again first (one GraphQL call per 20): a branch whose pull request
   * is open now is never deleted, and with `safeOnly` a branch that got work since (no
   * longer merged or empty) is kept. One call to GitHub per branch deleted.
   */
  /** The integrations of `items` ([{ id, branch }]), real ones only. */
  function integrationsOf(items) {
    const integs = new Map();
    for (const item of items) {
      const integ = runner.find(String(item?.id ?? ''));
      if (integ.simulate || !integ.repoCreated) throw new ApiError(409, msg('{name} : pas de dépôt réel.', { name: integ.displayName }));
      integs.set(integ.id, integ);
    }
    return integs;
  }

  /**
   * Deletes `items` one after the other. The repositories are read again first (one GraphQL
   * call per 20): a branch whose pull request is open now is never deleted, and with
   * `safeOnly` a branch that got work since (no longer merged or empty) is kept.
   * `pause(seconds)`: when given, a « wait » asked by GitHub (secondary limit) is waited for
   * and the branch tried again; else it is an error. GitHub's hourly limit stops the rest.
   */
  async function deleteItems(items, integs, safeOnly, { onResult = () => {}, pause = null } = {}) {
    await withSource(msg('branches'), () => readMissing([...integs.values()], true));
    const results = [];
    let stopped = null;
    const readable = new Set([...integs.keys()].filter((id) => known.has(id)));
    for (const item of items) {
      const integ = integs.get(String(item.id));
      // Forgotten meanwhile (branch deleted or pull request opened by hand): read again, a
      // branch with a new pull request must be kept.
      if (!stopped && readable.has(integ.id) && !known.has(integ.id)) {
        await withSource(msg('branches'), () => readMissing([integ], true));
        if (!known.has(integ.id)) readable.delete(integ.id);
      }
      const branch = String(item?.branch ?? '').trim();
      const result = { id: integ.id, branch, repo: `${integ.owner}/${integ.repoName}` };
      results.push(result);
      const fresh = known.get(integ.id)?.value;
      const now = fresh?.branches.find((b) => b.name === branch);
      const state = now ? branchState(now) : null;
      if (stopped) Object.assign(result, { outcome: 'not-tried', message: stopped });
      else if (!branch || branch === base(integ)) Object.assign(result, { outcome: 'refused', message: msg('branche principale') });
      else if (!fresh) Object.assign(result, { outcome: 'refused', message: msg('branches du dépôt illisibles pour l’instant') });
      else if (!now) Object.assign(result, { outcome: 'gone', message: msg('déjà supprimée') });
      else if (state === 'open') Object.assign(result, { outcome: 'refused', message: msg('pull request #{number} ouverte', { number: now.pr.number }) });
      else if (safeOnly && !SAFE.includes(state)) Object.assign(result, { outcome: 'refused', message: msg('a reçu du travail depuis la lecture : gardée') });
      else {
        for (let tries = 0; ; tries += 1) {
          try {
            const { status } = await withSource(msg('branches'), () =>
              ghFor(integ.launchedBy?.id).request('DELETE', `${repoPath(integ)}/git/refs/heads/${branch.split('/').map(encodeURIComponent).join('/')}`, { allow: [404, 422] }),
            );
            Object.assign(result, status === 204 || status === 200 ? { outcome: 'deleted' } : { outcome: 'gone', message: msg('déjà supprimée') });
            break;
          } catch (err) {
            if (pause && err.retryAfter && !err.rateLimit && tries < 5) {
              await pause(err.retryAfter);
              continue;
            }
            Object.assign(result, { outcome: 'error', message: err.message });
            // GitHub's limit: the rest is not tried (no call wasted).
            if (err.rateLimit || /^Limite/.test(err.message)) stopped = err.message;
            break;
          }
        }
      }
      onResult(result);
    }
    for (const integ of integs.values()) forget(integ);
    return { results, stopped };
  }

  async function auditDeleted(results, who) {
    const deleted = results.filter((r) => r.outcome === 'deleted');
    if (deleted.length && !who.virtual) {
      await auth.audit(msgn(deleted.length, '{n} branche supprimée : {branches}', '{n} branches supprimées : {branches}', { branches: deleted.map((r) => `${r.repo}:${r.branch}`).join(', ') }), { actor: who.user.username });
    }
  }

  // A few branches at once, the answer when done (DELETE_BATCH_MAX at most).
  router.post('/api/branches/delete', async ({ body, auth: who }) => {
    const items = Array.isArray(body?.items) ? body.items : [];
    if (!items.length) throw new ApiError(400, msg('Aucune branche choisie.'));
    if (items.length > DELETE_BATCH_MAX) throw new ApiError(400, msg('{max} branches au plus par envoi.', { max: DELETE_BATCH_MAX }));
    const integs = integrationsOf(items);
    if (config.dryRun) return { simulated: true, results: items.map((i) => ({ id: i.id, branch: i.branch, outcome: 'simulated' })) };
    const { results, stopped } = await deleteItems(items, integs, body?.safeOnly === true);
    await auditDeleted(results, who);
    return { results, stopped };
  });

  // --- many branches: in the background, followed by the page ----------------------------
  // One at a time (GitHub asks for no burst of deletions): the page asks how far it is,
  // even after leaving and coming back. GitHub's « wait » is waited for, and said.
  let deleteJob = null;
  const jobView = (job) => job && {
    id: job.id,
    total: job.total,
    done: job.results.length,
    deleted: job.results.filter((r) => r.outcome === 'deleted' || r.outcome === 'gone').length,
    kept: job.results.filter((r) => !['deleted', 'gone'].includes(r.outcome)).slice(0, 20),
    keptCount: job.results.filter((r) => !['deleted', 'gone'].includes(r.outcome)).length,
    waitingUntil: job.waitingUntil,
    stopped: job.stopped,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
  };

  router.post('/api/branches/delete-job', async ({ body, auth: who }) => {
    if (deleteJob && !deleteJob.finishedAt) throw new ApiError(409, msg('Une suppression de branches est déjà en cours.'));
    const items = Array.isArray(body?.items) ? body.items : [];
    if (!items.length) throw new ApiError(400, msg('Aucune branche choisie.'));
    if (items.length > DELETE_JOB_MAX) throw new ApiError(400, msg('{max} branches au plus à la fois.', { max: DELETE_JOB_MAX }));
    const integs = integrationsOf(items);
    if (config.dryRun) return { simulated: true };
    const job = { id: randomUUID(), total: items.length, results: [], waitingUntil: null, stopped: null, startedAt: new Date().toISOString(), finishedAt: null };
    deleteJob = job;
    const pause = async (seconds) => {
      job.waitingUntil = new Date(Date.now() + seconds * 1000).toISOString();
      await new Promise((r) => setTimeout(r, seconds * 1000 + 250));
      job.waitingUntil = null;
    };
    deleteItems(items, integs, body?.safeOnly === true, { onResult: (r) => job.results.push(r), pause })
      .then(async ({ stopped }) => {
        job.stopped = stopped;
        await auditDeleted(job.results, who);
      })
      .catch((err) => {
        job.stopped = err.message;
        log.warn(msg('Suppression de branches interrompue : {error}', { error: err.message }));
      })
      .finally(() => {
        job.waitingUntil = null;
        job.finishedAt = new Date().toISOString();
      });
    return { job: jobView(job) };
  });

  router.get('/api/branches/delete-job', () => ({ job: jobView(deleteJob) }));

  /**
   * After a pull request of Claude is merged: its `claude/…` branches with nothing left to
   * keep (merged, or nothing more than the default branch) are deleted. Each message to
   * Claude on the issue starts a new branch: without this, they pile up. A branch with
   * work never merged, or with an open pull request, is kept. Never throws.
   */
  async function cleanClaudeBranches(integ) {
    if (config.dryRun || integ.simulate || !integ.repoCreated) return [];
    try {
      await withSource(msg('branches'), () => readMissing([integ], true));
      const items = (known.get(integ.id)?.value?.branches ?? [])
        .filter((b) => b.name.startsWith('claude/') && SAFE.includes(branchState(b)))
        .map((b) => ({ id: integ.id, branch: b.name }));
      if (!items.length) return [];
      const { results } = await deleteItems(items, new Map([[integ.id, integ]]), true);
      const deleted = results.filter((r) => r.outcome === 'deleted').map((r) => r.branch);
      if (deleted.length) {
        await auth.audit(msg('Branches de Claude supprimées après la fusion ({repo}) : {branches}', { repo: `${integ.owner}/${integ.repoName}`, branches: deleted.join(', ') }));
      }
      return deleted;
    } catch (err) {
      log.warn(msg('Nettoyage des branches de {repo} : {error}', { repo: `${integ.owner}/${integ.repoName}`, error: err.message }));
      return [];
    }
  }
  Object.assign(app, { cleanClaudeBranches });

  // « Supprimer »: never the default branch, never a branch whose pull request is open.
  router.post('/api/launches/:id/branches/delete', async ({ params, body, auth: who }) => {
    const { integ, branch } = branchOf(params, body);
    if (config.dryRun) return { simulated: true };
    const gh = ghFor(integ.launchedBy?.id);
    const open = await gh.get(`${repoPath(integ)}/pulls?state=open&head=${encodeURIComponent(`${integ.owner}:${branch}`)}&per_page=1`);
    if (Array.isArray(open) && open.length) {
      throw new ApiError(409, msg('La pull request #{number} de {branch} est ouverte : fermez-la ou fusionnez-la d’abord.', { number: open[0].number, branch }));
    }
    const { status } = await gh.request('DELETE', `${repoPath(integ)}/git/refs/heads/${branch.split('/').map(encodeURIComponent).join('/')}`, {
      allow: [404, 422],
    });
    forget(integ);
    if (!who.virtual) await auth.audit(msg('Branche {branch} supprimée de {repo}', { branch, repo: `${integ.owner}/${integ.repoName}` }), { actor: who.user.username });
    return { deleted: status !== 404 && status !== 422, alreadyGone: status === 404 || status === 422 };
  });
}
