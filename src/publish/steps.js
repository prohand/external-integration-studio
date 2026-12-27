// -----------------------------------------------------------------------------
// Publication steps ("Publier" button): store checks, release, public image,
// official topic, store indexer, forum announcement. Like the launch steps,
// each one can be run again: a workflow run already started is followed
// instead of being started twice.
// -----------------------------------------------------------------------------

import { isFromRepo } from '../github.js';
import { fetchJson } from '../http.js';
import { fetchRejected, fetchStoreIndex } from '../sources/store.js';
import { changelogNotes } from '../launch/texts.js';
import { msg, msgn } from '../i18n.js';
import { autoPublishMode } from '../settings.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const repoPath = (integ) => `/repos/${integ.owner}/${integ.repoName}`;
const minutes = (ms) => Math.round(ms / 60_000);

const RUN_STATUS = {
  queued: msg('en file d’attente'),
  waiting: msg('en attente'),
  requested: msg('demandée'),
  pending: msg('en attente'),
  in_progress: msg('en cours'),
  completed: msg('terminée'),
};

/**
 * A line « Contrôle du store : en cours » of the log: one key per workflow (« {label} : {detail} »
 * alone would be too vague to be translated back reliably).
 */
const runLine = (workflow, detail) =>
  workflow === 'release.yml' ? msg('Release : {detail}', { detail }) : msg('Contrôle du store : {detail}', { detail });

/** The newest run of `workflow` started by a dispatch after `since`, not followed before (`knownRuns`), or null. */
async function findRun(ctx, workflow, since) {
  const known = ctx.integ.publishAttempt?.knownRuns ?? [];
  const { workflow_runs: runs } = await ctx.gh.get(`${repoPath(ctx.integ)}/actions/workflows/${workflow}/runs?event=workflow_dispatch&per_page=10`);
  // One minute of tolerance (clocks): a run that has just failed would be taken for the new one, not listed yet.
  return (runs ?? []).find((r) => new Date(r.created_at) >= new Date(since) - 60_000 && !known.includes(r.id)) ?? null;
}

/** GitHub down, slow or limited for a while: the wait goes on. */
const passing = (err) => !err.status || err.status >= 500 || Boolean(err.rateLimit || err.retryAfter);

/**
 * Follows a workflow run until it ends: the given run, or the first run of
 * `workflow` started by a dispatch after `since`. `onRun(run)` is called once
 * the run is known, so a retry follows it instead of starting another one.
 * `findMs`: gives up when the run is still not listed by then (asked before a restart).
 */
async function waitForRun(ctx, { workflow, since, runId, label, timeoutMs, findMs = Infinity, onRun }) {
  const started = Date.now();
  const deadline = started + timeoutMs;
  let id = runId ?? null;
  let run = null;
  let lastStatus = null;
  let failing = false;
  for (;;) {
    let read = null;
    try {
      read = id ? await ctx.gh.get(`${repoPath(ctx.integ)}/actions/runs/${id}`) : await findRun(ctx, workflow, since);
      failing = false;
    } catch (err) {
      if (!passing(err)) throw err;
      if (!failing) ctx.log(msg('Suivi interrompu ({error}) : nouvel essai', { error: err.message }), 'warn');
      failing = true;
    }
    if (read) run = read;
    if (run && !id) {
      id = run.id;
      ctx.log(runLine(workflow, run.html_url));
      await onRun?.(run);
    }
    if (run && run.status !== lastStatus) {
      ctx.log(runLine(workflow, RUN_STATUS[run.status] ?? run.status));
      lastStatus = run.status;
    }
    if (run?.status === 'completed') return run;
    if (!run && !failing && Date.now() - started > findMs) {
      throw new Error(msg('{label} : la demande faite avant le redémarrage est introuvable sur GitHub. Cliquez sur « Relancer » pour la refaire.', { label }));
    }
    if (Date.now() > deadline) {
      throw new Error(
        msg('{label} : pas terminé après {minutes} min. Relancez cette étape pour continuer à attendre.', { label, minutes: minutes(timeoutMs) }),
      );
    }
    await sleep(pollDelay(ctx.config.publishPollMs, Date.now() - started));
  }
}

