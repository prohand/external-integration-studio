// -----------------------------------------------------------------------------
// Scene triggers, scene actions and widgets of a launched integration, read from
// its manifest on GitHub (« Mes intégrations »). The template only has demo ones:
// an integration that kept them, or removed them without writing its own, is
// not usable in scenes or dashboards.
// -----------------------------------------------------------------------------

import { isFromRepo } from '../github.js';
import { inLang, msg } from '../i18n.js';
import { FEATURE_SECTIONS } from '../launch/texts.js';
import { MAX_FIX_REQUESTS, MAX_RESUMES, MISS_MS, afterStop, claudeRunsOf, claudeStop, fixGivenUp, mergePull, mergeState, pullsPath, runKey, solveConflict, sortClaudeBranches } from './dev.js';

export const MANIFEST = 'gladys-assistant-integration.json';

// Demo entries of the official template (integration-template-js).
const DEMO_KEYS = {
  scene_triggers: ['motion_detected'],
  scene_actions: ['identify_device'],
  widgets: ['demo_status'],
};

// Manifest types without scene triggers, scene actions or widgets (Gladys does
// not offer them for calendar and AI integrations).
export const NO_FEATURE_TYPES = { calendar: 'calendrier', ai: 'IA' };

// Only a `device` integration must have them. For the other types of the store
// schema (communication, weather, provider, tts…) they are capability fields:
// optional, never reported as missing.
export const FEATURES_REQUIRED_TYPE = 'device';

const LANG_KEY = /^[a-z]{2}(-[A-Z]{2})?$/;
const LANGS = ['en', 'fr', 'de', 'es'];

/** Multi-language texts of the manifest without one of LANGS: their paths. */
export function untranslated(value, path = '') {
  if (Array.isArray(value)) return value.flatMap((v, i) => untranslated(v, `${path}[${i}]`));
  if (!value || typeof value !== 'object') return [];
  const entries = Object.entries(value);
  const isText = typeof value.en === 'string' && entries.every(([k, v]) => LANG_KEY.test(k) && typeof v === 'string');
  if (isText) return LANGS.every((l) => typeof value[l] === 'string' && value[l].trim()) ? [] : [path];
  return entries.flatMap(([k, v]) => untranslated(v, path ? `${path}.${k}` : k));
}

/**
 * What a manifest offers: for each section, its own entries (demo ones apart).
 * `missing`: sections without any entry of the integration's own, and
 * 'translations' when a text lacks de or es. Calendar and AI integrations
 * (NO_FEATURE_TYPES) have no such sections: `applies` is false, never missing.
 * Null when the text is not a manifest.
 */
