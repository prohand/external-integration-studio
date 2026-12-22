// -----------------------------------------------------------------------------
// Automatic end of development, and removal of an integration.
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { AutoPilot, MAX_FIX_REQUESTS } from '../live/autopilot.js';
import { featuresPending } from '../live/features.js';
import { DEFAULT_SETTINGS } from '../settings.js';
import { registerAuthRoutes } from '../auth/routes.js';
import { msg } from '../i18n.js';
import { ApiError } from '../web.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installAutopilot(app) {
  const { FOLLOW_EVERY_MS, alertOutcome, auth, config, db, featuresCache, finishFeaturesOf, forgetGithub, ghFor, githubToken, importCache, openClaudePr, postClaudeMessage, publisher, repoGone, router, runner, startPublication, threadsCache } = app;

  // --- automatic end of development (Réglages → « Fin du développement ») ---
  const autopilot = new AutoPilot({
    db,
    // Conditional GETs: a pass over unchanged repositories costs (almost) nothing.
    ghFor: (integ) => ghFor(integ.launchedBy?.id),
    mode: () => (config.dryRun ? 'off' : (db.state.settings?.autoPublish ?? DEFAULT_SETTINGS.autoPublish)),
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
        return finishFeaturesOf(integ, { merge: autopilot.mode() === 'merge' });
      },
    },
    // « ci-failed » is also said while Claude fixes it: an alert only once the app has given up.
    onOutcome: (integ, outcome) => {
      const asks = db.state.integrations.find((i) => i.id === integ.id)?.autopilot?.fixAsks ?? 0;
      return alertOutcome(integ, outcome === 'ci-failed' && asks < MAX_FIX_REQUESTS ? '' : outcome);
    },
    featuresEligible: (integ) =>
      Boolean(integ.release) && featuresPending(integ) && !runner.active.has(integ.id) && !publisher.active.has(integ.id),
    // Launched here: always the target account's. Imported: only when it is under the
    // target account (an account not known yet, without a call to GitHub: not merged).
    ownRepo: async (integ) => {
      if (!integ.imported) return true;
      const owner = await app.resolveOwner(integ.launchedBy?.id, { known: true });
      return Boolean(owner) && String(owner).toLowerCase() === String(integ.owner).toLowerCase();
    },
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