/** How long the run asked before a restart is looked for (GitHub lists it a few seconds after the request). */
const findAgainMs = (ctx) => 12 * ctx.config.publishPollMs;

/**
 * Wait between two reads of a workflow run: the base delay the first minute (short
 * runs end fast), 3 times it up to 5 minutes, then 6 times it (a Docker build takes
 * 10 to 20 minutes: about 25 calls instead of 90 with 10 s).
 */
export function pollDelay(baseMs, elapsedMs) {
  if (elapsedMs < 60_000) return baseMs;
  if (elapsedMs < 300_000) return baseMs * 3;
  return baseMs * 6;
}

/** Lines "[error] …" / "[warning] …" of the failed (or every) job logs of a run. */
async function reportLines(ctx, run, { onlyFailed = true } = {}) {
  const repo = repoPath(ctx.integ);
  const jobs = (await ctx.gh.get(`${repo}/actions/runs/${run.id}/jobs`)).jobs ?? [];
  const lines = [];
  for (const job of jobs.filter((j) => !onlyFailed || j.conclusion === 'failure')) {
    const log = await ctx.gh
      .request('GET', `${repo}/actions/jobs/${job.id}/logs`, { raw: true, accept: '*/*' })
      .then((r) => String(r.data ?? ''))
      .catch(() => '');
    for (const raw of log.split('\n')) {
      const line = raw.replace(/^\S+Z\s/, '').trim();
      if (/^\[(error|warning)\]/i.test(line)) lines.push(line);
    }
  }
  return { jobs, lines: [...new Set(lines)] };
}

function failedSteps(jobs) {
  return jobs
    .filter((j) => j.conclusion === 'failure')
    .map((j) => {
      const step = (j.steps ?? []).find((s) => s.conclusion === 'failure');
      return `${j.name}${step ? ` → ${step.name}` : ''}`;
    })
    .join(' ; ');
}

// --- 1. ready to publish? ---------------------------------------------------------------

async function stepReady(ctx) {
  const { gh, integ } = ctx;
  const repo = repoPath(integ);
  const branch = integ.defaultBranch || 'main';
  const pulls = await gh.get(`${repo}/pulls?state=open&per_page=20`);
  // Claude's branch is in the repository itself: a fork can name its own the same.
  const byClaude = (p) => Boolean(p.head?.ref?.startsWith('claude/')) && isFromRepo(p, integ.owner, integ.repoName);
  let open = pulls.find(byClaude) ?? pulls.find((p) => !/dependabot/i.test(p.user?.login ?? ''));
  // « Tout automatique »: Claude's pull request is merged here when all its checks are green.
  if (open && byClaude(open) && autoPublishMode(ctx.settings, integ) === 'merge') {
    const { check_runs: runs = [] } = await gh.get(`${repo}/commits/${open.head.sha}/check-runs?per_page=100`);
    const pending = runs.filter((r) => r.status !== 'completed');
    const failed = runs.filter((r) => r.status === 'completed' && !['success', 'skipped', 'neutral'].includes(r.conclusion));
    if (!runs.length || pending.length || failed.length) {
      const why = !runs.length
        ? msg('aucune vérification (CI) n’a encore tourné')
        : pending.length
          ? msg('CI en cours ({checks})', { checks: pending.map((r) => r.name).join(', ') })
          : msg('CI en échec ({checks})', { checks: failed.map((r) => r.name).join(', ') });
      throw new Error(
        msg('La pull request #{number} n’est pas encore fusionnable : {reason}. Elle sera fusionnée automatiquement quand la CI sera verte ({url}).', {
          number: open.number,
          reason: why,
          url: open.html_url,
        }),
      );
    }
    await gh.put(`${repo}/pulls/${open.number}/merge`, {
      merge_method: 'squash',
      commit_title: `${open.title} (#${open.number})`,
      sha: open.head.sha, // the commit whose checks were read, nothing pushed since
    });
    ctx.log(msg('Pull request #{number} fusionnée (CI verte)', { number: open.number }));
    open = pulls.find((p) => p !== open && !byClaude(p) && !/dependabot/i.test(p.user?.login ?? ''));
  }
  if (open) {
    throw new Error(msg('La pull request #{number} n’est pas fusionnée : fusionnez-la d’abord ({url}).', { number: open.number, url: open.html_url }));
  }
  const [head] = await gh.get(`${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=1`);
  const personalization = integ.steps?.customize?.data?.commit;
  if (head && personalization && head.sha === personalization) {
    throw new Error(
      msg('Rien n’a encore été développé sur {branch} : publier maintenant mettrait le code de démonstration du modèle dans le store.', { branch }),
    );
  }
  // « Publier une nouvelle version » with nothing new since the last one: an empty version.
  const previous = integ.publishAttempt?.previous;
  if (integ.release?.sha && head?.sha === integ.release.sha && ['done', 'warning'].includes(previous)) {
    throw new Error(
      msg('Rien de nouveau sur {branch} depuis la v{version} : aucun commit depuis la dernière publication. Fusionnez d’abord le travail de Claude.', {
        branch,
        version: integ.release.version,
      }),
    );
  }
  return {
    message: msg('Branche {branch} prête ({sha} : {commit}).', {
      branch,
      sha: head?.sha?.slice(0, 7) ?? '?',
      commit: String(head?.commit?.message ?? '').split('\n')[0],
    }),
  };
}

