// -----------------------------------------------------------------------------
// Automatic end of development (Réglages → « Fin du développement »):
//   - merge: when Claude has finished and pushed its branch, the pull request is
//     opened, its CI started; a failed CI is sent back to Claude (once per
//     commit, 3 times at most); a green CI merges the pull request;
//   - merge or publish: once the pull request is merged, the publication runs
//     (store check, release, topic…), then the « sorties » announcement;
//   - integration already published, « Demander à Claude » sent from « Mes
//     intégrations »: the same for Claude's new branch (pull request, CI, merge
//     in merge mode), then a new version is published;
//   - merge: Dependabot's pull requests whose checks are all green are merged too,
//     on every launched repository (published or not: an open pull request
//     would also stop the publication).
// Each integration follows its own mode when it has one (integ.autoPublish), else the
// one of Réglages. Nothing of this on a repository of another account imported « en
// collaboration »: its owner decides, or a person clicks (« Terminer », « Publier »).
// Checked every 5 minutes.
// -----------------------------------------------------------------------------

import { withSource } from '../github.js';
import { inLang, msg } from '../i18n.js';
import { log } from '../log.js';
import { MAX_FIX_REQUESTS, MAX_RESUMES, afterStop, claudeRunsOf, devSnapshot, ensureBranchCi, fixGivenUp, mergePull, mergeState, solveConflict } from './dev.js';
import { dependabotRepos } from './inbox.js';

export const AUTOPILOT_POLL_MS = 5 * 60_000;
// GitHub search: 30 calls a minute (its own quota, apart from the 5 000 an hour).
const SEARCH_DELAY_MS = 2_100;
export { MAX_FIX_REQUESTS, MAX_RESUMES };
const DEPENDABOT = 'dependabot[bot]';
const GREEN = ['success', 'skipped', 'neutral'];
// Notes of a pass (see saveNotes) written together: at its end, and this often in a long one.
const NOTES_SAVE_MS = 30_000;

const running = (runs) => Boolean(runs[0] && runs[0].status !== 'completed');

export class AutoPilot {
  /**
   * @param {object} o
   * @param {import('../db.js').Db} o.db
   * @param {(integ) => import('../github.js').GitHub} o.ghFor - client with the launcher's token
   * @param {(integ) => 'merge' | 'publish' | 'off'} o.mode - of this integration
   * @param {(integ) => boolean} o.eligible - launch finished, not publishing, not published
   * @param {(integ) => boolean} [o.featuresEligible] - published, « Demander à Claude » not yet released
   * @param {(integ) => boolean | null | Promise<boolean | null>} [o.ownRepo] - the repository belongs to
   *   the target account: true; imported from another account: false, nothing automatic there;
   *   not known yet: null, looked at again at the next pass
   * @param {(integ) => boolean} [o.busy] - a launch or a publication is running
   * @param {object} o.actions - { openPr(integ, snap), askClaude(integ, text, { on }), startPublication(integ),
   *   finishFeatures(integ), cleanBranches(integ) }
   */
  constructor({ db, ghFor, mode, eligible, actions, onOutcome, featuresEligible = () => false, ownRepo = () => true, busy = () => false, intervalMs = AUTOPILOT_POLL_MS, searchDelayMs = SEARCH_DELAY_MS }) {
    this.searchDelayMs = searchDelayMs;
    this.onOutcome = onOutcome; // (integ, outcome): after each check of an integration not published yet (alerts)
    this.db = db;
    this.ghFor = ghFor;
    this.mode = mode;
    this.eligible = eligible;
    this.featuresEligible = featuresEligible;
    this.ownRepo = ownRepo;
    this.busy = busy;
    this.actions = actions;
    this.intervalMs = intervalMs;
    this.memo = new Map(); // id -> memory of devSnapshot / ensureBranchCi
    this.running = null;
  }

