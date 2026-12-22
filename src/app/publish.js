// -----------------------------------------------------------------------------
// Publication (« Publier ») and Claude options applied to launched repositories.
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { updateClaudeArgs } from '../launch/texts.js';
import { loadRepoSettings } from '../settings.js';
import { ApiError } from '../web.js';
import { inLang, inLangN, msg } from '../i18n.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installPublish(app) {
  const { config, db, ghFor, githubTokenFor, publishThenAnnounce, publisher, realInteg, router, runner } = app;

  // --- publication ("Publier") ---
  router.post('/api/launches/:id/publish', async ({ params }) => {
    await startPublication(realInteg(params.id, { needIssue: false }));
    return runner.view(runner.find(params.id));
  });

  /** Turns, model and effort of Claude for the repositories: Réglages, else config/repo-settings.json. */
  function claudeOptions() {
    const settings = db.state.settings ?? {};
    const repoSettings = loadRepoSettings();
    return {
      maxTurns: settings.claudeMaxTurns ?? repoSettings.claude?.max_turns ?? 100,
      claudeModel: settings.claudeModel || repoSettings.claude?.model || '',
      claudeEffort: settings.claudeEffort || repoSettings.claude?.effort || '',
    };
  }

  /** Turns on « Allow GitHub Actions to create and approve pull requests »; a result line, or null when already on. */
  async function allowActionsPrs(gh, repo) {
    try {
      const current = await gh.get(`/repos/${repo}/actions/permissions/workflow`);
      if (current?.can_approve_pull_request_reviews === true) return null;
      await gh.put(`/repos/${repo}/actions/permissions/workflow`, {
        default_workflow_permissions: current?.default_workflow_permissions ?? 'read',
        can_approve_pull_request_reviews: true,
      });
      return { repo, status: 'updated', message: msg('les Actions peuvent maintenant ouvrir les pull requests de Claude') };
    } catch (err) {
      return { repo, status: 'error', message: msg('pull requests de Claude toujours bloquées : {error}', { error: err.message }) };
    }
  }

  // Réglages → « Appliquer aux dépôts déjà lancés »: their claude.yml gets the current
  // turns, model and effort (one commit per repository, with the launcher's token).
  router.post(
    '/api/settings/claude/apply',
    async () => {
      if (config.dryRun) throw new ApiError(409, msg('Mode simulation (DRY_RUN) : rien n’est modifié sur GitHub.'));
      const options = claudeOptions();
      // Commit message in the language of the texts written on GitHub (Réglages).
      const lang = db.state.settings?.githubLang === 'en' ? 'en' : 'fr';
      const commitMessage = [
        inLangN(lang, options.maxTurns, 'chore(claude): {n} tour', 'chore(claude): {n} tours'),
        options.claudeModel ? inLang(lang, ', modèle {model}', { model: options.claudeModel }) : '',
        options.claudeEffort ? `, effort ${options.claudeEffort}` : '',
      ].join('');
      const path = '.github/workflows/claude.yml';
      const results = [];
      for (const integ of db.read().integrations.filter((i) => !i.simulate && i.repoCreated && i.claude)) {
        const repo = `${integ.owner}/${integ.repoName}`;
        const gh = ghFor(integ.launchedBy?.id);
        try {
          const branch = integ.defaultBranch || 'main';
          // Claude opens its pull requests itself: « Allow GitHub Actions to create and
          // approve pull requests » on (it was copied off from some reference repositories).
          const prs = await allowActionsPrs(gh, repo);
          if (prs) results.push(prs);
          const { status, data } = await gh.request(
            'GET',
            `/repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`,
            { allow: [404] },
          );
          if (status === 404) {
            results.push({ repo, status: 'skipped', message: msg('pas de claude.yml') });
            continue;
          }
          const current = Buffer.from(data.content ?? '', 'base64').toString('utf8');
          const next = updateClaudeArgs(current, { maxTurns: options.maxTurns, model: options.claudeModel, effort: options.claudeEffort });
          if (next === null) {
            results.push({ repo, status: 'skipped', message: msg('claude.yml modifié à la main (pas de --max-turns)') });
            continue;
          }
          if (next === current) {
            results.push({ repo, status: 'unchanged', message: msg('déjà à jour') });
            continue;
          }
          await gh.put(`/repos/${repo}/contents/${path}`, {
            message: commitMessage,
            content: Buffer.from(next).toString('base64'),
            sha: data.sha,
            branch,
          });
          await db.update((s) => {
            const target = s.integrations.find((i) => i.id === integ.id);
            if (target) Object.assign(target, options);
          });
          results.push({ repo, status: 'updated', message: msg('claude.yml mis à jour') });
        } catch (err) {
          results.push({ repo, status: 'error', message: err.message });
        }
      }
      return { options, results };
    },
    { role: 'admin' },
  );

  // Publications between their checks and their start: two clicks (or the button and the
  // automatic publication) at once start one publication, never reset a running one.
  const starting = new Set();

  /** « Publier » (button, or automatic once the pull request is merged). */
  async function startPublication(integ) {
    if (runner.active.has(integ.id)) throw new ApiError(409, msg('Le lancement est encore en cours.'));
    if (publisher.active.has(integ.id) || starting.has(integ.id)) throw new ApiError(409, msg('La publication est déjà en cours.'));
    starting.add(integ.id);
    try {
      await startPublicationChecked(integ);
    } finally {
      starting.delete(integ.id);
    }
  }

  async function startPublicationChecked(integ) {
    const launch = runner.summary(integ).status;
    if (!['done', 'warning'].includes(launch)) {
      throw new ApiError(409, msg('Le lancement doit être terminé avant de publier (voir les étapes en erreur).'));
    }
    if (!githubTokenFor(integ.launchedBy?.id)) throw new ApiError(400, msg('Aucun jeton GitHub réglé (Mon compte de la personne qui a lancé, ou Réglages).'));
    if (config.dryRun) throw new ApiError(409, msg('Mode simulation (DRY_RUN) : la publication est désactivée.'));
    // How the previous publication ended: a new version without any new commit is refused after a success only.
    const summary = publisher.summary(integ);
    // Stopped at the first step (nothing published, e.g. « rien de nouveau »): the state before it still counts.
    const stoppedFirst = summary.status === 'error' && summary.stepList.find((st) => st.status === 'error')?.id === 'pub-ready';
    const previous = integ.release ? (stoppedFirst ? integ.publishAttempt?.previous ?? null : summary.status) : null;
    await publisher.reset(integ.id, { publishAttempt: { startedAt: new Date().toISOString(), previous, knownRuns: integ.publishAttempt?.knownRuns ?? [] } });
    publishThenAnnounce(publisher.start(integ.id), integ.id);
  }

  router.post('/api/launches/:id/publish/:step/retry', ({ params }) => {
    if (config.dryRun) throw new ApiError(409, msg('Mode simulation (DRY_RUN) : la publication est désactivée.'));
    publishThenAnnounce(publisher.retry(params.id, params.step), params.id);
    return runner.view(runner.find(params.id));
  });

  Object.assign(app, { allowActionsPrs, claudeOptions, startPublication });
}