// --- 2. store checks ------------------------------------------------------------------------

async function stepStoreCheck(ctx) {
  const { gh, integ } = ctx;
  const attempt = integ.publishAttempt;
  const branch = integ.defaultBranch || 'main';
  // Cut by a restart after asking: that check is looked for, not asked twice.
  const asked = ctx.resumed && !attempt.storeCheckRunId && Boolean(attempt.storeCheckDispatchedAt);
  let since = asked ? attempt.storeCheckDispatchedAt : null;
  if (!attempt.storeCheckRunId && !asked) {
    since = new Date().toISOString();
    attempt.storeCheckDispatchedAt = since;
    await ctx.saveInteg();
    try {
      await gh.post(`${repoPath(integ)}/actions/workflows/store-check.yml/dispatches`, { ref: branch });
    } catch (err) {
      if (err.status === 404) throw new Error(msg('Le workflow store-check.yml est absent du dépôt.'));
      throw err;
    }
  }
  const run = await waitForRun(ctx, {
    workflow: 'store-check.yml',
    since,
    runId: attempt.storeCheckRunId,
    label: msg('Contrôle du store'),
    timeoutMs: ctx.config.storeCheckTimeoutMs,
    ...(asked && { findMs: findAgainMs(ctx) }),
    onRun: async (r) => {
      attempt.storeCheckRunId = r.id;
      attempt.knownRuns = [...(attempt.knownRuns ?? []), r.id].slice(-20);
      await ctx.saveInteg();
    },
  });
  if (run.conclusion === 'success') {
    const { lines } = await reportLines(ctx, run, { onlyFailed: false });
    const warnings = lines.filter((l) => /^\[warning\]/i.test(l));
    for (const w of warnings) ctx.log(w, 'warn');
    return {
      message: warnings.length
        ? msgn(warnings.length, 'Contrôle du store réussi ({n} avertissement, voir le journal).', 'Contrôle du store réussi ({n} avertissements, voir le journal).')
        : msg('Contrôle du store réussi.'),
    };
  }
  // Next try starts a new check (after a fix).
  delete attempt.storeCheckRunId;
  delete attempt.storeCheckDispatchedAt;
  const { lines } = await reportLines(ctx, run);
  for (const l of lines) ctx.log(l, /^\[error\]/i.test(l) ? 'error' : 'warn');
  const errors = lines.filter((l) => /^\[error\]/i.test(l));
  throw new Error(
    errors.length
      ? msg('Le store refuserait l’intégration : {errors}', { errors: errors.map((e) => e.replace(/^\[error\]\s*/i, '')).join(' ; ') })
      : msg('Le contrôle du store a échoué : {url}', { url: run.html_url }),
  );
}

// --- 3. release ---------------------------------------------------------------------------------

