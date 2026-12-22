// -----------------------------------------------------------------------------
// Forum announcements in automatic mode, and updates announced in batch.
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { randomUUID } from 'node:crypto';
import { log } from '../log.js';
import { checkName } from '../launch/checks.js';
import { releaseBatchMessage, reserveBatchMessage } from '../launch/texts.js';
import { DEFAULT_SETTINGS } from '../settings.js';
import { ApiError } from '../web.js';
import { msg } from '../i18n.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installAnnounce(app) {
  const { BATCHES, announceInTurn, auth, config, db, freshDepsFor, forumOf, publisher } = app;
  // Defined by a part installed later: looked up when called.
  const postAnnouncement = (...args) => app.postAnnouncement(...args);

  // --- forum announcements, automatic mode (Réglages → Forum) -----------------------------
  const forumAuto = () => (db.state.settings?.forumAnnounce ?? DEFAULT_SETTINGS.forumAnnounce) === 'auto';
  const whoLaunched = (launchedBy) => ({
    virtual: launchedBy?.virtual ?? auth.disabled,
    user: { id: launchedBy?.id, username: launchedBy?.username },
  });

  /** « Je prends » before the launches: automatic mode, real launches with the forum option. */
  const willAnnounce = (fieldsList, { force } = {}) =>
    (force ?? forumAuto()) && fieldsList.some((f) => !f.simulate && f.actions?.forum !== false);

  /** The names are checked first: never announce an integration that is already taken. */
  async function checkBeforeAnnounce(fieldsList, who) {
    const problems = [];
    for (const f of fieldsList) {
      const report = await checkName(
        { displayName: f.displayName, repoName: f.repoName, owner: f.owner, ideaKey: f.ideaKey, forumUser: forumOf(who)?.username ?? '' },
        freshDepsFor(who.user.id),
      );
      const taken = report.checks.filter((c) => c.ok === false);
      if (taken.length) problems.push(msg('{label} : {message}', { label: f.displayName, message: taken.map((c) => `${c.label} (${c.message})`).join(' ; ') }));
    }
    if (problems.length) throw new ApiError(409, msg('Nom déjà pris, rien n’a été lancé ni annoncé. {problems}', { problems: problems.join(' — ') }));
  }

  /** Posts one « Je prends : » for these launches (before they run). */
  const announceReserve = (ids, who) => announceInTurn(() => reserveNow(ids, who));
  async function reserveNow(ids, who) {
    const chosen = db.read().integrations.filter((i) => ids.includes(i.id) && !i.simulate && i.actions?.forum !== false);
    if (!chosen.length) return { status: 'nothing', message: msg('Rien à annoncer.') };
    if (!forumOf(who)) {
      return { status: 'pending', message: msg('Compte du forum non connecté : le message « Je prends » est à poster depuis « Mes intégrations ».') };
    }
    try {
      const post = await postAnnouncement(who, 'reserve', chosen, reserveBatchMessage(chosen));
      return { status: 'posted', count: chosen.length, ...post };
    } catch (err) {
      return { status: 'error', message: msg('Message du forum non posté : {error} (à poster depuis « Mes intégrations »).', { error: err.message }) };
    }
  }

  /**
   * « sorties » after a publication (automatic mode): the published integrations of
   * this person not announced yet, in one message. A batch waits until all its
   * launched integrations are published.
   */
  const announceReleases = (integId) => announceInTurn(() => releasesNow(integId));
  async function releasesNow(integId) {
    if (!forumAuto() || config.dryRun) return null;
    const state = db.read();
    const integ = state.integrations.find((i) => i.id === integId);
    if (!integ?.release) return null;
    const ready = BATCHES.release.pending(state).filter((i) => i.launchedBy?.id === integ.launchedBy?.id && !waitingBatch(state, i));
    if (!ready.length) return null;
    const who = whoLaunched(integ.launchedBy);
    if (!forumOf(who)) {
      log.warn(msg('Annonce « sorties » : compte du forum non connecté, à poster depuis « Mes intégrations ».'));
      return null;
    }
    try {
      return await postAnnouncement(who, 'release', ready, releaseBatchMessage(ready));
    } catch (err) {
      log.warn(msg('Annonce « sorties » non postée : {error}', { error: err.message }));
      return null;
    }
  }
  // --- updates asked in batch: announced together once every one of them is out (or given up) ---
  const UPDATE_BATCH_MAX_WAIT_MS = 3 * 24 * 3600_000;
  const GIVEN_UP = ['claude-stopped', 'publish-error', 'not-asked', 'conflict'];

  function updateMemberSettled(m, batch) {
    if (m.release?.at && m.release.at > batch.at) return true; // new version out
    if (!m.featuresQueued && !m.featuresRequest) return true; // nothing asked
    if (m.featuresQueueError) return true; // request not sent
    const last = m.featuresFinish?.last;
    if (last && GIVEN_UP.includes(last.outcome)) return true;
    // Claude finished without pushing anything, an hour after the request.
    if (last?.outcome === 'nothing' && m.featuresRequest && Date.now() - new Date(m.featuresRequest.at).getTime() > 3600_000) return true;
    if (publisher.summary(m).status === 'error' && !publisher.active.has(m.id) && String(m.publishAttempt?.startedAt ?? '') > batch.at) return true;
    return false;
  }

  function updateBatchSettled(state, batch) {
    if (Date.now() - new Date(batch.at).getTime() > UPDATE_BATCH_MAX_WAIT_MS) return true;
    return state.integrations.filter((m) => batch.ids.includes(m.id)).every((m) => updateMemberSettled(m, batch));
  }

  /**
   * A release whose batch is not out yet: one forum message for the whole batch, so
   * it waits. { done, total } (members out / members), or null when it can be announced.
   */
  function waitingBatch(state, integ) {
    // Updates asked together (« Demander à Claude » / « Terminer » in batch).
    const updates = integ.updateBatchId ? (state.updateBatches ?? []).find((b) => b.id === integ.updateBatchId) : null;
    if (updates && !updates.done && !updateBatchSettled(state, updates)) {
      const members = state.integrations.filter((m) => updates.ids.includes(m.id));
      return { done: members.filter((m) => updateMemberSettled(m, updates)).length, total: members.length };
    }
    // Launched together: announced once every launched one is published.
    if (!integ.batchId) return null;
    const batch = (state.batches ?? []).find((b) => b.id === integ.batchId);
    const members = state.integrations.filter((m) => batch?.ids.includes(m.id) && !m.simulate && m.repoCreated);
    const done = members.filter((m) => m.release && m.forum?.releaseQueuedAt).length;
    return done < members.length ? { done, total: members.length } : null;
  }

  /** Several integrations updated together: one forum message for all of them. */
  async function groupUpdates(ids) {
    if (ids.length < 2) return null;
    const state = db.read();
    const current = state.integrations.filter((i) => ids.includes(i.id)).map((i) => i.updateBatchId);
    const same = current[0] && current.every((b) => b === current[0]) && (state.updateBatches ?? []).find((b) => b.id === current[0] && !b.done);
    if (same && same.ids.length === ids.length) return same.id;
    const batch = { id: randomUUID(), ids: [...ids], at: new Date().toISOString() };
    await db.update((st) => {
      st.updateBatches = [...(st.updateBatches ?? []), batch].slice(-50);
      for (const integ of st.integrations.filter((i) => ids.includes(i.id))) integ.updateBatchId = batch.id;
    });
    return batch.id;
  }

  /** Settled update batches: their message posted (automatic mode), then closed. */
  async function announceUpdateBatches() {
    for (const batch of (db.read().updateBatches ?? []).filter((b) => !b.done)) {
      const state = db.read();
      if (!updateBatchSettled(state, batch)) continue;
      const pending = BATCHES.release.pending(state).filter((i) => batch.ids.includes(i.id));
      // One message per person: someone without a forum account does not hold back the others.
      const launchers = new Map(pending.map((i) => [i.launchedBy?.id, i.id]));
      if (forumAuto() && !config.dryRun) for (const id of launchers.values()) await announceReleases(id);
      const left = BATCHES.release.pending(db.read()).filter((i) => batch.ids.includes(i.id));
      // Closed once announced; in manual mode the message is posted from « Mes intégrations ».
      if (!left.length || !forumAuto()) {
        await db.update((st) => {
          const target = (st.updateBatches ?? []).find((b) => b.id === batch.id);
          if (target) target.done = new Date().toISOString();
        });
      }
    }
  }

  const publishThenAnnounce = (promise, id) =>
    promise
      .then(() => {
        app.notifyPublished(id).catch(() => {}); // « publiée », on the devices subscribed
        return announceReleases(id);
      })
      .catch((err) => log.warn(msg('Annonce « sorties » : {error}', { error: err.message })));

  /** Every check of a launch, without writing anything: the fields of the new launch. */

  Object.assign(app, { waitingBatch, announceReserve, announceUpdateBatches, checkBeforeAnnounce, forumAuto, groupUpdates, publishThenAnnounce, willAnnounce });
}
