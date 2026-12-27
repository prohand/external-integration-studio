// -----------------------------------------------------------------------------
// Automatic end of development, and removal of an integration.
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { AutoPilot, MAX_FIX_REQUESTS } from '../live/autopilot.js';
import { featuresPending } from '../live/features.js';
import { AUTO_PUBLISH_MODES, autoPublishMode } from '../settings.js';
import { registerAuthRoutes } from '../auth/routes.js';
import { msg } from '../i18n.js';
import { ApiError } from '../web.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installAutopilot(app) {
  const { FOLLOW_EVERY_MS, alertOutcome, auth, config, db, featuresCache, finishFeaturesOf, forgetGithub, ghFor, githubToken, importCache, openClaudePr, ownRepo, patchInteg, postClaudeMessage, publisher, realInteg, repoGone, resolveOwner, router, runner, startPublication, threadsCache } = app;

  // --- automatic end of development (Réglages → « Fin du développement ») ---
  const autopilot = new AutoPilot({
    db,
    // Conditional GETs: a pass over unchanged repositories costs (almost) nothing.
    ghFor: (integ) => ghFor(integ.launchedBy?.id),
    mode: (integ) => (config.dryRun ? 'off' : autoPublishMode(db.state.settings, integ)),
    eligible: (integ) =>
      !integ.release &&
      Boolean(integ.issueNumber) &&
      !runner.active.has(integ.id) &&
      !publisher.active.has(integ.id) &&
      ['done', 'warning'].includes(runner.summary(integ).status),
    actions: {
      openPr: openClaudePr,
      askClaude: (integ, text, opts) => postClaudeMessage(integ, text, opts),
      cleanBranches: (integ) => app.cleanClaudeBranches(integ),
      startPublication,
      // Same pace as the follow-up after « Terminer » (4 to 7 calls each time): not every 5 minutes.
      finishFeatures: (integ) => {
        const lastAt = integ.featuresFinish?.last?.at ? new Date(integ.featuresFinish.last.at).getTime() : 0;
        if (Date.now() - lastAt < FOLLOW_EVERY_MS) return null;
        return finishFeaturesOf(integ, { merge: autopilot.mode(integ) === 'merge' });
      },
    },
    // « ci-failed » is also said while Claude fixes it: an alert only once the app has given up.
    onOutcome: (integ, outcome) => {
      const { fixAsks = 0, fixOver } = db.state.integrations.find((i) => i.id === integ.id)?.autopilot ?? {};
      return alertOutcome(integ, outcome === 'ci-failed' && !fixOver && fixAsks < MAX_FIX_REQUESTS ? '' : outcome);
    },
    featuresEligible: (integ) =>
      Boolean(integ.release) && featuresPending(integ) && !runner.active.has(integ.id) && !publisher.active.has(integ.id),
    busy: (integ) => runner.active.has(integ.id) || publisher.active.has(integ.id),
    ownRepo,
  });

  // « Fin du développement » of one integration: { mode: 'merge' | 'publish' | 'off', or null: the one of Réglages }.
  router.put('/api/launches/:id/auto-publish', async ({ params, body }) => {
    const integ = realInteg(params.id, { needIssue: false });
    const mode = body?.mode;
    if (mode !== null && !AUTO_PUBLISH_MODES.includes(mode)) throw new ApiError(400, msg('Fin du développement : valeur inconnue.'));
    if (integ.imported && ['merge', 'publish'].includes(mode)) {
      // Asked to GitHub when not known yet.
      const owner = await resolveOwner(integ.launchedBy?.id, { strict: true });
      if (owner && String(owner).toLowerCase() !== String(integ.owner).toLowerCase()) {
        throw new ApiError(409, msg('Dépôt d’un autre compte ({owner}) : rien n’y est fusionné ni publié automatiquement. « Terminer » et « Publier » restent possibles.', { owner: integ.owner }));
      }
    }
    await patchInteg(integ.id, (target) => {
      if (mode) target.autoPublish = mode;
      else delete target.autoPublish;
      // What the last pass said it would do no longer holds.
      if ((integ.autoPublish ?? null) !== mode && target.autopilot) delete target.autopilot.last;
    });
    return { autoPublish: mode };
  });

  // « Oublier » / « Retirer de la liste »: nothing is done on GitHub. A repository
  // still there is remembered as removed: the import no longer checks it (a
  // duplicate does not come back by mistake), an explicit import takes it back.
  router.delete('/api/launches/:id', async ({ params, auth: who }) => {
    const integ = runner.find(params.id);
    if (runner.active.has(integ.id)) throw new ApiError(409, msg('Lancement en cours : attendez la fin.'));
    if (publisher.active.has(integ.id)) throw new ApiError(409, msg('Publication en cours : attendez la fin.'));
    const real = !integ.simulate && integ.repoCreated;
    // GitHub out of reach (limit…): taken as still there, remembered as removed (harmless).
    const kept = real && !(await repoGone(integ).catch(() => false));
    const full = `${integ.owner}/${integ.repoName}`;
    await db.update((state) => {
      // Again: something may have started while GitHub was asked.
      if (runner.active.has(integ.id)) throw new ApiError(409, msg('Lancement en cours : attendez la fin.'));
      if (publisher.active.has(integ.id)) throw new ApiError(409, msg('Publication en cours : attendez la fin.'));
      state.integrations = state.integrations.filter((i) => i.id !== integ.id);
      state.reservations = state.reservations.filter((r) => r.integrationId !== integ.id);
      if (kept) state.removedRepos = [...new Set([...(state.removedRepos ?? []), full.toLowerCase()])];
    });
    featuresCache.clear(`features:${integ.id}`);
    threadsCache.clear();
    importCache.clear();
    if (real && !who.virtual) {
      const action = kept
        ? msg('Intégration retirée de la liste (dépôt {repo} gardé sur GitHub)', { repo: full })
        : msg('Intégration oubliée (dépôt {repo} supprimé)', { repo: full });
      await auth.audit(action, {
        actor: who.user.username,
      });
    }
    return { ok: true, kept };
  });

  registerAuthRoutes(router, {
    auth,
    config,
    hasSharedClaudeToken: () => Boolean(app.instanceClaudeToken()),
    hasSharedGithubToken: () => Boolean(githubToken()),
    onGithubChange: forgetGithub,
  });

  Object.assign(app, { autopilot });
}