async function stepRelease(ctx) {
  const { gh, integ } = ctx;
  const attempt = integ.publishAttempt;
  const repo = repoPath(integ);
  const branch = integ.defaultBranch || 'main';
  const releaseType = ctx.repoSettings.publish?.release_type ?? 'minor';
  // Cut by a restart after asking: the run is followed as it is. A release is never asked
  // twice nor run again without a person (« Relancer »).
  const asked = ctx.resumed && !attempt.releaseRunId && Boolean(attempt.releaseDispatchedAt);
  let since = asked ? attempt.releaseDispatchedAt : null;

  const versionAt = async (ref) => {
    try {
      return JSON.parse((await gh.readFile(integ.owner, integ.repoName, 'gladys-assistant-integration.json', ref)) ?? '{}').version ?? null;
    } catch {
      return null;
    }
  };

  // Asked at the previous try, its run not known yet (timeout, restart): that run is
  // followed. Asking again would start a second release (two version bumps).
  if (!asked && !attempt.releaseRunId && attempt.releaseDispatchedAt) {
    const found = await findRun(ctx, 'release.yml', attempt.releaseDispatchedAt);
    if (found) {
      attempt.releaseRunId = found.id;
      attempt.knownRuns = [...(attempt.knownRuns ?? []), found.id].slice(-20);
      await ctx.saveInteg();
      ctx.log(msg('Release déjà demandée à l’essai précédent : suivie ({url})', { url: found.html_url }));
    }
  }
  if (attempt.releaseRunId && !ctx.resumed) {
    const previous = await gh.get(`${repo}/actions/runs/${attempt.releaseRunId}`);
    if (previous.status === 'completed' && previous.conclusion !== 'success') {
      // The failed run pushed no new version (failure before the bump): a new
      // run, on the default branch as it is now (with the fixes made since).
      // Else re-run the failed jobs: same version, never bumped twice.
      const pushed = !previous.head_sha || (await versionAt(previous.head_sha)) !== (await versionAt(branch));
      if (pushed) {
        await gh.post(`${repo}/actions/runs/${previous.id}/rerun-failed-jobs`, {});
        ctx.log(msg('Relance des jobs en échec de la release (même version)'));
        await sleep(ctx.config.publishPollMs);
      } else {
        attempt.releaseRunId = null;
        attempt.releaseDispatchedAt = null; // that failed run is not taken back again
        await ctx.saveInteg();
      }
    }
  }
  if (!attempt.releaseRunId && !asked) {
    since = new Date().toISOString();
    // Saved before asking: a lost answer or a restart does not start a second release.
    attempt.releaseDispatchedAt = since;
    await ctx.saveInteg();
    try {
      await gh.post(`${repo}/actions/workflows/release.yml/dispatches`, {
        ref: branch,
        inputs: { 'release-type': releaseType },
      });
    } catch (err) {
      if (err.status === 404) throw new Error(msg('Le workflow release.yml est absent du dépôt.'));
      throw err;
    }
    ctx.log(msg('Release « {type} » demandée', { type: releaseType }));
  }

  const run = await waitForRun(ctx, {
    workflow: 'release.yml',
    since,
    runId: attempt.releaseRunId,
    label: msg('Release'),
    timeoutMs: ctx.config.releaseTimeoutMs,
    ...(asked && { findMs: findAgainMs(ctx) }),
    onRun: async (r) => {
      attempt.releaseRunId = r.id;
      attempt.knownRuns = [...(attempt.knownRuns ?? []), r.id].slice(-20);
      await ctx.saveInteg();
    },
  });
  if (run.conclusion !== 'success') {
    const jobs = (await gh.get(`${repo}/actions/runs/${run.id}/jobs`)).jobs ?? [];
    throw new Error(
      msg('La release a échoué ({failure}) : {url}. Corrigez sur la branche principale si besoin, puis « Relancer ».', {
        failure: failedSteps(jobs) || run.conclusion,
        url: run.html_url,
      }),
    );
  }

  const manifest = JSON.parse((await gh.readFile(integ.owner, integ.repoName, 'gladys-assistant-integration.json', branch)) ?? '{}');
  // The commit of the release itself (its tag): the branch may have moved while the image was
  // built (pull request merged meanwhile), that work is not published yet.
  const tagged = manifest.version
    ? await gh.get(`${repo}/commits/${encodeURIComponent(`v${manifest.version}`)}`).catch(() => null)
    : null;
  const [head] = tagged?.sha ? [tagged] : await gh.get(`${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=1`).catch(() => []);
  const changelog = await gh.readFile(integ.owner, integ.repoName, 'CHANGELOG.md', branch).catch(() => null);
  // The first publication, kept across the later versions (« Statistiques »).
  integ.publishedAt ??= integ.release?.at ?? new Date().toISOString();
  integ.release = {
    version: manifest.version,
    // Commit of the release: a later « nouvelle version » without new commit is refused.
    sha: head?.sha ?? null,
    // What is new, for the « mise à jour » message of the forum.
    notes: changelogNotes(changelog, manifest.version),
    image: manifest.docker_image,
    runUrl: run.html_url,
    at: new Date().toISOString(),
    // Name and descriptions as Claude finished them: used in the « sorties » message.
    name: typeof manifest.name === 'string' ? manifest.name : null,
    description: manifest.description && typeof manifest.description === 'object' ? manifest.description : null,
  };
  integ.links = { ...integ.links, release: `https://github.com/${integ.owner}/${integ.repoName}/releases/tag/v${manifest.version}` };
  return { message: msg('Version {version} publiée (image {image}).', { version: manifest.version, image: manifest.docker_image }) };
}

