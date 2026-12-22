// -----------------------------------------------------------------------------
// Forum account of each person and announcements written by hand.
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { log, registerSecret } from '../log.js';
import { currentUser, finishUserApiKey, revokeUserApiKey, startUserApiKey } from '../sources/forum.js';
import { releaseBatchMessage, reserveBatchMessage } from '../launch/texts.js';
import { ApiError } from '../web.js';
import { msg } from '../i18n.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installForum(app) {
  const { auth, config, db, forumTopicUrl, router } = app;
  // Defined by a part installed later: looked up when called.
  const postAnnouncement = (...args) => app.postAnnouncement(...args);

  // --- forum account (Discourse User API Key, copy/paste: no callback URL) ---
  // PERSONAL: each person connects their own forum account (Mon compte), and
  // the "Je prends" messages they post are in their name. Accounts turned off
  // (NO_PASSWORD): one forum account for the instance, as before.
  const forumOf = (who) => {
    if (!who.virtual) return auth.findUser(who.user.id)?.forum ?? null;
    const sec = db.state.secrets ?? {};
    return sec.forumUserApiKey
      ? { key: sec.forumUserApiKey, clientId: sec.forumClientId, username: db.state.settings?.forumUsername ?? '' }
      : null;
  };
  const forumPendingOf = (who) =>
    who.virtual ? (db.state.secrets?.forumPending ?? null) : (auth.findUser(who.user.id)?.forumPending ?? null);
  const forumView = (who) => ({
    topicUrl: forumTopicUrl(),
    connected: Boolean(forumOf(who)),
    username: forumOf(who)?.username ?? '',
    pending: Boolean(forumPendingOf(who)),
  });

  /** forum / pending: an object to set, null to clear, undefined to keep. */
  async function saveForum(who, { forum, pending }) {
    if (!who.virtual) {
      await auth.updateUser(who.user.id, (u) => {
        if (forum !== undefined) {
          if (forum) u.forum = forum;
          else delete u.forum;
        }
        if (pending !== undefined) {
          if (pending) u.forumPending = pending;
          else delete u.forumPending;
        }
      });
      return;
    }
    await db.update((s) => {
      if (forum !== undefined) {
        if (forum) {
          s.secrets.forumUserApiKey = forum.key;
          s.secrets.forumClientId = forum.clientId;
          s.settings.forumUsername = forum.username;
        } else {
          delete s.secrets.forumUserApiKey;
          delete s.secrets.forumClientId;
          s.settings.forumUsername = '';
        }
      }
      if (pending !== undefined) {
        if (pending) s.secrets.forumPending = pending;
        else delete s.secrets.forumPending;
      }
    });
  }

  router.get('/api/forum/account', ({ auth: who }) => forumView(who));

  router.post('/api/forum/connect', async ({ auth: who }) => {
    const { pending, url } = startUserApiKey(config);
    await saveForum(who, { pending });
    return { url };
  });

  router.post('/api/forum/complete', async ({ body, auth: who, client }) => {
    const pending = forumPendingOf(who);
    if (!pending) throw new ApiError(409, msg('Aucune connexion en cours : cliquez d’abord sur « Ouvrir le forum ».'));
    let key;
    try {
      key = finishUserApiKey(pending, body?.payload);
    } catch (err) {
      throw new ApiError(400, err.message);
    }
    registerSecret(key);
    const username = await currentUser(config, { key, clientId: pending.clientId });
    await saveForum(who, { forum: { key, clientId: pending.clientId, username: username ?? '' }, pending: null });
    if (!who.virtual) auth.audit(msg('Compte du forum connecté ({username})', { username: username ?? '?' }), { actor: who.user.username, ip: client.ip });
    return forumView(who);
  });

  router.post('/api/forum/disconnect', async ({ auth: who, client }) => {
    const forum = forumOf(who);
    if (forum) {
      await revokeUserApiKey(config, { key: forum.key, clientId: forum.clientId }).catch((err) =>
        log.warn(msg('Révocation de la clé du forum impossible : {error}', { error: err.message })),
      );
    }
    await saveForum(who, { forum: null, pending: null });
    if (!who.virtual) auth.audit(msg('Compte du forum déconnecté'), { actor: who.user.username, ip: client.ip });
    return forumView(who);
  });

  // --- batched announcements in the community topic ---
  let lastAnnouncement = Promise.resolve();
  /** One announcement at a time: each one sees what the one before it has announced. */
  function announceInTurn(fn) {
    const run = lastAnnouncement.then(fn);
    lastAnnouncement = run.catch(() => {});
    return run;
  }

  // "reserve": "Je prends :" after a launch; "release": "sorties" after a publication.
  const BATCHES = {
    reserve: {
      pending: (state) => state.integrations.filter((i) => !i.simulate && i.forum?.queuedAt && !i.forum?.announced),
      message: reserveBatchMessage,
      mark: (integ, post) => {
        integ.forum = { ...integ.forum, announced: post };
        integ.links = { ...integ.links, forum: post.url };
      },
    },
    release: {
      pending: (state) =>
        state.integrations.filter(
          (i) =>
            !i.simulate &&
            i.release &&
            i.forum?.releaseQueuedAt &&
            !(i.forum.releaseQueuedAt < i.release.at) && // queued by an older version: this one is not fully published (yet)
            i.forum?.released?.version !== i.release.version,
        ),
      message: releaseBatchMessage,
      mark: (integ, post) => {
        integ.forum = { ...integ.forum, released: { ...post, version: integ.release.version } };
      },
    },
  };

  router.get('/api/forum/batch', ({ auth: who }) => {
    const state = db.read();
    const out = {
      topicUrl: forumTopicUrl(),
      connected: Boolean(forumOf(who)),
      forumUsername: forumOf(who)?.username ?? '',
      dryRun: config.dryRun,
    };
    // Automatic mode: the releases of a batch are posted by the app once the whole batch is out.
    out.auto = app.forumAuto();
    for (const [kind, batch] of Object.entries(BATCHES)) {
      const pending = batch.pending(state).map((i) => ({ integ: i, waiting: kind === 'release' ? app.waitingBatch(state, i) : null }));
      const ready = pending.filter((p) => !p.waiting).map((p) => p.integ);
      const all = pending.map((p) => p.integ);
      out[kind] = {
        pending: pending.map(({ integ: i, waiting }) => ({ id: i.id, displayName: i.displayName, repo: `${i.owner}/${i.repoName}`, waiting })),
        // The message of what can be announced now; of everything when all of it waits (« Poster quand même »).
        message: ready.length ? batch.message(ready) : all.length ? batch.message(all) : '',
      };
    }
    return out;
  });

  router.post('/api/forum/batch', async ({ body, auth: who }) => {
    const kind = body?.kind ?? 'reserve';
    const batch = BATCHES[kind];
    if (!batch) throw new ApiError(400, msg('Type de message inconnu.'));
    const state = db.read();
    const ids = Array.isArray(body?.ids) ? body.ids : [];
    const chosen = batch.pending(state).filter((i) => ids.includes(i.id));
    if (!chosen.length) throw new ApiError(400, msg('Aucune intégration à annoncer.'));
    const raw = String(body?.raw ?? '').trim();
    if (raw.length < 10 || raw.length > 20_000) throw new ApiError(400, msg('Message vide ou trop long.'));
    return announceInTurn(() => {
      // Announced while this one waited (two clicks, or the automatic message).
      const now = batch.pending(db.read()).filter((i) => ids.includes(i.id));
      if (now.length < chosen.length) throw new ApiError(409, msg('Déjà annoncée entre-temps (une au moins de ces intégrations) : rechargez la page.'));
      return postAnnouncement(who, kind, now, raw);
    });
  });

  Object.assign(app, { BATCHES, announceInTurn, forumOf });
}
