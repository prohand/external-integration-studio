// -----------------------------------------------------------------------------
// « Mes intégrations »: features of each repository, « Demander à Claude », « Terminer ».
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Cache } from '../cache.js';
import { subscriptionOf } from '../claude-subscriptions.js';
import { withSource } from '../github.js';
import { inLang, msg } from '../i18n.js';
import { log } from '../log.js';
import { claudeMdWithFeatures, featuresRequestText } from '../launch/texts.js';
import { MISS_MS, claudeRunsOf } from '../live/dev.js';
import { FINISH_TEXT, MANIFEST as FEATURES_MANIFEST, featuresPending, finishFeatures, readFeatures } from '../live/features.js';
import { CLAUDE_WORKFLOW, trackingIssue } from '../live/import.js';
import { ApiError } from '../web.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installFeatures(app) {
  const { alertOutcome, alertQuotas, alertTokens, announceUpdateBatches, config, db, ghFor, groupUpdates, openClaudePr, postClaudeMessage, publisher, realInteg, resolveOwner, router, runner, startPublication } = app;
  // Language of the texts written on GitHub (Réglages), read when the text is written.
  const githubLang = () => (db.state.settings?.githubLang === 'en' ? 'en' : 'fr');

  /** An integration as it is now (its own copy, not one of the whole state), or null. */
  const currentInteg = (id) => structuredClone(db.state.integrations.find((i) => i.id === id) ?? null);

  // --- scene triggers, scene actions and widgets (« Mes intégrations ») ---
  // Read from each repository's manifest (Claude's open pull request first).
  // 15 minutes: 120 repositories read again at each visit cost hundreds of GitHub calls (« Actualiser » forces it).
  const featuresCache = new Cache(15 * 60_000);
  const featuresOf = (integ, { baseManifest, ...opts } = {}) =>
    featuresCache.get(`features:${integ.id}`, () => readFeatures(ghFor(integ.launchedBy?.id), integ, { baseManifest }), opts);
  /**
   * Manifests (default branch) of `list`, read together: one GraphQL call for 20
   * repositories instead of one REST call each. Map: id -> text, or null (no manifest);
   * no entry when not known (read alone, as before). In the same call: whether
   * each repository has claude.yml (see refreshClaude).
   */
  async function baseManifests(list) {
    const found = new Map();
    const byClient = new Map();
    for (const integ of list) {
      const gh = ghFor(integ.launchedBy?.id);
      if (!byClient.has(gh)) byClient.set(gh, []);
      byClient.get(gh).push(integ);
    }
    for (const [gh, group] of byClient) {
      if (!gh.token) continue;
      const texts = await gh
        .readFiles(
          group.flatMap((i) =>
            [FEATURES_MANIFEST, CLAUDE_WORKFLOW].map((path) => ({ owner: i.owner, repo: i.repoName, path, ref: i.defaultBranch || 'main' })),
          ),
        )
        .catch(() => []);
      const changed = [];
      group.forEach((integ, n) => {
        if (texts[2 * n] !== undefined) found.set(integ.id, texts[2 * n]);
        const yml = texts[2 * n + 1];
        if (yml !== undefined && Boolean(integ.claude) !== (yml !== null)) changed.push([integ, yml !== null]);
      });
      await refreshClaude(gh, changed);
    }
    return found;
  }

  /**
   * claude.yml added to (or removed from) a repository since its import or its
   * launch: « Claude sur le dépôt » follows, and the tracking issue of the
   * requests to Claude is found or created.
   */
  async function refreshClaude(gh, changed) {
    for (const [integ, claude] of changed) {
      if (runner.active.has(integ.id)) continue; // launch running: claude.yml is being written
      let issue = null;
      if (claude && !integ.issueNumber) {
        issue = await trackingIssue(gh, integ.owner, integ.repoName, { lang: githubLang() }).catch((err) => {
          log.warn(msg('{repo} : issue de suivi non créée ({error})', { repo: `${integ.owner}/${integ.repoName}`, error: err.message }));
          return null;
        });
      }
      await patchInteg(integ.id, (target) => {
        target.claude = claude;
        if (issue) {
          target.issueNumber = issue.number;
          target.links = { ...target.links, issue: issue.url };
        }
      });
      Object.assign(integ, { claude, ...(issue ? { issueNumber: issue.number } : {}) });
      log.info(claude ? msg('{repo} : claude.yml trouvé, Claude activé', { repo: `${integ.owner}/${integ.repoName}` }) : msg('{repo} : plus de claude.yml, Claude désactivé', { repo: `${integ.owner}/${integ.repoName}` }));
    }
  }
  /** GitHub answers 404 for the repository of `integ`: deleted (or no longer reachable with the token). */
  const repoGone = async (integ) => {
    // Remembered 10 minutes: a deleted repository is not asked again at each visit.
    const { status, data } = await ghFor(integ.launchedBy?.id).request('GET', `/repos/${integ.owner}/${integ.repoName}`, { allow: [404], missFor: MISS_MS });
    if (status === 404) return true;
    // Default branch renamed on GitHub: nothing was found on the old one.
    const branch = data?.default_branch;
    if (branch && branch !== (integ.defaultBranch || 'main')) {
      await patchInteg(integ.id, (target) => {
        target.defaultBranch = branch;
      });
      log.info(msg('{repo} : branche principale renommée en {branch}', { repo: `${integ.owner}/${integ.repoName}`, branch }));
    }
    return false;
  };

  const queueView = (integ) => ({
    queued: integ.featuresQueued ?? null,
    queueError: integ.featuresQueueError ?? null,
    follow: Boolean(integ.featuresFinish?.follow),
  });

  // --- reading every repository: in the background, shown as it goes ----------------------
  // Hundreds of repositories (collaborations) take minutes: the page gets what is known at
  // once, then asks again while a read runs. Kept on disk: after a restart (update), the
  // list shows the last values at once while they are read again.
  const featuresFile = join(config.dataDir, 'features-cache.json');
  const READ_PACK = 20; // repositories per pack: their manifests in one GraphQL call
  // Past the 15 minutes, a repository is read again only if it got a push since; once a day anyway.
  const FULL_READ_MS = 24 * 3600_000;
  const CLOCK_SLACK_MS = 5 * 60_000; // clocks of GitHub and of the server
  const GONE_TEXT = msg('Dépôt introuvable sur GitHub (supprimé ?).');
  const readErrors = new Map(); // id -> { error, gone } (nothing read, or repository deleted since)
  const readWarnings = new Map(); // id -> message (an older value is shown)
  let readJob = null; // { promise, done, total }
  try {
    const saved = JSON.parse(readFileSync(featuresFile, 'utf8'));
    for (const [id, value, fetchedAt] of Array.isArray(saved?.entries) ? saved.entries : []) {
      if (typeof id === 'string' && value && typeof fetchedAt === 'number') featuresCache.put(`features:${id}`, value, fetchedAt);
    }
  } catch {
    // first start, or an unreadable file: read from GitHub
  }
  async function saveFeatures() {
    const entries = db.state.integrations
      .map((i) => [i.id, featuresCache.peek(`features:${i.id}`)])
      .filter(([, kept]) => kept)
      .map(([id, kept]) => [id, kept.value, kept.fetchedAt]);
    const tmp = `${featuresFile}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify({ version: 1, entries }), { mode: 0o600 });
      await rename(tmp, featuresFile);
    } catch (err) {
      log.warn(msg('Cache de Mes intégrations non enregistré : {error}', { error: err.message }));
    }
  }

  /** Reads the integrations of `stale` (own repositories first), 4 at a time. */
  /**
   * Of `stale`, the repositories to read again: a value read less than a day ago is kept when
   * the repository got no push since (its date asked to GitHub, 50 repositories a call).
   */
  async function changedSince(stale) {
    const byClient = new Map();
    const recent = stale.filter((i) => {
      const kept = featuresCache.peek(`features:${i.id}`);
      const readAt = Date.parse(kept?.value?.checkedAt ?? '');
      return kept && Number.isFinite(readAt) && Date.now() - readAt < FULL_READ_MS;
    });
    for (const integ of recent) {
      const gh = ghFor(integ.launchedBy?.id);
      if (!byClient.has(gh)) byClient.set(gh, []);
      byClient.get(gh).push(integ);
    }
    const unchanged = new Set();
    for (const [gh, group] of byClient) {
      if (!gh.token) continue;
      const pushed = await withSource(msg('Mes intégrations'), () => gh.reposPushedAt(group.map((i) => ({ owner: i.owner, repo: i.repoName })))).catch(() => []);
      group.forEach((integ, n) => {
        const kept = featuresCache.peek(`features:${integ.id}`);
        if (pushed[n] !== undefined && pushed[n] < Date.parse(kept.value.checkedAt) - CLOCK_SLACK_MS) {
          featuresCache.put(`features:${integ.id}`, kept.value, Date.now()); // nothing pushed: still right
          unchanged.add(integ.id);
        }
      });
    }
    return stale.filter((i) => !unchanged.has(i.id));
  }

  async function readAll(all, force) {
    // Read again only what changed (a push since), unless « Actualiser ».
    const stale = force ? all : await changedSince(all);
    if (readJob) readJob.done += all.length - stale.length;
    // By packs of READ_PACK repositories (one GraphQL call for their manifests, then the
    // rest): the page fills as it goes, and what is read is saved now and then.
    const started = Date.now();
    let saved = Date.now();
    for (let at = 0; at < stale.length; at += READ_PACK) {
      await readPack(stale.slice(at, at + READ_PACK), force);
      if (Date.now() - saved > 30_000) {
        await saveFeatures();
        saved = Date.now();
        log.info(msg('Mes intégrations : {done} / {total} dépôts lus', { done: Math.min(at + READ_PACK, stale.length), total: stale.length }));
      }
    }
    await saveFeatures();
    if (stale.length > READ_PACK) log.info(msg('Mes intégrations : {total} dépôts lus en {seconds} s', { total: stale.length, seconds: Math.round((Date.now() - started) / 1000) }));
  }

  async function readPack(pack, force) {
    const manifests = await withSource(msg('Mes intégrations'), () => baseManifests(pack));
    const queue = pack.map((i) => i.id);
    const worker = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        // Read again: « Claude sur le dépôt » may have changed just above.
        const integ = currentInteg(id);
        if (integ) {
          // Only for something not found (404, or no manifest): no extra call when GitHub fails (rate limit…).
          const isGone = async (err) => {
            const notFound = err.status === 404 || (!err.status && err.name !== 'GitHubError');
            return notFound && !ghFor(integ.launchedBy?.id).lowQuota() ? repoGone(integ).catch(() => false) : false;
          };
          try {
            const { stale: old, error } = await featuresOf(integ, { force, baseManifest: manifests.get(integ.id) });
            // Repository deleted since: said as such, its last values are no longer something to do.
            if (old && (await isGone(error))) readErrors.set(id, { error: GONE_TEXT, gone: true });
            else readErrors.delete(id);
            if (old) readWarnings.set(id, error.message);
            else readWarnings.delete(id);
          } catch (err) {
            const gone = await isGone(err);
            readErrors.set(id, { error: gone ? GONE_TEXT : err.message, gone });
          }
        }
        if (readJob) readJob.done += 1;
      }
    };
    await withSource(msg('Mes intégrations'), () => Promise.all(Array.from({ length: 4 }, worker)));
  }

  /** Starts a read of what is not fresh (everything with `force`), unless one runs. */
  function startRead(list, force, owner) {
    if (readJob) return readJob;
    const own = (i) => !owner || String(i.owner).toLowerCase() === owner.toLowerCase();
    const stale = list.filter((i) => force || !featuresCache.fresh(`features:${i.id}`)).sort((a, b) => Number(own(b)) - Number(own(a)));
    if (!stale.length) return null;
    const job = { done: 0, total: stale.length };
    job.promise = readAll(stale, force)
      .catch((err) => log.warn(msg('Lecture de Mes intégrations interrompue : {error}', { error: err.message })))
      .finally(() => {
        if (readJob === job) readJob = null;
      });
    readJob = job;
    return job;
  }

  /** What is known of each integration (no call to GitHub). */
  function featuresView(list) {
    const out = {};
    for (const integ of list) {
      const request = integ.featuresRequest ? { ...integ.featuresRequest, pending: featuresPending(integ) } : null;
      const kept = featuresCache.peek(`features:${integ.id}`);
      const failed = readErrors.get(integ.id);
      if (kept) out[integ.id] = { ...kept.value, request, ...queueView(integ), finish: finishView(integ), warning: readWarnings.get(integ.id) ?? null, ...(failed?.gone ? { ...failed, missing: [] } : {}) };
      else if (failed) out[integ.id] = { ...failed, request, ...queueView(integ), finish: finishView(integ) };
    }
    return out;
  }

  // Every one chosen, none left out in silence (more than a hundred integrations is possible).
  const chosenIds = (body) => (Array.isArray(body?.ids) ? [...new Set(body.ids.map(String))] : []);

  // ?progress=1 (the page): answers within a few seconds with { features, progress }, the
  // rest being read meanwhile. Without it: waits for the whole read (scripts, tests).
  router.get('/api/features', async ({ query, auth: who }) => {
    const force = query.get('force') === '1';
    const progress = query.get('progress') === '1';
    const list = db.read().integrations.filter((i) => !i.simulate && i.repoCreated);
    // « Actualiser »: what was not found a moment ago is asked again.
    if (force) for (const integ of list) ghFor(integ.launchedBy?.id).forgetMissing(`/repos/${integ.owner}/${integ.repoName}`);
    // Own repositories read first: the account of the token if already known (no call for it).
    const owner = who?.user ? await resolveOwner(who.user.id, { known: true }).catch(() => null) : null;
    const job = startRead(list, force, owner);
    if (job && !progress) await job.promise;
    else if (job) {
      let timer;
      await Promise.race([job.promise, new Promise((r) => { timer = setTimeout(r, 3000); })]);
      clearTimeout(timer);
    }
    const features = featuresView(db.read().integrations.filter((i) => !i.simulate && i.repoCreated));
    if (!progress) return features;
    return { features, progress: readJob ? { done: readJob.done, total: readJob.total } : null };
  });

  // « Demander à Claude »: CLAUDE.md gets the rules, then an @claude message on the tracking issue.
  router.post('/api/launches/:id/features/request', ({ params }) => sendFeaturesRequest(realInteg(params.id)));

  // Not « en cours » in the text: the queue would take it for « try again later ».
  const FIRST_DEV = msg('Premier développement pas encore publié : Claude ajoute déjà déclencheurs, actions, widgets et langues (voir « Suivi »).');
  const firstDevelopment = (integ) => !integ.release && !integ.imported;

  const asking = new Set(); // one request at a time per integration (two clicks, or a click and the queue)

  async function sendFeaturesRequest(integ) {
    if (asking.has(integ.id)) throw new ApiError(409, msg('Demande à Claude déjà en cours d’envoi.'));
    asking.add(integ.id);
    try {
      return await sendFeaturesRequestOnce(integ);
    } finally {
      asking.delete(integ.id);
    }
  }

  async function sendFeaturesRequestOnce(integ) {
    if (!integ.claude) throw new ApiError(409, msg('Claude n’est pas activé sur ce dépôt (pas de claude.yml).'));
    // Launched here, not published: the first development already asks for them (no second request).
    if (firstDevelopment(integ)) throw new ApiError(409, FIRST_DEV);
    if (runner.active.has(integ.id)) throw new ApiError(409, msg('Lancement en cours : attendez la fin.'));
    if (publisher.active.has(integ.id)) throw new ApiError(409, msg('Publication en cours : attendez la fin.'));
    const gh = ghFor(integ.launchedBy?.id);
    const repo = `/repos/${integ.owner}/${integ.repoName}`;
    // A second message while Claude works would start a second run on the same subscription.
    const [lastRun] = await claudeRunsOf(gh, integ);
    if (lastRun && lastRun.status !== 'completed') throw new ApiError(409, msg('Claude travaille déjà sur ce dépôt : attendez la fin.'));
    const { value } = await featuresOf(integ, { force: true });
    if (!value.missing.length) throw new ApiError(409, msg('Rien ne manque : déclencheurs, actions de scène, widgets et traductions sont déjà là.'));
    if (config.dryRun) return { simulated: true, missing: value.missing };
    const branch = integ.defaultBranch || 'main';
    const lang = githubLang();
    let claudeMd;
    try {
      const { status, data } = await gh.request('GET', `${repo}/contents/CLAUDE.md?ref=${encodeURIComponent(branch)}`, { allow: [404] });
      const current = status === 404 ? '# CLAUDE.md\n' : Buffer.from(data.content ?? '', 'base64').toString('utf8');
      const next = claudeMdWithFeatures(current, lang);
      if (next === null) {
        claudeMd = msg('CLAUDE.md déjà à jour');
      } else {
        await gh.put(`${repo}/contents/CLAUDE.md`, {
          message: inLang(lang, 'docs(claude): déclencheurs, actions de scène et widgets obligatoires'),
          content: Buffer.from(next).toString('base64'),
          ...(status === 404 ? {} : { sha: data.sha }),
          branch,
        });
        claudeMd = msg('CLAUDE.md mis à jour');
      }
    } catch (err) {
      claudeMd = msg('CLAUDE.md non mis à jour : {error}', { error: err.message });
    }
    const posted = await postClaudeMessage(integ, featuresRequestText(value.missing, lang)).catch((err) => {
      // An answer lost on the way back: Claude may have got the message.
      err.maybePosted = !(err.rateLimit || err.retryAfter || err.notSent);
      throw err;
    });
    const request = { at: new Date().toISOString(), url: posted.url ?? null, missing: value.missing };
    await db.update((s) => {
      const target = s.integrations.find((i) => i.id === integ.id);
      if (target) {
        target.featuresRequest = request;
        delete target.featuresQueued;
        delete target.featuresQueueError;
        // What was seen of the previous request (« publiée »…) is not said of this one.
        if (target.featuresFinish) delete target.featuresFinish.last;
      }
    });
    featuresCache.clear(`features:${integ.id}`);
    return { ...posted, claudeMd, request };
  }

  // « Demander à Claude » in batch: a queue, one repository at a time per Claude
  // subscription (several runs at once reach its limit). The next one is sent
  // when Claude has finished the previous one.
  const patchInteg = (id, mutate) =>
    db.update((s) => {
      const target = s.integrations.find((i) => i.id === id);
      if (target) mutate(target);
    });

  router.post('/api/features/queue', async ({ body }) => {
    const ids = chosenIds(body);
    if (!ids.length) throw new ApiError(400, msg('Aucune intégration choisie.'));
    const list = ids.map((id) => realInteg(id));
    const off = list.find((i) => !i.claude);
    if (off) throw new ApiError(409, msg('Claude n’est pas activé sur « {name} » (pas de claude.yml).', { name: off.displayName }));
    const first = list.find(firstDevelopment);
    if (first) {
      throw new ApiError(
        409,
        msg('« {name} » : premier développement pas encore publié : Claude ajoute déjà déclencheurs, actions, widgets et langues (voir « Suivi »).', {
          name: first.displayName,
        }),
      );
    }
    if (config.dryRun) return { simulated: true, queued: list.length };
    const at = new Date().toISOString();
    await groupUpdates(list.map((i) => i.id));
    await db.update((s) => {
      for (const integ of s.integrations.filter((i) => ids.includes(i.id))) {
        integ.featuresQueued = { at };
        delete integ.featuresQueueError;
      }
    });
    await featuresLoop.queue();
    const state = db.read().integrations.filter((i) => ids.includes(i.id));
    return { queued: state.filter((i) => i.featuresQueued).length, sent: state.filter((i) => !i.featuresQueued && !i.featuresQueueError).length };
  });

  // Requests taken out of the queue before they are sent (the one being sent is left).
  router.post('/api/features/queue/remove', async ({ body }) => {
    const chosen = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    if (!chosen.length) throw new ApiError(400, msg('Aucune intégration choisie.'));
    const ids = chosen.filter((id) => !asking.has(id));
    for (const id of ids) asking.add(id); // the queue does not send them meanwhile
    try {
      const removed = await db.update((s) => {
        const out = s.integrations.filter((i) => i.featuresQueued && ids.includes(i.id));
        for (const integ of out) {
          delete integ.featuresQueued;
          // Out of its group of updates: the forum message of the others does not wait for it.
          const batch = (s.updateBatches ?? []).find((b) => b.id === integ.updateBatchId && !b.done);
          if (batch) batch.ids = batch.ids.filter((id) => id !== integ.id);
          delete integ.updateBatchId;
        }
        return out.length;
      });
      return { removed };
    } finally {
      for (const id of ids) asking.delete(id);
    }
  });

  /** Is Claude busy for this subscription: a request sent recently whose run is not over. */
  async function subscriptionBusy(integrations) {
    const last = integrations
      .filter((i) => i.featuresRequest?.at)
      .sort((a, b) => String(b.featuresRequest.at).localeCompare(String(a.featuresRequest.at)))[0];
    if (!last) return false;
    const age = Date.now() - new Date(last.featuresRequest.at).getTime();
    if (age < config.featuresQueueGapMs) return true; // the run may not be listed yet
    if (age > 6 * 3600_000) return false;
    try {
      const [run] = await claudeRunsOf(ghFor(last.launchedBy?.id), last);
      return Boolean(run && run.status !== 'completed');
    } catch {
      return true; // not known (GitHub down, limit): looked at again in a minute
    }
  }

  /** Nothing was sent to Claude and GitHub may answer later (limit, network, GitHub down): the request stays in the queue. */
  const sendLater = (err) =>
    err.name === 'GitHubError' && !err.maybePosted && Boolean(err.rateLimit || err.retryAfter || !err.status || err.status >= 500);

  async function processFeaturesQueue() {
    const all = db.read().integrations.filter((i) => !i.simulate && i.repoCreated);
    const queued = all.filter((i) => i.featuresQueued).sort((a, b) => String(a.featuresQueued.at).localeCompare(String(b.featuresQueued.at)));
    const subs = [...new Set(queued.map(subscriptionOf))];
    for (const sub of subs) {
      // Few GitHub calls left: wait for the reset (what a person clicks goes first).
      if (ghFor(queued.find((i) => subscriptionOf(i) === sub).launchedBy?.id).lowQuota()) continue;
      if (await subscriptionBusy(all.filter((i) => subscriptionOf(i) === sub))) continue;
      const next = currentInteg(queued.find((i) => subscriptionOf(i) === sub).id);
      if (!next?.featuresQueued) continue; // sent by hand, or removed, meanwhile
      try {
        await sendFeaturesRequest(next);
      } catch (err) {
        // Claude busy on this repository, launch or publication running: tried again later.
        if (err.status === 409 && /travaille déjà|en cours/.test(err.message)) continue;
        if (sendLater(err)) continue;
        await patchInteg(next.id, (target) => {
          delete target.featuresQueued;
          target.featuresQueueError = { at: new Date().toISOString(), message: err.message };
        });
        log.warn(msg('File « Demander à Claude » ({repo}) : {error}', { repo: `${next.owner}/${next.repoName}`, error: err.message }));
      }
    }
  }

  // « Terminer » (button, or automatic): Claude's work on a request for an integration
  // already published goes on to a pull request, a merge when its CI is green, then a new version.
  const finishView = (integ) => {
    const last = integ.featuresFinish?.last;
    return last ? { ...last, text: last.message ?? FINISH_TEXT[last.outcome] ?? last.outcome } : null;
  };

  const finishing = new Set(); // one « Terminer » at a time per integration (button, follow-up, autopilot)

  async function finishFeaturesOf(integ, { merge, follow }) {
    if (finishing.has(integ.id)) return finishView(integ) ?? { outcome: 'busy', text: msg('Déjà en cours.') };
    finishing.add(integ.id);
    try {
      return await finishStep(integ, { merge, follow });
    } finally {
      finishing.delete(integ.id);
    }
  }

  async function finishStep(integ, { merge, follow }) {
    let result;
    const lang = githubLang();
    try {
      result = await finishFeatures(ghFor(integ.launchedBy?.id), integ, {
        merge,
        lang,
        publishing: publisher.active.has(integ.id),
        actions: {
          openPr: (target, branch) =>
            openClaudePr(target, { branch }, inLang(lang, '{name} : déclencheurs, actions de scène, widgets et langues', { name: target.displayName })),
          askClaude: (target, text, opts) => postClaudeMessage(target, text, opts),
          cleanBranches: (target) => app.cleanClaudeBranches(target),
          startPublication,
        },
      });
    } catch (err) {
      result = { outcome: 'error', message: err.message, memo: integ.featuresFinish ?? {} };
    }
    const text = result.message ?? FINISH_TEXT[result.outcome] ?? result.outcome;
    const last = { at: new Date().toISOString(), outcome: result.outcome, text, ...(result.message ? { message: result.message } : {}) };
    await db.update((s) => {
      const target = s.integrations.find((i) => i.id === integ.id);
      if (!target) return;
      // « Terminer » clicked: followed every 10 minutes until the new version is out.
      const followed = follow ?? Boolean(integ.featuresFinish?.follow);
      target.featuresFinish = { ...result.memo, last, ...(followed && featuresPending(target) ? { follow: true } : {}) };
    });
    featuresCache.clear(`features:${integ.id}`);
    // ci-failed: said to Claude, an alert only once the app has given up (as in the automatic end).
    await alertOutcome(integ, result.outcome === 'ci-failed' && !result.memo.fixOver ? '' : result.outcome);
    return last;
  }

  // Every minute: the queue of requests, and the integrations followed after « Terminer ».
  // 10 minutes: each pass costs 4 to 7 GitHub calls per integration (2 minutes
  // with dozens of integrations followed went over the 5 000 calls an hour).
  const FOLLOW_EVERY_MS = 10 * 60_000;
  const featuresLoop = {
    running: null,
    queueing: null,
    queue() {
      this.queueing ??= withSource(msg('file « Demander à Claude »'), processFeaturesQueue)
        .catch((err) => log.warn(msg('File « Demander à Claude » : {error}', { error: err.message })))
        .finally(() => {
          this.queueing = null;
        });
      return this.queueing;
    },
    async follow() {
      // Each one as it is now: a pass over many lasts minutes.
      for (const id of db.state.integrations.filter((i) => i.featuresFinish?.follow && !i.simulate).map((i) => i.id)) {
        const integ = currentInteg(id);
        if (!integ?.featuresFinish?.follow) continue;
        if (!featuresPending(integ)) {
          await patchInteg(integ.id, (t) => {
            if (t.featuresFinish) delete t.featuresFinish.follow;
          });
          continue;
        }
        const lastAt = integ.featuresFinish.last?.at ? new Date(integ.featuresFinish.last.at).getTime() : 0;
        if (Date.now() - lastAt < FOLLOW_EVERY_MS || publisher.active.has(integ.id) || runner.active.has(integ.id)) continue;
        // Few GitHub calls left: wait for the reset (what a person clicks goes first).
        if (ghFor(integ.launchedBy?.id).lowQuota()) continue;
        await finishFeaturesOf(integ, { merge: true });
      }
    },
    tick() {
      if (config.dryRun) return Promise.resolve();
      this.running ??= Promise.all([
        alertQuotas().catch(() => {}),
        alertTokens().catch(() => {}),
        this.queue(),
        withSource(msg('suivi « Terminer »'), () => this.follow().then(() => announceUpdateBatches()))
          .catch((err) => log.warn(msg('Suivi « Terminer » : {error}', { error: err.message }))),
      ]).finally(() => {
        this.running = null;
      });
      return this.running;
    },
    start() {
      if (this.timer) return;
      this.timer = setInterval(() => this.tick(), 60_000);
      this.timer.unref?.();
    },
    stop() {
      clearInterval(this.timer);
      this.timer = null;
    },
  };

  // « Terminer » in batch: the updates are grouped (one forum message once they are all out).
  router.post('/api/features/finish', async ({ body }) => {
    const ids = chosenIds(body);
    if (!ids.length) throw new ApiError(400, msg('Aucune intégration choisie.'));
    const list = ids.map((id) => realInteg(id, { needIssue: false }));
    if (config.dryRun) return { simulated: true };
    await groupUpdates(list.map((i) => i.id));
    const results = [];
    for (const id of ids) {
      const integ = currentInteg(id);
      if (!integ) continue; // removed meanwhile
      if (runner.active.has(id)) {
        results.push({ id, displayName: integ.displayName, outcome: 'error', text: msg('Lancement en cours : attendez la fin.') });
        continue;
      }
      const done = await finishFeaturesOf(integ, { merge: true, follow: true });
      results.push({ id, displayName: integ.displayName, ...done });
    }
    return { results };
  });

  router.post('/api/launches/:id/features/finish', async ({ params }) => {
    const integ = realInteg(params.id, { needIssue: false });
    if (runner.active.has(integ.id)) throw new ApiError(409, msg('Lancement en cours : attendez la fin.'));
    if (config.dryRun) return { simulated: true };
    const done = await finishFeaturesOf(integ, { merge: true, follow: true });
    if (done.outcome === 'error') throw new ApiError(502, done.message);
    return { ...done, follow: Boolean(db.read().integrations.find((i) => i.id === integ.id)?.featuresFinish?.follow) };
  });

  Object.assign(app, { FOLLOW_EVERY_MS, featuresCache, featuresLoop, finishFeaturesOf, patchInteg, repoGone });
}