  start(firstDelayMs = 90_000) {
    if (this.timer) return;
    this.first = setTimeout(() => this.checkAll(), firstDelayMs);
    this.first.unref?.();
    this.timer = setInterval(() => this.checkAll(), this.intervalMs);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
    clearTimeout(this.first);
    this.timer = null;
  }

  checkAll() {
    if (this.running) return this.running;
    this.running = withSource(msg('fin automatique'), async () => {
      const notes = new Map(); // id -> last pass, null: forget the last error, false: forget it whatever it says
      const list = [];
      for (const integ of this.db.state.integrations) {
        // Few GitHub calls left: wait for the reset (what a person clicks goes first).
        if (integ.simulate || !integ.repoCreated) continue;
        if (this.mode(integ) === 'off') {
          // By hand: « will be merged when green… » said by an earlier pass is not true any more.
          if (integ.autopilot?.last) notes.set(integ.id, false);
          continue;
        }
        if (!this.ghFor(integ).token || this.ghFor(integ).lowQuota?.()) continue;
        const own = await Promise.resolve(this.ownRepo(integ)).catch(() => null);
        if (own) list.push({ id: integ.id, owner: integ.owner, repoName: integ.repoName, launchedBy: integ.launchedBy, mode: this.mode(integ) });
        // « will be merged when green… » said before the repository was left to its owner.
        else if (own === false && integ.autopilot?.last) notes.set(integ.id, false);
      }
      const merging = list.filter((integ) => integ.mode === 'merge');
      const dependabot = merging.length ? await this.dependabotSearch(merging) : new Map();
      let saved = Date.now();
      for (const listed of list) {
        // A pass over many repositories lasts minutes: each one as it is now (published meanwhile
        // with « Publier »: not a second time), not as it was at the start.
        let integ = this.current(listed.id);
        if (!integ || this.mode(integ) === 'off') continue;
        try {
          // (« merge » chosen during the pass: at the next one, its owner was not searched.)
          if (listed.mode === 'merge' && this.mode(integ) === 'merge') {
            // Only the repositories where the search found a pull request of Dependabot
            // (every repository when the search failed).
            const found = dependabot.get(this.ghFor(integ));
            // (Launch or publication running: nothing is merged under it.)
            if (!this.busy(integ) && (!found || found.has(`${integ.owner}/${integ.repoName}`.toLowerCase()))) await this.mergeDependabot(integ);
            integ = this.current(listed.id);
            if (!integ) continue;
          }
          if (this.eligible(integ)) {
            const outcome = await this.check(integ);
            notes.set(integ.id, { at: new Date().toISOString(), outcome });
            await this.onOutcome?.(integ, outcome);
          }
          else {
            // Already published, « Demander à Claude » sent: pull request, merge, new version.
            if (this.featuresEligible(integ) && this.actions.finishFeatures) await this.actions.finishFeatures(integ);
            // A pass without error: an old error (GitHub rate limit…) is not true any more.
            // Without this, a published integration would show it for good (nothing else notes it).
            if (integ.autopilot?.last?.outcome === 'error') notes.set(integ.id, null);
          }
        } catch (err) {
          log.warn(msg('Fin du développement automatique ({repo}) : {error}', { repo: `${integ.owner}/${integ.repoName}`, error: err.message }));
          notes.set(listed.id, { at: new Date().toISOString(), outcome: 'error', message: err.message });
        }
        if (Date.now() - saved > NOTES_SAVE_MS) {
          await this.saveNotes(notes);
          saved = Date.now();
        }
      }
      await this.saveNotes(notes);
    }).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** The integration as it is now, or null when it was removed. */
  current(id) {
    return structuredClone(this.db.state.integrations.find((i) => i.id === id) ?? null);
  }

  /** One integration: returns what was done (for the logs and the tests). */
  async check(integ) {
    const mode = this.mode(integ);
    if (mode === 'off') return 'off';
    const gh = this.ghFor(integ);
    if (!this.memo.has(integ.id)) this.memo.set(integ.id, {});
    const memo = this.memo.get(integ.id);
    // Light check first: while Claude works, nothing to do (and its comments, jobs,
    // branch change all the time: the full read would cost 5 to 7 calls each pass).
    // The runs read here are given to the full read: not asked twice.
    const claudeRuns = await claudeRunsOf(gh, integ);
    if (mode === 'merge' && running(claudeRuns)) return 'claude-working';
    const snap = await devSnapshot(gh, integ, memo, { claudeRuns });
    const pilot = integ.autopilot ?? {};
    const repo = `${integ.owner}/${integ.repoName}`;

    // Merged: publish (once per pull request).
    if (snap.pr?.state === 'merged') {
      if (pilot.publishedFor === snap.pr.number) return 'already-published';
      await this.save(integ.id, { ...pilot, publishedFor: snap.pr.number });
      log.info(msg('{repo} : pull request #{number} fusionnée, publication automatique', { repo, number: snap.pr.number }));
      await this.actions.startPublication(integ);
      await this.actions.cleanBranches?.(integ);
      return 'publish';
    }
    if (mode !== 'merge') {
      // Claude does not open its pull request (opened with GITHUB_TOKEN, its CI would wait
      // for a maintainer's approval): opened here once Claude has finished.
      if (snap.claudeRun?.status === 'completed' && snap.claudeRun.conclusion === 'success' && !snap.pr && snap.branch && snap.commits?.length) {
        await this.actions.openPr(integ, snap);
        log.info(msg('{repo} : pull request de Claude ouverte automatiquement', { repo }));
        return 'pr-opened';
      }
      return 'wait-merge';
    }
    if (snap.claudeRun && snap.claudeRun.status !== 'completed') return 'claude-working';

    // Claude stopped before the end: asked to go on (never merge unfinished work).
    const stop = snap.claudeRun?.stop;
    if (stop) {
      const resumes = pilot.resumes ?? 0;
      if (pilot.resumedRun === snap.claudeRun.key) return 'claude-resume-sent';
      const next = afterStop(stop, resumes, MAX_RESUMES);
      if (next === 'stopped') return 'claude-stopped';
      if (next === 'wait') {
        // Kept for « Abonnements Claude » (when the limit ends, when Claude said it).
        if ((pilot.limitResetAt ?? null) !== (stop.resetAt ?? null)) await this.save(integ.id, { ...pilot, limitResetAt: stop.resetAt ?? null });
        return 'claude-limit';
      }
      const lang = this.githubLang();
      const whyIn = (l) =>
        stop.reason === 'max-turns'
          ? inLang(l, 'la dernière exécution a atteint la limite de {turns} tours', { turns: stop.turns })
          : stop.reason === 'timeout'
            ? inLang(l, 'la dernière exécution a dépassé la durée maximale')
            : inLang(l, 'la limite de l’abonnement est passée');
      const why = whyIn('fr'); // the log stays in French
      // On the open pull request when there is one: Claude goes on with its branch
      // (on the issue, claude-code-action would start a new branch).
      await this.actions.askClaude(
        integ,
        inLang(
          lang,
          'Reprends le travail là où tu t’es arrêté ({why}). Termine les points restants de la check-list, relance npm test, npm run lint et npm run format:check, puis pousse sur la même branche.',
          { why: whyIn(lang) },
        ),
        snap.pr?.state === 'open' ? { on: snap.pr.number } : undefined,
      );
      await this.save(integ.id, { ...pilot, resumedRun: snap.claudeRun.key, resumes: resumes + 1 });
      log.info(msg('{repo} : Claude relancé automatiquement ({why}, {n}/{max})', { repo, why, n: resumes + 1, max: MAX_RESUMES }));
      return 'claude-resumed';
    }

    // Claude's branch without a pull request: open it.
    if (!snap.pr && snap.branch && snap.commits?.length) {
      await this.actions.openPr(integ, snap);
      log.info(msg('{repo} : pull request de Claude ouverte automatiquement', { repo }));
      return 'pr-opened';
    }
    if (snap.pr?.state !== 'open' || snap.pr.draft) return 'nothing';

    // Conflict with the default branch: before the CI, GitHub does not run it then.
    const { number } = snap.pr;
    const conflict = async (state) => {
      const { outcome, memo: asked } = await solveConflict(integ, {
        number,
        sha: state.sha,
        memo: pilot,
        run: claudeRuns[0],
        lang: this.githubLang(),
        ask: (text) => this.actions.askClaude(integ, text, { on: number }),
      });
      if (asked.conflictAsks) await this.save(integ.id, { ...pilot, ...asked });
      return outcome;
    };
    const mergeable = await mergeState(gh, integ, number);
    if (mergeable.conflict) return conflict(mergeable);

    // CI of the pull request.
    if (!snap.ci || snap.ci.status === 'none') {
      await ensureBranchCi(gh, integ, snap, memo);
      return 'ci-requested';
    }
    if (snap.ci.status !== 'completed') return 'ci-running';
    if (snap.ci.conclusion === 'success') {
      if (!mergeable.known) return 'ci-running'; // GitHub is still computing whether it can be merged: next pass
      const refused = await mergePull(gh, integ, number, {
        merge_method: 'squash',
        commit_title: `${snap.pr.title} (#${snap.pr.number})`,
        sha: snap.ci.headSha, // the commit whose CI is green: refused by GitHub when another one came since
      });
      if (refused) return refused.conflict ? conflict(refused) : 'ci-running';
      await this.save(integ.id, { ...pilot, mergedAt: new Date().toISOString(), publishedFor: snap.pr.number });
      log.info(msg('{repo} : CI verte, pull request #{number} fusionnée automatiquement, publication', { repo, number: snap.pr.number }));
      await this.actions.startPublication(integ);
      await this.actions.cleanBranches?.(integ);
      return 'merged';
    }

    // Failed CI: Claude is asked to fix it, once per commit, a few times at most.
    const asks = pilot.fixAsks ?? 0;
    if (pilot.fixAskedFor === snap.ci.headSha || asks >= MAX_FIX_REQUESTS) {
      // Claude ran and pushed nothing, or never came: nothing more happens by itself, a person is told.
      if (!pilot.fixOver && fixGivenUp(pilot, snap.ci.headSha, claudeRuns[0])) await this.save(integ.id, { ...pilot, fixOver: true });
      return 'ci-failed';
    }
    const fixAskedAt = new Date().toISOString();
    const lang = this.githubLang();
    const failures = (snap.ci.failures ?? []).map((f) => `${f.job}${f.step ? ` → ${f.step}` : ''}`).join(lang === 'en' ? '; ' : ' ; ');
    const where = { number: snap.pr.number, url: snap.ci.url ?? inLang(lang, 'voir les Actions'), failures };
    await this.actions.askClaude(
      integ,
      `${failures ? inLang(lang, 'La CI échoue sur la pull request #{number} ({url}) : {failures}.', where) : inLang(lang, 'La CI échoue sur la pull request #{number} ({url}).', where)} ` +
        inLang(lang, 'Corrige le problème sur la même branche, relance npm test, npm run lint et npm run format:check, puis pousse.'),
      { on: snap.pr.number }, // on the pull request: the fix goes on its branch, not a new one
    );
    await this.save(integ.id, { ...pilot, fixAskedFor: snap.ci.headSha, fixAskedAt, fixAsks: asks + 1, fixOver: false });
    log.info(msg('{repo} : CI en échec, correction demandée à Claude ({n}/{max})', { repo, n: asks + 1, max: MAX_FIX_REQUESTS }));
    return 'fix-asked';
  }

  /**
   * Repositories with an open pull request of Dependabot, found with the GitHub
   * search: one query per owner, instead of reading the pull requests of every
   * repository every 5 minutes (hundreds of calls an hour). Map: client -> Set of
   * "owner/repo" (lower case), or null when its search failed (every repository is read).
   */
  async dependabotSearch(list) {
    const owners = new Map(); // client -> owners
    for (const integ of list) {
      const gh = this.ghFor(integ);
      if (!owners.has(gh)) owners.set(gh, new Set());
      owners.get(gh).add(String(integ.owner).toLowerCase());
    }
    const found = new Map();
    let searches = 0;
    for (const [gh, set] of owners) {
      try {
        const repos = new Set();
        for (const owner of set) {
          if (searches++ && this.searchDelayMs) await new Promise((r) => setTimeout(r, this.searchDelayMs));
          for (const full of await dependabotRepos(gh, owner)) repos.add(full);
        }
        found.set(gh, repos);
      } catch (err) {
        log.warn(msg('Recherche des pull requests Dependabot : {error} (lecture dépôt par dépôt)', { error: err.message }));
        found.set(gh, null);
      }
    }
    return found;
  }

  /** Merges Dependabot's open pull requests whose checks are all green. Returns their numbers. */
  async mergeDependabot(integ) {
    const gh = this.ghFor(integ);
    const repo = `/repos/${integ.owner}/${integ.repoName}`;
    const pulls = await gh.get(`${repo}/pulls?state=open&per_page=50`);
    const merged = [];
    for (const pr of (Array.isArray(pulls) ? pulls : []).filter((p) => p.user?.login === DEPENDABOT && !p.draft)) {
      const { check_runs: runs = [] } = await gh.get(`${repo}/commits/${pr.head.sha}/check-runs?per_page=100`);
      if (!runs.length || runs.some((r) => r.status !== 'completed' || !GREEN.includes(r.conclusion))) continue;
      try {
        await gh.put(`${repo}/pulls/${pr.number}/merge`, { merge_method: 'squash', commit_title: `${pr.title} (#${pr.number})`, sha: pr.head.sha });
        merged.push(pr.number);
        log.info(msg('{repo} : pull request Dependabot #{number} fusionnée (« {title} »)', { repo: `${integ.owner}/${integ.repoName}`, number: pr.number, title: pr.title }));
      } catch (err) {
        // Conflict after another merge: Dependabot rebases it, the next pass merges it.
        log.warn(msg('{repo} : pull request Dependabot #{number} non fusionnée ({error})', { repo: `${integ.owner}/${integ.repoName}`, number: pr.number, error: err.message }));
      }
    }
    return merged;
  }

  /** Language of the texts written on GitHub (Réglages → « Langue des textes publiés sur GitHub »): 'fr' or 'en'. */
  githubLang() {
    return this.db.state?.settings?.githubLang === 'en' ? 'en' : 'fr';
  }

  /**
   * Last pass of each integration, shown in the Développement tab: Map id -> { at, outcome,
   * message? }, null to forget the last error (a later pass went through), or false to forget
   * the last pass whatever it says. Written together:
   * each write saves the whole state. Never throws.
   */
  async saveNotes(notes) {
    if (!notes.size) return;
    const all = new Map(notes);
    notes.clear();
    await this.db
      .update((state) => {
        for (const integ of state.integrations) {
          if (!all.has(integ.id)) continue;
          const last = all.get(integ.id);
          const known = integ.autopilot?.last;
          if (!last) {
            if (known && (last === false || known.outcome === 'error')) delete integ.autopilot.last;
          } else if (!(known?.at > last.at)) {
            // (Newer: « Relancer Claude » clicked since.)
            integ.autopilot = { ...integ.autopilot, last };
          }
        }
      })
      .catch((err) => log.warn(msg('Fin du développement automatique : dernier passage non enregistré ({error})', { error: err.message })));
  }

  save(id, autopilot) {
    return this.db.update((state) => {
      const integ = state.integrations.find((i) => i.id === id);
      if (integ) integ.autopilot = autopilot;
    });
  }
}
