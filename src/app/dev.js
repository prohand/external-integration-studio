// -----------------------------------------------------------------------------
// Live development follow-up (« Développement » tab).
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { devChannel } from '../live/monitor.js';
import { inLang, msg, translate } from '../i18n.js';
import { ApiError } from '../web.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installDev(app) {
  const { auth, config, db, ghFor, hub, monitor, postClaudeMessage, realInteg, resolveOwner, router, runner } = app;
  // Language of the texts written on GitHub (Réglages), read when the text is written.
  const githubLang = () => (db.state.settings?.githubLang === 'en' ? 'en' : 'fr');

  /**
   * Does the repository belong to the target account? Launched here: always. Imported: true when
   * it is under that account, false under another one (nothing automatic there: its owner
   * decides), null when the account is not known yet. No call to GitHub.
   */
  async function ownRepo(integ) {
    if (!integ.imported) return true;
    const owner = await resolveOwner(integ.launchedBy?.id, { known: true });
    return owner ? String(owner).toLowerCase() === String(integ.owner).toLowerCase() : null;
  }
  // The page: no automatic end to choose there.
  monitor.extra = async (integ) => ({ autoPublishBlocked: (await ownRepo(integ)) === false });

  // --- live development follow-up ---
  router.get('/api/launches/:id/dev', ({ params }) => monitor.latest(runner.find(params.id).id));

  router.get('/api/launches/:id/dev/events', ({ req, res, params }) => {
    const id = runner.find(params.id).id;
    const last = monitor.last.get(id)?.snap;
    hub.open(req, res, devChannel(id), last ? [{ event: 'dev', data: last }] : [], { allowed: () => Boolean(auth.authenticate(req, { touch: false })) });
  });

  // The person's own text: sent as typed, whatever the language of the settings.
  router.post('/api/launches/:id/dev/message', ({ params, body }) =>
    postClaudeMessage(realInteg(params.id), body?.text),
  );

  // "Relancer Claude": a message adapted to what went wrong.
  router.post('/api/launches/:id/dev/retry', async ({ params }) => {
    const integ = realInteg(params.id);
    // Read now: the last snapshot can be days old (page closed since).
    const snap = await monitor.poll(integ.id);
    const tests = snap?.alerts?.find((a) => a.kind === 'tests');
    const lang = githubLang();
    const text = tests
      ? inLang(lang, 'La CI échoue sur ta branche ({url}) : {message} Corrige le problème, relance npm test, npm run lint et npm run format:check, puis pousse.', {
          url: tests.url,
          message: translate(lang, tests.message), // the alert of the follow-up page (French text of the server)
        })
      : inLang(lang, 'Reprends le travail là où tu t’es arrêté (la dernière exécution s’est arrêtée avant la fin).');
    // On the open pull request when there is one: Claude goes on with its branch (on the issue,
    // it would start a new one).
    const sent = await postClaudeMessage(integ, text, snap?.pr?.state === 'open' ? { on: snap.pr.number } : undefined);
    // « Claude arrêté » in « Mes intégrations » goes away at once (not at the next pass of the automatic end).
    if (!sent.simulated) {
      const at = new Date().toISOString();
      await db.update((state) => {
        const target = state.integrations.find((i) => i.id === integ.id);
        if (target?.autopilot?.last?.outcome === 'claude-stopped') target.autopilot.last = { at, outcome: 'claude-resume-sent' };
        if (target?.featuresFinish?.last?.outcome === 'claude-stopped') {
          target.featuresFinish.last = { at, outcome: 'claude-resumed', text: msg('Claude relancé à la main : en attente de sa nouvelle exécution.') };
        }
      });
    }
    return sent;
  });

  // Opens the pull request of Claude's branch with the user's token (its CI then runs).
  router.post('/api/launches/:id/dev/pr', async ({ params }) => {
    const integ = realInteg(params.id, { needIssue: false });
    const snap = await monitor.poll(integ.id);
    if (!snap?.branch) throw new ApiError(409, msg('Aucune branche de travail trouvée.'));
    if (snap.pr && snap.pr.state === 'open') return { url: snap.pr.url, number: snap.pr.number, existing: true };
    if (config.dryRun) return { simulated: true };
    return openClaudePr(integ, snap);
  });

  /** Pull request of Claude's branch, opened with the launcher's token (its CI then runs). */
  async function openClaudePr(integ, snap, title = null) {
    title ??= integ.release
      ? inLang(githubLang(), '{name} : travail de Claude ({branch})', { name: integ.displayName, branch: snap.branch })
      : inLang(githubLang(), '{name} : première version', { name: integ.displayName });
    const { data } = await ghFor(integ.launchedBy?.id).post(`/repos/${integ.owner}/${integ.repoName}/pulls`, {
      title,
      head: snap.branch,
      base: integ.defaultBranch || 'main',
      body: `${integ.issueNumber ? `Closes #${integ.issueNumber}\n\n` : ''}${inLang(githubLang(), 'Pull request ouverte par External Integration Studio.')}`,
    });
    monitor.soon(integ.id, 1000);
    return { url: data.html_url, number: data.number };
  }

  Object.assign(app, { openClaudePr, ownRepo });
}