export function manifestFeatures(text) {
  let manifest;
  try {
    manifest = JSON.parse(String(text ?? ''));
  } catch {
    return null;
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return null;
  const type = typeof manifest.type === 'string' ? manifest.type : 'device';
  const applies = !Object.hasOwn(NO_FEATURE_TYPES, type);
  const required = type === FEATURES_REQUIRED_TYPE;
  const sections = {};
  for (const key of applies ? Object.keys(FEATURE_SECTIONS) : []) {
    const list = Array.isArray(manifest[key]) ? manifest[key] : [];
    const keys = list.map((entry) => (typeof entry?.key === 'string' ? entry.key : '')).filter(Boolean);
    const own = keys.filter((k) => !DEMO_KEYS[key].includes(k));
    sections[key] = { count: own.length, keys: own, demo: keys.length - own.length };
  }
  const texts = untranslated(manifest);
  return {
    ...sections,
    type,
    applies,
    required,
    translations: { count: texts.length, paths: texts.slice(0, 20) },
    transports: Array.isArray(manifest.transports) ? manifest.transports : [],
    countries: Array.isArray(manifest.countries) ? manifest.countries : [],
    missing: [
      ...(required ? Object.keys(sections).filter((key) => sections[key].count === 0) : []),
      ...(texts.length ? ['translations'] : []),
    ],
    demo: Object.values(sections).some((s) => s.demo > 0),
  };
}

/** Of `pulls`, those of Claude's branches (never from a fork). */
const claudePulls = (pulls, integ) =>
  (Array.isArray(pulls) ? pulls : []).filter((p) => String(p.head?.ref ?? '').startsWith('claude/') && isFromRepo(p, integ.owner, integ.repoName));

/** A branch Claude made for another issue (« Demander à Claude » in « Issues et PR »): not the work of the request. */
const otherIssue = (branch, integ) => {
  const issue = /^claude\/issue-(\d+)-/.exec(branch ?? '')?.[1];
  return Boolean(issue && integ.issueNumber && Number(issue) !== integ.issueNumber);
};

/**
 * Claude's work not yet on the default branch: its open pull request, else its
 * newest `claude/` branch ahead of the default branch without any pull request
 * (claude-code-action pushes the branch and only gives a « Create PR » link).
 * Null when there is none. `since` (ISO date): only the work done after it, for the tracking issue
 * (older pull requests and branches, left on purpose, are not the work of a later request).
 * @param {import('../github.js').GitHub} gh
 */
export async function claudeWork(gh, integ, known, since = '') {
  const repo = `/repos/${integ.owner}/${integ.repoName}`;
  const base = integ.defaultBranch || 'main';
  // `known`: the pull requests just read by the caller (not asked twice).
  const pulls = known ?? (await gh.get(pullsPath(integ)));
  const list = claudePulls(pulls, integ);
  const open = list.find((p) => p.state === 'open' && (!since || (p.created_at > since && !otherIssue(p.head.ref, integ))));
  if (open) return { kind: 'pr', branch: open.head.ref, pr: { number: open.number, url: open.html_url, draft: Boolean(open.draft) } };
  const used = new Set(list.map((p) => p.head?.ref));
  const branches = await gh.get(`${repo}/branches?per_page=100`).catch(() => []);
  const candidates = sortClaudeBranches(
    (Array.isArray(branches) ? branches : [])
      .map((b) => b.name)
      .filter((n) => typeof n === 'string' && n.startsWith('claude/') && !used.has(n) && !(since && otherIssue(n, integ))),
    integ.issueNumber,
  );
  for (const branch of candidates.slice(0, 3)) {
    const cmp = await gh
      .get(`${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(branch)}`)
      .catch((err) => (err.status === 404 ? null : Promise.reject(err)));
    // Nothing pushed on it since the request: an older work, abandoned.
    const newest = (cmp?.commits ?? []).map((c) => c.commit?.committer?.date ?? c.commit?.author?.date ?? '').sort().at(-1);
    if (since && newest && Date.parse(newest) < Date.parse(since)) continue;
    if (cmp && (cmp.ahead_by ?? cmp.commits?.length ?? 0) > 0) {
      return { kind: 'branch', branch, pr: null, commits: cmp.ahead_by ?? cmp.commits.length };
    }
  }
  return null;
}

/**
 * Features of `integ` on GitHub: the manifest of Claude's work in progress
 * (open pull request, or branch without one) when there is some, else the
 * default branch.
 * @param {import('../github.js').GitHub} gh
 * @param {object} [o]
 * @param {string|null} [o.baseManifest] - manifest of the default branch already read
 *   (with the others, in one call): not read again
 */
export async function readFeatures(gh, integ, { baseManifest } = {}) {
  const { owner, repoName } = integ;
  const base = integ.defaultBranch || 'main';
  // Claude's work is looked for only where there can be some: Claude on the
  // repository, and a request in progress or a first version not out yet.
  // Elsewhere (most imported repositories): the manifest of the default branch
  // only, 1 call instead of 3 to 6.
  const work = claudeMayWork(integ) ? await claudeWork(gh, integ) : null;
  let text = work ? await gh.readFile(owner, repoName, MANIFEST, work.branch) : null;
  const where = work && text !== null ? work.kind : 'main';
  if (where === 'main') text = baseManifest !== undefined ? baseManifest : await gh.readFile(owner, repoName, MANIFEST, base, { missFor: MISS_MS });
  const features = manifestFeatures(text);
  if (!features) throw new Error(msg('{file} absent ou illisible.', { file: MANIFEST }));
  return {
    ...features,
    where,
    pr: where === 'pr' ? work.pr : null,
    branch: where === 'branch' ? work.branch : null,
    checkedAt: new Date().toISOString(),
  };
}

const GREEN = ['success', 'skipped', 'neutral'];

// Jobs and logs of Claude's finished runs, per integration (in memory): a stopped
// run is not downloaded again at each pass (its log can weigh megabytes).
const stopMemos = new Map();
function stopMemo(id) {
  if (!stopMemos.has(id)) {
    stopMemos.set(id, {});
    if (stopMemos.size > 500) stopMemos.delete(stopMemos.keys().next().value);
  }
  return stopMemos.get(id);
}
export const FINISH_TEXT = {
  'not-asked': msg('Rien n’a été demandé à Claude pour cette intégration.'),
  'already-published': msg('Déjà publiée depuis la demande.'),
  publishing: msg('Publication en cours.'),
  'publish-error': msg('La dernière publication a échoué : voyez la page de suivi.'),
  'claude-working': msg('Claude travaille encore.'),
  'claude-resumed': msg('Claude s’était arrêté avant la fin : relancé.'),
  'claude-limit': msg('Limite d’abonnement Claude atteinte : relancé automatiquement quand elle est passée.'),
  'claude-stopped': msg('Claude s’est arrêté sur une erreur : voyez la page de suivi (« Relancer Claude »).'),
  nothing: msg('Claude n’a encore rien poussé.'),
  'pr-opened': msg('Pull request ouverte, CI lancée.'),
  'pr-draft': msg('Pull request en brouillon : à passer en « Ready for review ».'),
  'ci-requested': msg('CI lancée sur la pull request.'),
  'ci-running': msg('CI en cours.'),
  'fix-asked': msg('CI en échec : correction demandée à Claude.'),
  'ci-failed': msg('CI en échec : déjà signalé à Claude, voyez la pull request.'),
  'conflict-asked': msg('Pull request en conflit : résolution demandée à Claude.'),
  conflict: msg('Pull request encore en conflit après les demandes à Claude : à régler à la main.'),
  'wait-merge': msg('CI verte : en attente de votre fusion de la pull request.'),
  merged: msg('CI verte : pull request fusionnée, publication lancée.'),
  publish: msg('Pull request fusionnée : publication de la nouvelle version lancée.'),
};

/** Claude may have work in progress on `integ` (pull request, branch). */
export function claudeMayWork(integ) {
  return integ.claude !== false && (featuresPending(integ) || !integ.release);
}

/** True while the request sent to Claude has not led to a new version yet. */
export function featuresPending(integ) {
  const at = integ.featuresRequest?.at;
  if (!at) return false;
  return !integ.release?.at || integ.release.at < at;
}

/**
 * Next step of Claude's work on a « Demander à Claude » request, for an
 * integration already published: pull request opened, CI started, merged when
 * green (merge: true), then the new version published. Returns the outcome
 * (a key of FINISH_TEXT) and the memory to keep in integ.featuresFinish.
 * @param {import('../github.js').GitHub} gh
 * @param {object} o
 * @param {boolean} o.merge - merge the pull request when its CI is green
 * @param {boolean} o.publishing - a publication is running
 * @param {object} o.actions - { openPr(integ, branch), askClaude(integ, text, { on }), startPublication(integ), cleanBranches(integ) }
 * @param {'fr'|'en'} [o.lang] - language of the messages to Claude (Réglages → « Langue des textes publiés sur GitHub »)
 */
export async function finishFeatures(gh, integ, { merge, publishing, actions, lang = 'fr' }) {
  const since = integ.featuresRequest?.at;
  // Memory of this request only (a new request starts again: resumes, CI fixes…).
  const kept = integ.featuresFinish ?? {};
  const memo = kept.requestAt === since ? { ...kept } : { requestAt: since };
  delete memo.last;
  const done = (outcome, extra = {}) => ({ outcome, memo: { ...memo, ...extra } });
  if (!since) return done('not-asked');
  if (publishing) return done('publishing');
  if (!featuresPending(integ)) return done('already-published');
  const repo = `/repos/${integ.owner}/${integ.repoName}`;

  // Not read (GitHub down, limit): thrown, tried again later. Taken for « no run », the work of
  // Claude would be merged before its end.
  const runs = await claudeRunsOf(gh, integ);
  const run = runs[0];
  if (run && run.status !== 'completed') return done('claude-working');

  // Claude stopped before the end (turns, subscription limit): asked to go on, never merged unfinished.
  const stop = run && String(run.created_at ?? '') > since ? await claudeStop(gh, integ, run, stopMemo(integ.id)) : null;
  if (stop) {
    const resumes = memo.resumes ?? 0;
    if (memo.resumedRun === runKey(run)) return done('claude-working');
    const next = afterStop(stop, resumes, MAX_RESUMES);
    if (next === 'stopped') return done('claude-stopped');
    if (next === 'wait') return done('claude-limit', { limitResetAt: stop.resetAt ?? null });
    // On the open pull request when there is one: Claude goes on with its branch
    // (on the issue, claude-code-action would start a new branch).
    const open = await claudeWork(gh, integ, undefined, since).catch(() => null);
    await actions.askClaude(
      integ,
      inLang(
        lang,
        'Reprends le travail là où tu t’es arrêté. Termine ce qui manque (déclencheurs, actions de scène, widgets, traductions), relance npm test, npm run lint et npm run format:check, puis pousse sur la même branche.',
      ),
      open?.kind === 'pr' ? { on: open.pr.number } : undefined,
    );
    return done('claude-resumed', { resumedRun: runKey(run), resumes: resumes + 1 });
  }

  // Merged since the request: the new version is published (once per pull request).
  const pulls = await gh.get(pullsPath(integ));
  const mergedPr = claudePulls(pulls, integ).find((p) => p.merged_at && p.merged_at > since && !otherIssue(p.head.ref, integ));
  if (mergedPr) {
    if (memo.publishedFor === mergedPr.number) return done(integ.publish?.status === 'error' ? 'publish-error' : 'publishing');
    await actions.startPublication(integ);
    await actions.cleanBranches?.(integ);
    return done('publish', { publishedFor: mergedPr.number });
  }

  const work = await claudeWork(gh, integ, pulls, since);
  if (!work) return done('nothing');
  if (work.kind === 'branch') {
    await actions.openPr(integ, work.branch);
    return done('pr-opened');
  }
  if (work.pr.draft) return done('pr-draft');
  const pr = (Array.isArray(pulls) ? pulls : []).find((p) => p.number === work.pr.number);
  const sha = pr?.head?.sha;
  // Before the CI: GitHub does not run it on a pull request in conflict.
  const state = await mergeState(gh, integ, work.pr.number);
  const conflict = async (s) => {
    const { outcome, memo: asked } = await solveConflict(integ, {
      number: work.pr.number,
      sha: s.sha,
      memo,
      run,
      lang,
      ask: (text) => actions.askClaude(integ, text, { on: work.pr.number }),
    });
    return done(outcome, asked);
  };
  if (state.conflict) return conflict(state);
  const ciRuns = sha ? ((await gh.get(`${repo}/actions/runs?head_sha=${sha}&per_page=20`)).workflow_runs ?? []) : [];
  // « action_required » (pull request opened with GITHUB_TOKEN): it never runs by itself, started below.
  const ci = ciRuns.find((r) => String(r.path ?? '').startsWith('.github/workflows/ci.yml') && r.conclusion !== 'action_required');
  if (!ci) {
    if (!sha || memo.ciRequestedFor === sha) return done('ci-running');
    await gh.post(`${repo}/actions/workflows/ci.yml/dispatches`, { ref: work.branch });
    return done('ci-requested', { ciRequestedFor: sha });
  }
  if (ci.status !== 'completed') return done('ci-running');
  if (!GREEN.includes(ci.conclusion)) {
    const asks = memo.fixAsks ?? 0;
    if (memo.fixAskedFor === sha || asks >= MAX_FIX_REQUESTS) {
      return done('ci-failed', { fixOver: asks >= MAX_FIX_REQUESTS || fixGivenUp(memo, sha, run) });
    }
    const fixAskedAt = new Date().toISOString();
    await actions.askClaude(
      integ,
      `${inLang(lang, 'La CI échoue sur la pull request #{number} ({url}).', { number: work.pr.number, url: ci.html_url })} ` +
        inLang(lang, 'Corrige le problème sur la même branche, relance npm test, npm run lint et npm run format:check, puis pousse.'),
      { on: work.pr.number }, // on the pull request: the fix goes on its branch, not a new one
    );
    return done('fix-asked', { fixAskedFor: sha, fixAskedAt, fixAsks: asks + 1, fixOver: false });
  }
  if (!merge) return done('wait-merge');
  if (!state.known) return done('ci-running'); // GitHub is still computing whether it can be merged: next pass
  const refused = await mergePull(gh, integ, work.pr.number, {
    merge_method: 'squash',
    commit_title: `${pr?.title ?? 'Claude'} (#${work.pr.number})`,
    sha, // the commit whose CI is green: refused by GitHub when another one came since
  });
  if (refused) return refused.conflict ? conflict(refused) : done('ci-running');
  await actions.startPublication(integ);
  await actions.cleanBranches?.(integ);
  return done('merged', { publishedFor: work.pr.number });
}