// --- 4. public image ---------------------------------------------------------------------------

/** True when the image can be pulled without an account (anonymous token). */
export async function isImagePublic(config, image) {
  const match = /^ghcr\.io\/([^:]+):(.+)$/.exec(String(image ?? ''));
  if (!match) throw new Error(msg('Image inattendue : {image}', { image }));
  const [, path, tag] = match;
  const base = config.ghcrUrl;
  let token;
  try {
    token = (await fetchJson(`${base}/token?scope=repository:${path}:pull&service=ghcr.io`, { timeoutMs: config.httpTimeoutMs })).token;
  } catch (err) {
    if ([401, 403, 404].includes(err.status)) return false;
    throw err;
  }
  const res = await fetch(`${base}/v2/${path}/manifests/${encodeURIComponent(tag)}`, {
    method: 'HEAD',
    headers: {
      authorization: `Bearer ${token}`,
      accept: [
        'application/vnd.oci.image.index.v1+json',
        'application/vnd.docker.distribution.manifest.list.v2+json',
        'application/vnd.oci.image.manifest.v1+json',
        'application/vnd.docker.distribution.manifest.v2+json',
      ].join(', '),
    },
    signal: AbortSignal.timeout(config.httpTimeoutMs),
  });
  if (res.ok) return true;
  if ([401, 403, 404].includes(res.status)) return false;
  throw new Error(msg('ghcr.io a répondu {status}', { status: res.status }));
}

async function stepImage(ctx) {
  const { integ } = ctx;
  const image = integ.release?.image;
  if (!image) throw new Error(msg('Pas de release : relancez d’abord l’étape Release.'));
  if (await isImagePublic(ctx.config, image)) return { message: msg('{image} se télécharge sans compte.', { image }) };
  const owner = await ctx.gh.get(`/users/${integ.owner}`).catch(() => ({ type: 'User' }));
  const scope = owner.type === 'Organization' ? 'orgs' : 'users';
  const settings = `https://github.com/${scope}/${integ.owner}/packages/container/${integ.repoName.toLowerCase()}/settings`;
  integ.links = { ...integ.links, packageSettings: settings };
  throw new Error(
    msg('L’image {image} n’est pas téléchargeable sans compte. Rendez le paquet public (Danger Zone → Change visibility → Public) : {url} puis cliquez sur « Relancer ».', {
      image,
      url: settings,
    }),
  );
}

// --- 5. official topic ------------------------------------------------------------------------

async function stepTopic(ctx) {
  const { gh, integ } = ctx;
  const cfg = ctx.repoSettings.topics ?? {};
  const wip = cfg.wip ?? 'gladys-integration-wip';
  const official = cfg.official ?? 'gladys-assistant-integration';
  const current = (await gh.get(`${repoPath(integ)}/topics`)).names ?? [];
  if (current.includes(official) && !current.includes(wip)) {
    return { message: msg('Topic {topic} déjà présent : l’indexeur du store peut la trouver.', { topic: official }) };
  }
  const names = [official, ...current.filter((t) => t !== wip && t !== official)].slice(0, 20);
  await gh.put(`${repoPath(integ)}/topics`, { names });
  return {
    message: current.includes(wip)
      ? msg('Topic {topic} ajouté, {wip} retiré : l’indexeur du store peut la trouver.', { topic: official, wip })
      : msg('Topic {topic} ajouté : l’indexeur du store peut la trouver.', { topic: official }),
  };
}

