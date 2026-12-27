// -----------------------------------------------------------------------------
// Launches: name checks, one launch, batches, reminders, follow-up of a launch.
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { randomUUID } from 'node:crypto';
import { log } from '../log.js';
import { checkName } from '../launch/checks.js';
import { dockerImage } from '../launch/files.js';
import { channelOf } from '../launch/runner.js';
import { validateLaunch } from '../launch/validate.js';
import { autofillFromIdea } from '../launch/autofill.js';
import { appendToLastPost, createPost, isConsecutiveLimit } from '../sources/forum.js';
import { ApiError } from '../web.js';
import { msg, msgn } from '../i18n.js';
import { REAL_LAUNCH_READY, card } from './shared.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installLaunches(app) {
  const { BATCHES, announceReserve, auth, board, freshBoard, freshDepsFor, checkBeforeAnnounce, checkReference, claudeSource, claudeTokenFor, config, db, depsFor, forumAuto, forumOf, forumTopicId, githubSource, githubTokenFor, hub, publisher, resolveOwner, router, runner, shortCache, willAnnounce } = app;
  // Defined by a part installed later: looked up when called.
  const claudeOptions = (...args) => app.claudeOptions(...args);
  // Language of the texts written on GitHub (Réglages): the automatic specification goes
  // into the tracking issue and CLAUDE.md.
  const githubLang = () => (db.read().settings?.githubLang === 'en' ? 'en' : 'fr');

  // `fresh`: right before a launch, a tracker copy of a minute at most (see freshBoard).
  async function findIdea(key, { fresh = false } = {}) {
    const { board: b } = await (fresh ? freshBoard() : board());
    return Object.values(b.columns)
      .flat()
      .find((i) => i.key === key);
  }

  router.get('/api/prefill', async ({ query, auth: who }) => {
    const idea = await findIdea(query.get('idea') ?? '');
    const owner = await resolveOwner(who.user.id);
    const filled = idea
      ? autofillFromIdea(idea, githubLang())
      : { displayName: '', repoName: '', categories: [], description: { fr: '', en: '', de: '', es: '' }, keywords: [], spec: '' };
    return { ...filled, idea: idea ? card(idea) : null, owner };
  });

  router.get('/api/check-name', async ({ query, auth: who }) => {
    const displayName = String(query.get('displayName') ?? '').trim();
    const repoName = String(query.get('repoName') ?? '').trim();
    if (!displayName && !repoName) throw new ApiError(400, msg('Nom manquant.'));
    const owner = await resolveOwner(who.user.id);
    const report = await checkName(
      { displayName, repoName, owner, ideaKey: query.get('ideaKey'), forumUser: forumOf(who)?.username ?? '' },
      depsFor(who.user.id),
    );
    return {
      ...report,
      owner,
      repoUrl: owner ? `https://github.com/${owner}/${repoName}` : null,
      image: owner ? dockerImage(owner, repoName, '1.0.0') : null,
    };
  });

  router.get('/api/launches', () =>
    db
      .read()
      .integrations.map((i) => runner.view(i))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(({ steps, publishSteps, stepList, ...rest }) => ({ ...rest, publish: { status: rest.publish?.status ?? null } })),
  );

  // One click: everything filled from the tracker idea.
  router.post('/api/launches/quick', async ({ body, auth: who }) => {
    const idea = await findIdea(String(body?.ideaKey ?? ''), { fresh: true });
    if (!idea) throw new ApiError(404, msg('Idée introuvable dans le tracker.'));
    if (idea.bucket !== 'free') throw new ApiError(409, msg('« {name} » n’est plus libre ({status}).', { name: idea.name, status: idea.status }));
    return startLaunch(validateLaunch({ ...autofillFromIdea(idea, githubLang()), simulate: body?.simulate === true }), who);
  });

  router.post('/api/launches', ({ body, auth: who }) => startLaunch(validateLaunch(body ?? {}), who));

  // Real launches between their check and their creation (« owner/repo » in lower case):
  // a double click, or two people launching the same idea, makes one launch, not two.
  const launching = new Set();
  const lockKey = (fields) => `${fields.owner}/${fields.repoName}`.toLowerCase();
  const release = (list) => {
    for (const fields of list) if (!fields.simulate) launching.delete(lockKey(fields));
  };

  async function startLaunch(request, who) {
    const fields = await prepareLaunch(request, who);
    let integ;
    try {
      const announce = willAnnounce([fields], who);
      if (announce) await checkBeforeAnnounce([fields], who);
      integ = await runner.create(fields);
      if (announce) {
        const forum = await announceReserve([integ.id], who);
        if (forum?.status !== 'posted') log.warn(msg('Annonce « Je prends » de {name} : {error}', { name: integ.displayName, error: String(forum?.message) }));
      }
    } finally {
      release([fields]);
    }
    runner.start(integ.id);
    return runner.view(runner.find(integ.id));
  }

  async function prepareLaunch(request, who) {
    const simulate = config.dryRun || request.simulate;
    if (!simulate && !REAL_LAUNCH_READY) {
      throw new ApiError(501, msg('Le lancement réel arrive à la phase 3 : cochez « Simulation » pour l’instant.'));
    }
    if (!simulate && !githubTokenFor(who.user.id)) {
      throw new ApiError(400, msg('Aucun jeton GitHub : collez le vôtre dans « Mon compte », ou un jeton commun dans « Réglages ».'));
    }
    const owner = (await resolveOwner(who.user.id, { strict: !simulate })) ?? (simulate ? 'votre-compte' : null);
    if (!owner) throw new ApiError(400, msg('Réglez le compte ou l’organisation GitHub cible (Mon compte ou Réglages).'));

    const state = db.read();
    const clash = state.integrations.find(
      (i) => !i.simulate && !simulate && i.owner.toLowerCase() === owner.toLowerCase() && i.repoName.toLowerCase() === request.repoName.toLowerCase(),
    );
    if (clash) throw new ApiError(409, msg('Ce dépôt a déjà été lancé depuis cette appli ({name}).', { name: clash.displayName }));
    // Taken now (no await since the check above), given back by the caller once created.
    const key = lockKey({ owner, repoName: request.repoName });
    if (!simulate) {
      if (launching.has(key)) throw new ApiError(409, msg('Lancement de {repo} déjà en cours.', { repo: `${owner}/${request.repoName}` }));
      launching.add(key);
    }

    const referenceRepo = request.referenceRepo ?? (state.settings.referenceRepo || '');
    try {
      if (referenceRepo && !simulate) await checkReference(referenceRepo, who.user.id);
    } catch (err) {
      if (!simulate) launching.delete(key);
      throw err;
    }
    return {
      ...request,
      referenceRepo,
      simulate,
      owner,
      claude: request.actions.claude && Boolean(claudeTokenFor(who.user.id)),
      launchedBy: { id: who.user.id, username: who.user.username, virtual: Boolean(who.virtual) },
      claudeTokenSource: request.actions.claude ? claudeSource(who.user.id) : null,
      githubTokenSource: githubSource(who.user.id),
      ...claudeOptions(),
    };
  }

  // --- batches: several ideas launched one after the other, then ONE forum message ---
  const BATCH_MAX = 10;
  const findBatch = (id) => {
    const batch = (db.read().batches ?? []).find((b) => b.id === id);
    if (!batch) throw new ApiError(404, msg('Lot introuvable.'));
    return batch;
  };
  const patchBatch = (id, changes) =>
    db.update((s) => {
      const batch = (s.batches ?? []).find((b) => b.id === id);
      if (batch) Object.assign(batch, changes);
    });
  const neverStarted = (integ) => Object.values(integ.steps ?? {}).every((step) => step.status === 'todo');

  function batchView(batch) {
    const integrations = db.read().integrations;
    const view = {
      ...batch,
      launches: batch.ids.map((id) => {
        const integ = integrations.find((i) => i.id === id);
        if (!integ) return { id, displayName: msg('(oubliée)'), status: 'gone' };
        const { status, stepList } = runner.summary(integ);
        const failed = stepList.find((st) => st.status === 'error');
        return {
          id,
          displayName: integ.displayName,
          repo: `${integ.owner}/${integ.repoName}`,
          status: neverStarted(integ) && !runner.active.has(id) ? 'waiting' : status,
          message: failed ? msg('{label} : {message}', { label: failed.title, message: failed.message }) : null,
          // What comes after the launch (development, publication), for the badge.
          publish: { status: publisher.summary(integ).status },
          release: integ.release ? { version: integ.release.version } : null,
          simulate: Boolean(integ.simulate),
          // Release message on the forum (one for the whole batch), and the « Security alerts » reminder.
          released: integ.release && integ.forum?.released?.version === integ.release.version ? { url: integ.forum.released.url ?? null } : null,
          watchPending: needsWatchReminder(integ),
          // For « Claude arrêté » (same fields as in Mes intégrations).
          autopilot: integ.autopilot?.last ? { last: { outcome: integ.autopilot.last.outcome } } : null,
        };
      }),
    };
    // After the launches: how many are out, and the release message of the batch.
    const real = view.launches.filter((l) => !l.simulate && !['gone', 'waiting'].includes(l.status) && l.status !== 'error');
    const published = real.filter((l) => l.release).length;
    view.progress = {
      total: real.length,
      published,
      left: real.filter((l) => !l.release).map((l) => l.displayName),
      stopped: real.filter((l) => !l.release && l.autopilot?.last?.outcome === 'claude-stopped').map((l) => l.displayName),
      // posted: every one announced; ready: all out, not posted yet; waiting: one at least not out.
      releaseMessage: !real.length ? null : published < real.length ? 'waiting' : real.every((l) => l.released) ? 'posted' : 'ready',
      releaseUrl: real.find((l) => l.released?.url)?.released.url ?? null,
    };
    return view;
  }

  /** Posts a batched announcement with the person's forum account. */
  async function postAnnouncement(who, kind, chosen, raw) {
    const batch = BATCHES[kind];
    const forum = forumOf(who);
    if (!forum) throw new ApiError(400, msg('Connectez d’abord votre compte du forum (page Mon compte).'));
    if (config.dryRun) return { simulated: true, count: chosen.length };
    const auth = { key: forum.key, clientId: forum.clientId };
    const post = await createPost(config, auth, { topicId: forumTopicId(), raw }).catch((err) => {
      // 4th reply in a row: added to the end of our own last reply, as the forum asks.
      if (!isConsecutiveLimit(err)) throw err;
      return appendToLastPost(config, auth, { topicId: forumTopicId(), raw, username: forum.username });
    });
    const announced = { postNumber: post.postNumber, url: post.url, at: new Date().toISOString(), ...(post.edited ? { edited: true } : {}), ...(post.queued ? { queued: true } : {}) };
    await db.update((s) => {
      for (const integ of s.integrations) {
        if (chosen.some((c) => c.id === integ.id)) batch.mark(integ, announced);
      }
    });
    shortCache.clear();
    return { ...announced, count: chosen.length };
  }

  /** The launches of a batch, one after the other, then the forum message. */
  async function runBatch(id) {
    for (const integId of findBatch(id).ids) {
      let integ;
      try {
        integ = runner.find(integId);
      } catch {
        continue; // forgotten meanwhile
      }
      if (!neverStarted(integ) || runner.active.has(integId)) continue;
      await runner.start(integId);
    }
    // The « Je prends » was posted before the launches (see POST /api/batches).
    const ended = await db.update((s) => {
      const batch = (s.batches ?? []).find((b) => b.id === id);
      if (batch?.status !== 'running') return null;
      return structuredClone(Object.assign(batch, { status: 'done', finishedAt: new Date().toISOString() }));
    });
    if (!ended) return;
    log.info(msg('Lot {id} terminé', { id }));
    await alertBatchEnd(ended).catch((err) => log.warn(msg('Alerte de fin du lot {id} : {error}', { id, error: err.message })));
  }

  const NAMES_IN_ALERT = 5;

  /** « Lot terminé », to the person who launched it (deleted or disabled: to the administrators). */
  async function alertBatchEnd(batch) {
    if (batch.simulate) return;
    const launches = db.state.integrations.filter((i) => batch.ids.includes(i.id));
    if (!launches.length) return; // all forgotten meanwhile
    const failed = launches.filter((i) => !['done', 'warning'].includes(runner.summary(i).status));
    const succeeded = launches.length - failed.length;
    const names = failed.slice(0, NAMES_IN_ALERT).map((i) => i.displayName).join(', ') + (failed.length > NAMES_IN_ALERT ? '…' : '');
    const person = batch.launchedBy?.id ?? launches.find((i) => i.launchedBy?.id)?.launchedBy.id;
    const known = !config.noPassword && person && auth.findUser(person)?.disabled === false;
    await app.alerts.notify(
      `batch:${batch.id}`,
      {
        title: msg('Lot de lancements terminé'),
        message: [
          msgn(succeeded, '{n} lancement réussi', '{n} lancements réussis'),
          ...(failed.length ? [msgn(failed.length, '{n} lancement en erreur : {names}', '{n} lancements en erreur : {names}', { names })] : []),
        ].join('\n'),
        page: `#/lot/${batch.id}`,
      },
      { to: known ? [person] : undefined },
    );
  }

  // --- batches planned for later (« Démarrer à ») -----------------------------------------
  // Everything is checked and announced when the batch is made; only the launches wait
  // (the night, the reset of the Claude subscription…). Checked every 20 seconds.
  const SCHEDULE_MAX_MS = 7 * 24 * 3600_000;
  const SCHEDULE_CHECK_MS = 20_000;
  let scheduleTimer = null;

  /** « startAt » of a new batch: an ISO date within 7 days, or null (now). */
  function parseStartAt(value) {
    if (value === undefined || value === null || value === '') return null;
    const at = Date.parse(String(value));
    if (!Number.isFinite(at)) throw new ApiError(400, msg('Heure de démarrage du lot invalide.'));
    if (at > Date.now() + SCHEDULE_MAX_MS) throw new ApiError(400, msg('Un lot se programme 7 jours à l’avance au plus.'));
    return at > Date.now() + 30_000 ? new Date(at).toISOString() : null; // already there: now
  }

  // Turned on after real launches were made: they wait, nothing is created on GitHub.
  const heldByDryRun = (item) => config.dryRun && !item.simulate;
  const refuseInDryRun = (item) => {
    if (heldByDryRun(item)) throw new ApiError(409, msg('Mode simulation (DRY_RUN) : rien n’est modifié sur GitHub.'));
  };

  /** Starts the planned batches whose time has come. Returns their ids. */
  async function startDueBatches(now = Date.now()) {
    const due = (db.read().batches ?? []).filter((b) => b.status === 'scheduled' && Date.parse(b.startAt) <= now && !heldByDryRun(b));
    const started = [];
    for (const batch of due) {
      // Checked again while writing: « Lancer maintenant » twice, the timer or « Annuler » at the same time.
      const mine = await db.update((s) => {
        const target = (s.batches ?? []).find((b) => b.id === batch.id);
        if (target?.status !== 'scheduled') return false;
        Object.assign(target, { status: 'running', startedAt: new Date().toISOString() });
        return true;
      });
      if (!mine) continue;
      started.push(batch.id);
      log.info(msg('Lot {id} : heure de démarrage atteinte, lancements', { id: batch.id }));
      runBatch(batch.id).catch((err) => log.error(msg('Lot {id} interrompu', { id: batch.id }), { error: err.message }));
    }
    return started;
  }

  function watchSchedule() {
    if (scheduleTimer) return;
    scheduleTimer = setInterval(() => startDueBatches().catch((err) => log.warn(msg('Lots programmés : {error}', { error: err.message }))), SCHEDULE_CHECK_MS);
    scheduleTimer.unref?.();
  }

  /** After a restart: the batches still running go on with the launches never started. */
  async function resumeBatches() {
    for (const batch of db.read().batches ?? []) {
      if (batch.status === 'running' && !heldByDryRun(batch)) runBatch(batch.id).catch((err) => log.error(msg('Lot {id} interrompu', { id: batch.id }), { error: err.message }));
    }
    await startDueBatches(); // planned while the app was stopped: started now
    watchSchedule();
  }

  /**
   * Before a batch: each idea checked like a single launch, nothing created. For each one:
   * what takes it (conflicts) and what is to read first (close integration, forum mentions).
   */
  router.post('/api/batches/check', async ({ body, auth: who }) => {
    const keys = [...new Set((Array.isArray(body?.ideaKeys) ? body.ideaKeys : []).map(String))].slice(0, BATCH_MAX);
    if (!keys.length) throw new ApiError(400, msg('Aucune idée choisie.'));
    const owner = await resolveOwner(who.user.id);
    const results = [];
    for (const key of keys) {
      const idea = await findIdea(key, { fresh: true });
      if (!idea) {
        results.push({ key, name: key, conflicts: [{ text: msg('Idée introuvable dans le tracker') }], warnings: [] });
        continue;
      }
      const { displayName, repoName } = autofillFromIdea(idea);
      const report = await checkName({ displayName, repoName, owner, ideaKey: key, forumUser: forumOf(who)?.username ?? '' }, freshDepsFor(who.user.id));
      const line = (c) => ({ text: msg('{label} : {message}', c), link: c.link });
      results.push({
        key,
        name: displayName,
        conflicts: report.checks.filter((c) => c.ok === false).map(line),
        warnings: [
          ...report.checks.filter((c) => c.warn).flatMap((c) => [line(c), ...(c.notes ?? [])]),
          // Cited in the community topic without being claimed: to read.
          ...report.checks.filter((c) => !c.warn && c.ok === true && c.notes?.length).flatMap((c) => [{ text: msg('{label} : {message}', c) }, ...c.notes]),
        ],
      });
    }
    return results;
  });

  router.post('/api/batches', async ({ body, auth: who }) => {
    const keys = [...new Set((Array.isArray(body?.ideaKeys) ? body.ideaKeys : []).map(String))];
    if (keys.length < 2 || keys.length > BATCH_MAX) throw new ApiError(400, msg('Choisissez de 2 à {max} idées.', { max: BATCH_MAX }));
    const simulate = config.dryRun || body?.simulate === true;
    const startAt = parseStartAt(body?.startAt);
    // The batch checkbox (default: the Réglages mode) decides the « Je prends » before the launches.
    const announceWanted = body?.announce === undefined ? forumAuto() : body.announce !== false;
    const actions = { claude: body?.claude !== false, forum: true };

    // Everything is checked first: nothing is created if one idea is not ready.
    const prepared = [];
    let announce;
    const batch = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      launchedBy: { id: who.user.id, username: who.user.username, virtual: Boolean(who.virtual) },
      virtual: Boolean(who.virtual),
      simulate,
      announce: false,
      // scheduled: the launches wait for `startAt`; running; done; cancelled (before its time).
      status: startAt ? 'scheduled' : 'running',
      ...(startAt ? { startAt } : {}),
      ids: [],
      forum: null,
    };
    try {
      const repos = new Set();
      for (const key of keys) {
        const idea = await findIdea(key, { fresh: true });
        if (!idea) throw new ApiError(404, msg('Idée introuvable dans le tracker : {key}.', { key }));
        if (idea.bucket !== 'free') throw new ApiError(409, msg('« {name} » n’est plus libre ({status}).', { name: idea.name, status: idea.status }));
        const request = validateLaunch({ ...autofillFromIdea(idea, githubLang()), simulate, actions });
        const repo = request.repoName.toLowerCase();
        if (repos.has(repo)) throw new ApiError(409, msg('Deux idées donnent le même dépôt ({repo}) : lancez-les séparément.', { repo }));
        repos.add(repo);
        prepared.push(await prepareLaunch(request, who));
      }
      announce = willAnnounce(prepared, { force: announceWanted });
      batch.announce = announce;
      if (announce) await checkBeforeAnnounce(prepared, who);
      for (const fields of prepared) batch.ids.push((await runner.create({ ...fields, batchId: batch.id })).id);
    } finally {
      release(prepared);
    }
    if (announce) batch.forum = await announceReserve(batch.ids, who);
    await db.update((s) => {
      s.batches = [...(s.batches ?? []), batch].slice(-50);
    });
    if (startAt) watchSchedule();
    else runBatch(batch.id).catch((err) => log.error(msg('Lot {id} interrompu', { id: batch.id }), { error: err.message }));
    return batchView(findBatch(batch.id));
  });

  const scheduledBatch = (id) => {
    const batch = findBatch(id);
    if (batch.status !== 'scheduled') throw new ApiError(409, msg('Ce lot n’est pas (ou plus) programmé.'));
    return batch;
  };
  // « Lancer maintenant »: a planned batch starts without waiting for its time.
  router.post('/api/batches/:id/start', async ({ params }) => {
    const batch = scheduledBatch(params.id);
    refuseInDryRun(batch);
    await patchBatch(batch.id, { startAt: new Date().toISOString() });
    await startDueBatches();
    return batchView(findBatch(batch.id));
  });
  // « Annuler »: nothing was created on GitHub yet; its launches are forgotten. A « Je prends »
  // already posted on the forum stays there (to edit by hand).
  router.post('/api/batches/:id/cancel', async ({ params }) => {
    const batch = scheduledBatch(params.id);
    await db.update((s) => {
      const target = (s.batches ?? []).find((b) => b.id === batch.id);
      if (!target || target.status !== 'scheduled') throw new ApiError(409, msg('Ce lot n’est plus programmé.'));
      const mine = new Set(target.ids);
      s.integrations = s.integrations.filter((i) => !(mine.has(i.id) && neverStarted(i)));
      s.reservations = s.reservations.filter((r) => !mine.has(r.integrationId));
      Object.assign(target, { status: 'cancelled', finishedAt: new Date().toISOString() });
    });
    return batchView(findBatch(batch.id));
  });

  router.get('/api/batches', () => (db.read().batches ?? []).slice(-10).reverse().map(batchView));
  router.get('/api/batches/:id', ({ params }) => batchView(findBatch(params.id)));

  // --- reminder: « Security alerts » to turn on by hand (Watch → Custom), no API for it ---
  // Imported repositories existed before: their Watch is already set by their owner.
  const needsWatchReminder = (i) => !i.simulate && i.repoCreated && !i.watchManual && !i.imported;
  router.get('/api/watch-reminders', () =>
    db
      .read()
      .integrations.filter(needsWatchReminder)
      .map((i) => ({ id: i.id, displayName: i.displayName, repo: `${i.owner}/${i.repoName}`, url: `https://github.com/${i.owner}/${i.repoName}`, createdAt: i.createdAt })),
  );
  router.post('/api/watch-reminders/done', async ({ body }) => {
    const all = body?.all === true;
    const ids = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    if (!all && !ids.length) throw new ApiError(400, msg('Aucun dépôt choisi.'));
    let count = 0;
    await db.update((s) => {
      for (const integ of s.integrations) {
        if (needsWatchReminder(integ) && (all || ids.includes(integ.id))) {
          integ.watchManual = { doneAt: new Date().toISOString() };
          count += 1;
        }
      }
    });
    return { count };
  });

  router.get('/api/launches/:id', ({ params }) => runner.view(runner.find(params.id)));

  router.get('/api/launches/:id/events', ({ req, res, params }) => {
    const integ = runner.view(runner.find(params.id));
    hub.open(req, res, channelOf(params.id), [{ event: 'launch', data: integ }], { allowed: () => Boolean(auth.authenticate(req, { touch: false })) });
  });

  router.post('/api/launches/:id/steps/:step/retry', ({ params }) => {
    refuseInDryRun(runner.find(params.id));
    runner.retry(params.id, params.step);
    return runner.view(runner.find(params.id));
  });

  Object.assign(app, { postAnnouncement, resumeBatches, startDueBatches });
}