// --- 6. store indexer ----------------------------------------------------------------------------

async function stepIndexer(ctx) {
  const { integ } = ctx;
  const slug = `${integ.owner}/${integ.repoName}`.toLowerCase();
  const since = integ.publishAttempt?.startedAt ?? 0;
  const rejected = (await fetchRejected(ctx.config)) ?? [];
  const refusal = (Array.isArray(rejected) ? rejected : []).find(
    (r) => String(r.store_slug).toLowerCase() === slug && new Date(r.checked_at) >= new Date(since),
  );
  if (refusal) {
    return { status: 'warning', message: msg('L’indexeur du store refuse l’intégration : {reason}', { reason: refusal.reason }) };
  }
  const index = await fetchStoreIndex(ctx.config);
  const entry = index.find((e) => e.slug.toLowerCase() === slug);
  if (entry) {
    integ.links = { ...integ.links, store: `${ctx.config.storeBaseUrl}/integrations/${slug.replace('/', '--')}.json` };
    if (entry.version && integ.release?.version && entry.version !== integ.release.version) {
      return {
        status: 'warning',
        message: msg('Le store montre encore la version {version} : l’indexeur n’a pas encore vu la {release}. Cliquez sur « Relancer » plus tard pour vérifier.', {
          version: entry.version,
          release: integ.release.version,
        }),
      };
    }
    return { message: entry.version ? msg('Visible dans le store en {version}.', { version: entry.version }) : msg('Visible dans le store.') };
  }
  return {
    status: 'warning',
    message: msg('Pas encore dans le store : l’indexeur n’est pas encore passé. Cliquez sur « Relancer » plus tard pour vérifier.'),
  };
}

// --- 7. forum announcement (batched) -----------------------------------------------------------

async function stepForumRelease(ctx) {
  const { integ } = ctx;
  if (integ.forum?.released?.version === integ.release?.version) {
    if (integ.forum?.released?.queued) return { message: msg('Sortie déjà envoyée au forum (message en attente de validation par un modérateur).') };
    return { message: msg('Sortie déjà annoncée (message n° {post}).', { post: integ.forum.released.postNumber }) };
  }
  integ.forum = { ...integ.forum, releaseQueuedAt: new Date().toISOString() };
  const auto = (ctx.settings?.forumAnnounce ?? 'auto') === 'auto';
  const update = Boolean(integ.forum?.released?.version);
  let message;
  if (!auto) {
    message = update
      ? msg('Ajoutée au prochain message « sorties » du forum (comme mise à jour) : à poster depuis « Mes intégrations ».')
      : msg('Ajoutée au prochain message « sorties » du forum : à poster depuis « Mes intégrations ».');
  } else if (update) {
    message = integ.batchId
      ? msg('Message « mise à jour » posté automatiquement à la fin, quand toutes les intégrations du lot seront publiées (sinon : depuis « Mes intégrations »).')
      : msg('Message « mise à jour » posté automatiquement à la fin (sinon : depuis « Mes intégrations »).');
  } else {
    message = integ.batchId
      ? msg('Message « sorties » posté automatiquement à la fin, quand toutes les intégrations du lot seront publiées (sinon : depuis « Mes intégrations »).')
      : msg('Message « sorties » posté automatiquement à la fin (sinon : depuis « Mes intégrations »).');
  }
  return { message };
}

export const PUBLISH_STEPS = [
  { id: 'pub-ready', title: msg('Vérifier que tout est prêt'), essential: true, run: stepReady },
  { id: 'pub-store-check', title: msg('Contrôle du store'), essential: true, run: stepStoreCheck },
  { id: 'pub-release', title: msg('Release (nouvelle version)'), essential: true, run: stepRelease },
  { id: 'pub-image', title: msg('Image téléchargeable sans compte'), essential: true, run: stepImage },
  { id: 'pub-topic', title: msg('Topic officiel du store'), essential: true, run: stepTopic },
  { id: 'pub-indexer', title: msg('Indexeur du store'), run: stepIndexer },
  { id: 'pub-forum', title: msg('Annonce de la sortie (par lot)'), run: stepForumRelease },
];
