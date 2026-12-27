// -----------------------------------------------------------------------------
// The launch steps. Each one can be run again without breaking anything
// (it checks what already exists first). A failing essential step stops the
// launch; a failing non-essential step only gives a warning.
//
// ctx: { integ, gh, dryRun, config, settings, secrets, repoSettings, deps,
//        template: { owner, repo }, log(message), db }
// A step returns { status?: 'done' | 'warning' | 'skipped', message, data? }.
// -----------------------------------------------------------------------------

import { sealSecret } from '../crypto.js';
import { checkName } from './checks.js';
import { SOURCE_FILES, buildFiles, dockerImage } from './files.js';
import { isTrackingIssueTitle, issueBody, issueTitle } from './texts.js';
import { DEFAULT_SETTINGS, parseLogins, parseTopics } from '../settings.js';
import { mergeSettings, readReference } from './reference.js';
import { inLang, msg } from '../i18n.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Language of the texts written on GitHub (Réglages → « Langue des textes publiés sur GitHub »). */
const githubLang = (ctx) => (ctx.settings?.githubLang === 'en' ? 'en' : 'fr');

/** The message, after « Simulation : » in simulation mode. */
const sim = (ctx, message) => (ctx.dryRun ? msg('Simulation : {message}', { message }) : message);

/**
 * Repository options and CI source: config/repo-settings.json, or the reference
 * repository chosen at launch (read once per run, notes logged once: `ctx.shared`
 * goes from one step to the next).
 */
async function effective(ctx) {
  const name = ctx.integ.referenceRepo;
  if (!name) return { settings: ctx.repoSettings, source: 'config/repo-settings.json', ref: null };
  ctx.shared.reference ??= readReference(ctx.gh, name).then((ref) => {
    for (const note of ref.notes) ctx.log(msg('Dépôt de référence : {note}', { note }));
    return ref;
  });
  let ref;
  try {
    ref = await ctx.shared.reference;
  } catch (err) {
    ctx.shared.reference = null; // read again by the next step
    throw err;
  }
  return { settings: mergeSettings(ctx.repoSettings, ref), source: msg('dépôt de référence {repo}', { repo: name }), ref };
}
const repoPath = (integ) => `/repos/${integ.owner}/${integ.repoName}`;
const repoUrl = (integ) => `https://github.com/${integ.owner}/${integ.repoName}`;

function setLinks(integ) {
  const url = repoUrl(integ);
  integ.links = {
    ...integ.links,
    repo: url,
    actions: `${url}/actions`,
    codespaces: `https://codespaces.new/${integ.owner}/${integ.repoName}`,
  };
}

// --- 1. name ---------------------------------------------------------------------

async function stepCheckName(ctx) {
  const { integ } = ctx;
  if (integ.repoCreated) {
    return { message: msg('Nom déjà réservé : le dépôt a été créé par ce lancement.') };
  }
  const report = await checkName(
    {
      displayName: integ.displayName,
      repoName: integ.repoName,
      owner: integ.owner,
      ideaKey: integ.ideaKey,
      forumUser: ctx.forumUser,
    },
    ctx.deps,
  );
  for (const c of report.checks) {
    const vars = { label: c.label, message: c.message };
    ctx.log(c.ok === true ? msg('{label} : OK — {message}', vars) : c.ok === false ? msg('{label} : PRIS — {message}', vars) : msg('{label} : inconnu — {message}', vars));
  }
  if (report.conflicts) {
    const taken = report.checks.filter((c) => c.ok === false).map((c) => `${c.label} (${c.message})`);
    throw new Error(msg('Nom déjà pris : {taken}', { taken: taken.join(' ; ') }));
  }
  if (report.unknown) {
    if (report.checks.find((c) => c.source === 'github').ok !== true) {
      throw new Error(msg('Impossible de vérifier GitHub : le dépôt pourrait déjà exister.'));
    }
    return { status: 'warning', message: msg('Nom libre, mais une source n’a pas pu être vérifiée.'), data: report };
  }
  if (report.similar) {
    // The message of the « Intégrations proches » check, in lower case after « mais ».
    const { close } = report.checks.find((c) => c.warn);
    return {
      status: 'warning',
      message: msg('Nom libre, mais proche de « {name} » ({where}) : vérifiez que ce n’est pas la même chose (journal).', close),
      data: report,
    };
  }
  if (report.mentions) {
    return {
      status: 'warning',
      message: msg('Nom libre, mais cité dans le sujet des intégrations du forum : lisez ces messages (journal).'),
      data: report,
    };
  }
  return { message: msg('Nom libre partout (tracker, store, forum, GitHub).'), data: report };
}

// --- 2. repository -----------------------------------------------------------------

async function copyTemplateWithGitData(ctx, template, { create = true } = {}) {
  const { gh, integ } = ctx;
  const t = `/repos/${ctx.template.owner}/${ctx.template.repo}`;
  const tree = await gh.get(`${t}/git/trees/${template.default_branch}?recursive=1`);
  if (tree.truncated) throw new Error(msg('Arbre du modèle trop grand pour être copié par l’API.'));
  const blobs = tree.tree.filter((e) => e.type === 'blob');
  ctx.log(msg('Copie du modèle par l’API Git Data : {count} fichiers', { count: blobs.length }));

  if (create) {
    const owner = await gh.get(`/users/${integ.owner}`);
    const createPath = owner.type === 'Organization' ? `/orgs/${integ.owner}/repos` : '/user/repos';
    const { data: repo } = await askForRepo(ctx, 'copy', () =>
      gh.post(
        createPath,
        { name: integ.repoName, description: integ.description.en, private: false, auto_init: true },
        { simulate: () => ({ html_url: repoUrl(integ), default_branch: 'main' }) },
      ),
    );
    integ.defaultBranch = repo.default_branch || 'main';
    if (ctx.dryRun) return;
    integ.repoCreated = true;
    integ.copyMode = true;
    integ.repoPending = null;
    await ctx.saveInteg();
  }
  const head = await waitForBranch(ctx, integ.defaultBranch);

  const entries = [];
  for (const blob of blobs) {
    const source = await gh.get(`${t}/git/blobs/${blob.sha}`);
    const { data } = await gh.post(`${repoPath(integ)}/git/blobs`, {
      content: source.content.replace(/\n/g, ''),
      encoding: 'base64',
    });
    entries.push({ path: blob.path, mode: blob.mode, type: 'blob', sha: data.sha });
  }
  const { data: newTree } = await gh.post(`${repoPath(integ)}/git/trees`, { tree: entries });
  const { data: commit } = await gh.post(`${repoPath(integ)}/git/commits`, {
    message: `Initial commit from ${ctx.template.owner}/${ctx.template.repo}`,
    tree: newTree.sha,
    parents: [head],
  });
  await gh.patch(`${repoPath(integ)}/git/refs/heads/${integ.defaultBranch}`, { sha: commit.sha, force: true });
}

/**
 * Asks GitHub to create the repository. Said (and saved) just before: when the answer is
 * lost (timeout, restart), « Relancer » knows the repository there is this one. Refused by
 * GitHub (4xx): nothing was created, a repository found there later is someone's own.
 */
async function askForRepo(ctx, mode, send) {
  if (ctx.dryRun) return send();
  const { integ } = ctx;
  const before = integ.repoPending ?? null; // an earlier answer lost: still not known
  integ.repoPending = { at: new Date().toISOString(), mode };
  await ctx.saveInteg();
  try {
    return await send();
  } catch (err) {
    if (err.status >= 400 && err.status < 500) {
      integ.repoPending = before;
      await ctx.saveInteg();
    }
    throw err;
  }
}

async function stepCreateRepo(ctx) {
  const { gh, integ } = ctx;
  // Asked at the previous try, answer lost: the repository is there, it is ours.
  if (!integ.repoCreated && integ.repoPending && !ctx.dryRun && (await gh.exists(repoPath(integ)))) {
    const repo = await gh.get(repoPath(integ));
    integ.defaultBranch = repo.default_branch || integ.defaultBranch || 'main';
    integ.repoCreated = true;
    integ.copyMode = integ.repoPending.mode === 'copy';
    integ.repoPending = null;
    await ctx.saveInteg();
    ctx.log(msg('Dépôt créé à l’essai précédent (réponse de GitHub perdue) : repris'));
  }
  if (integ.repoCreated && (await gh.exists(repoPath(integ)))) {
    setLinks(integ);
    const branch = integ.defaultBranch || 'main';
    const manifest = await gh.readFile(integ.owner, integ.repoName, 'gladys-assistant-integration.json', branch);
    if (!manifest && integ.copyMode) {
      ctx.log(msg('Le dépôt existe mais la copie du modèle n’est pas finie : reprise'));
      const template = await gh.get(`/repos/${ctx.template.owner}/${ctx.template.repo}`);
      await copyTemplateWithGitData(ctx, template, { create: false });
      return { message: msg('Copie du modèle terminée : {url}', { url: repoUrl(integ) }) };
    }
    return { message: msg('Dépôt déjà créé : {url}', { url: repoUrl(integ) }) };
  }
  if (!ctx.dryRun && (await gh.exists(repoPath(integ)))) {
    throw new Error(msg('Le dépôt {repo} existe déjà (pas créé par ce lancement).', { repo: `${integ.owner}/${integ.repoName}` }));
  }

  const t = `/repos/${ctx.template.owner}/${ctx.template.repo}`;
  const template = await gh.get(t);
  integ.templateBranch = template.default_branch;

  if (template.is_template) {
    const { data } = await askForRepo(ctx, 'generate', () =>
      gh.post(
        `${t}/generate`,
        {
          owner: integ.owner,
          name: integ.repoName,
          description: integ.description.en,
          include_all_branches: false,
          private: false,
        },
        { simulate: () => ({ html_url: repoUrl(integ), default_branch: template.default_branch }) },
      ),
    );
    integ.defaultBranch = data.default_branch || template.default_branch;
    ctx.log(msg('Dépôt généré depuis le modèle {template}', { template: `${ctx.template.owner}/${ctx.template.repo}` }));
  } else {
    ctx.log(msg('Le dépôt modèle n’est pas marqué « template » sur GitHub : copie par l’API Git Data'));
    await copyTemplateWithGitData(ctx, template);
  }
  if (!ctx.dryRun) {
    integ.repoCreated = true;
    integ.repoPending = null;
  }
  setLinks(integ);
  return {
    message: ctx.dryRun
      ? msg('Simulation : dépôt public créé : {url}', { url: repoUrl(integ) })
      : msg('Dépôt public créé : {url}', { url: repoUrl(integ) }),
  };
}

// --- 3. default branch ---------------------------------------------------------------

async function waitForBranch(ctx, branch) {
  const deadline = Date.now() + ctx.config.branchWaitMs;
  for (let attempt = 1; ; attempt += 1) {
    const { status, data } = await ctx.gh.request(
      'GET',
      `${repoPath(ctx.integ)}/git/ref/heads/${encodeURIComponent(branch)}`,
      { allow: [404, 409] },
    );
    if (status === 200) return data.object.sha;
    if (Date.now() > deadline) {
      throw new Error(msg('La branche {branch} n’existe toujours pas après {seconds} s.', { branch, seconds: Math.round(ctx.config.branchWaitMs / 1000) }));
    }
    if (attempt === 1) ctx.log(msg('Attente de la branche {branch}…', { branch }));
    await sleep(ctx.config.branchPollMs);
  }
}

async function stepWaitBranch(ctx) {
  const branch = ctx.integ.defaultBranch || 'main';
  if (ctx.dryRun) return { message: msg('Simulation : branche {branch} considérée comme prête.', { branch }) };
  const sha = await waitForBranch(ctx, branch);
  return { message: msg('Branche {branch} prête ({sha}).', { branch, sha: sha.slice(0, 7) }) };
}

// --- 4. personalization commit ---------------------------------------------------------

async function stepCustomize(ctx) {
  const { gh, integ } = ctx;
  const branch = integ.defaultBranch || 'main';
  // In simulation the repository does not exist: read the template instead.
  const [owner, repo, readRef] = ctx.dryRun
    ? [ctx.template.owner, ctx.template.repo, integ.templateBranch || branch]
    : [integ.owner, integ.repoName, branch];

  const sources = {};
  for (const path of SOURCE_FILES) sources[path] = await gh.readFile(owner, repo, path, readRef);

  const current = sources['gladys-assistant-integration.json']
    ? JSON.parse(sources['gladys-assistant-integration.json'])
    : null;
  if (
    !ctx.dryRun &&
    current?.name === integ.displayName &&
    current?.docker_image === dockerImage(integ.owner, integ.repoName, current.version)
  ) {
    // Done by a first try whose answer was lost: its commit is still told, the
    // publication compares with it (nothing developed since).
    return {
      message: msg('Déjà personnalisé (manifeste à jour).'),
      ...(integ.customizeCommit ? { data: { commit: integ.customizeCommit } } : {}),
    };
  }

  // Reference repository: its CI replaces the template's (same names), the
  // other workflows are added.
  const { ref: reference } = await effective(ctx);
  const refFiles = reference?.files ?? {};
  const CI = '.github/workflows/ci.yml';
  if (refFiles[CI]) sources[CI] = refFiles[CI];
  const { files } = buildFiles(integ, sources, branch, { lang: githubLang(ctx) });
  for (const [path, content] of Object.entries(refFiles)) {
    if (!(path in files)) files[path] = content;
  }
  if (reference) {
    const names = Object.keys(refFiles);
    ctx.log(
      names.length
        ? msg('CI copiée depuis {repo} : {files}', { repo: reference.fullName, files: names.join(', ') })
        : msg('CI copiée depuis {repo} : aucun fichier', { repo: reference.fullName }),
    );
  }
  const list = Object.entries(files).map(([path, content]) => ({ path, size: Buffer.byteLength(content) }));
  for (const f of list) ctx.log(msg('{path} ({size} octets)', f));

  if (ctx.dryRun) {
    const preview = Object.fromEntries(Object.entries(files).filter(([path]) => path !== 'package-lock.json'));
    return {
      message: msg('Simulation : un commit de {count} fichiers serait poussé sur {branch}.', { count: list.length, branch }),
      data: { files: list, preview },
    };
  }

  const base = `${repoPath(integ)}/git`;
  const ref = await gh.get(`${base}/ref/heads/${encodeURIComponent(branch)}`);
  const parent = await gh.get(`${base}/commits/${ref.object.sha}`);
  const { data: tree } = await gh.post(`${base}/trees`, {
    base_tree: parent.tree.sha,
    tree: Object.entries(files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })),
  });
  const { data: commit } = await gh.post(`${base}/commits`, {
    message: `Personalize the integration: ${integ.displayName}\n\nGenerated by External Integration Studio.`,
    tree: tree.sha,
    parents: [ref.object.sha],
  });
  integ.customizeCommit = commit.sha; // before the push: its answer may be lost
  await ctx.saveInteg();
  await gh.patch(`${base}/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha });
  return {
    message: msg('Commit {sha} : {count} fichiers personnalisés.', { sha: commit.sha.slice(0, 7), count: list.length }),
    data: { files: list, commit: commit.sha },
  };
}

// --- 5 to 10. repository settings ---------------------------------------------------------

async function stepRepoSettings(ctx) {
  const { settings: all, source } = await effective(ctx);
  const { security_and_analysis: security, ...settings } = all.repository ?? {};
  await ctx.gh.patch(repoPath(ctx.integ), settings);
  if (security) {
    // Separate call: a plan or an organization policy may refuse it alone.
    try {
      await ctx.gh.patch(repoPath(ctx.integ), { security_and_analysis: security });
    } catch (err) {
      return {
        status: 'warning',
        message: msg('Réglages appliqués, sauf la détection des secrets : {error}', { error: err.message }),
      };
    }
  }
  return { message: sim(ctx, msg('Réglages appliqués ({source}).', { source })) };
}

async function stepSecurity(ctx) {
  const { settings, source } = await effective(ctx);
  const wanted = settings.security ?? {};
  const calls = [
    ['vulnerability_alerts', 'vulnerability-alerts', msg('alertes de vulnérabilité')],
    ['automated_security_fixes', 'automated-security-fixes', msg('correctifs automatiques')],
    ['private_vulnerability_reporting', 'private-vulnerability-reporting', msg('signalement privé')],
  ];
  const failed = [];
  for (const [key, path, label] of calls) {
    if (wanted[key] === false) continue;
    try {
      await ctx.gh.put(`${repoPath(ctx.integ)}/${path}`);
      if (!ctx.dryRun) ctx.log(msg('Activé : {label}', { label }));
    } catch (err) {
      failed.push(`${label} (${err.message})`);
    }
  }
  if (failed.length) return { status: 'warning', message: msg('Non activé : {failures}', { failures: failed.join(' ; ') }) };
  const on = calls.filter(([key]) => wanted[key] !== false).map(([, , label]) => label);
  let message;
  if (!on.length) message = msg('Activé : rien ({source}).', { source });
  // The usual case (all three) as one sentence; else the labels listed.
  else if (on.length === calls.length) message = msg('Activé : alertes de vulnérabilité, correctifs automatiques, signalement privé ({source}).', { source });
  else message = msg('Activé : {labels} ({source}).', { labels: on.join(', '), source });
  return { message: sim(ctx, message) };
}

async function stepActionsPermissions(ctx) {
  const { settings, source } = await effective(ctx);
  const body = {
    default_workflow_permissions: 'read',
    can_approve_pull_request_reviews: true,
    ...settings.actions,
  };
  // The app opens Claude's pull requests (with the user's token). Kept on all the same,
  // whatever the reference repository says: a repository whose CLAUDE.md is older still
  // has Claude open them itself (claude.yml, GITHUB_TOKEN), refused by GitHub otherwise.
  const forced = Boolean(ctx.integ.claude && !body.can_approve_pull_request_reviews);
  if (forced) body.can_approve_pull_request_reviews = true;
  await ctx.gh.put(`${repoPath(ctx.integ)}/actions/permissions/workflow`, body);
  const vars = { permissions: body.default_workflow_permissions, source };
  let message;
  if (forced) {
    message = msg('Jeton des workflows : {permissions}, création et approbation des PR par les Actions autorisées ({source} ; autorisées quand même : Claude ouvre ses pull requests).', vars);
  } else if (body.can_approve_pull_request_reviews) {
    message = msg('Jeton des workflows : {permissions}, création et approbation des PR par les Actions autorisées ({source}).', vars);
  } else {
    message = msg('Jeton des workflows : {permissions}, création et approbation des PR par les Actions interdites ({source}).', vars);
  }
  return { message: sim(ctx, message) };
}

async function stepTopics(ctx) {
  const { gh, integ } = ctx;
  const cfg = ctx.repoSettings.topics ?? {};
  const launch = cfg.launch ?? [cfg.official ?? 'gladys-assistant-integration'];
  let existing = [];
  if (!ctx.dryRun) existing = (await gh.get(`${repoPath(integ)}/topics`)).names ?? [];
  const names = [
    ...new Set([...existing.filter((t) => t !== cfg.wip), ...launch, ...(cfg.extra ?? []), ...parseTopics(ctx.settings.extraTopics)]),
  ].slice(0, 20);
  await gh.put(`${repoPath(integ)}/topics`, { names });
  return { message: sim(ctx, msg('Topics : {topics}', { topics: names.join(', ') })) };
}

// GitHub's API has three modes only: the "Custom" choice (Issues, Pull requests,
// Releases, Security alerts…) is not available outside github.com.
async function stepWatch(ctx) {
  const mode = ctx.settings.watch ?? DEFAULT_SETTINGS.watch;
  const path = `${repoPath(ctx.integ)}/subscription`;
  // A fine-grained token cannot change a subscription (its "Watching" permission
  // only lists them): nothing to try, the reminder of « Mes intégrations » says what to do.
  if (String(ctx.gh.token ?? '').startsWith('github_pat_')) {
    ctx.integ.watchMode = 'manual';
    return {
      status: 'skipped',
      message:
        msg('Jeton fine-grained : GitHub ne permet pas de régler le suivi avec ce type de jeton. Le dépôt garde le suivi par défaut ; réglez « Watch → Custom » à la main (rappel dans « Mes intégrations »).'),
    };
  }
  ctx.integ.watchMode = mode;
  if (mode === 'custom') {
    // Not watched; the issues and pull requests are subscribed one by one (src/live/threads.js).
    await ctx.gh.delete(path, { allow: [404] });
    ctx.integ.watchedUpTo ??= 0;
    return {
      message: sim(
        ctx,
        msg('Suivi : issues et pull requests seulement (abonnement à chacune, vérifié toutes les 30 minutes). Les alertes de sécurité s’activent à la main : rappel dans « Mes intégrations ».'),
      ),
    };
  }
  if (mode === 'participating') {
    await ctx.gh.delete(path, { allow: [404] });
    return { message: sim(ctx, msg('Suivi : participation et @mentions seulement (Watch retiré).')) };
  }
  if (mode === 'ignore') {
    await ctx.gh.put(path, { subscribed: false, ignored: true });
    return { message: sim(ctx, msg('Suivi : notifications ignorées.')) };
  }
  await ctx.gh.put(path, { subscribed: true, ignored: false });
  return { message: sim(ctx, msg('Suivi : toute l’activité (Watch).')) };
}

// --- collaborators -----------------------------------------------------------------------------

async function stepCollaborators(ctx) {
  const { gh, integ } = ctx;
  const settings = { ...DEFAULT_SETTINGS, ...ctx.settings };
  const permission = settings.collaboratorPermission;
  const me = ctx.dryRun ? '' : String((await gh.get('/user').catch(() => null))?.login ?? '').toLowerCase();
  const logins = parseLogins(settings.collaborators).filter(
    (l) => l.toLowerCase() !== integ.owner.toLowerCase() && l.toLowerCase() !== me,
  );
  if (!logins.length) return { status: 'skipped', message: msg('Aucun collaborateur à inviter (page Réglages).') };
  const invited = [];
  const already = [];
  const failed = [];
  for (const login of logins) {
    try {
      const { status } = await gh.put(`${repoPath(integ)}/collaborators/${encodeURIComponent(login)}`, { permission });
      (status === 204 ? already : invited).push(login);
    } catch (err) {
      failed.push(`${login} (${err.message})`);
    }
  }
  return {
    status: failed.length ? 'warning' : 'done',
    message: collaboratorsMessage(Boolean(ctx.dryRun), { invited, already, failed, permission }),
  };
}

/**
 * « Invitation envoyée à a · déjà collaborateurs : b · échec : c (droit : push). »: one
 * whole sentence for each case (translated as a whole in the interface).
 */
function collaboratorsMessage(dryRun, { invited, already, failed, permission }) {
  const vars = { invited: invited.join(', '), already: already.join(', '), failed: failed.join(' ; '), permission };
  const [i, a, f] = [invited.length > 0, already.length > 0, failed.length > 0];
  if (i && dryRun) {
    if (a && f) return msg('Simulation : invitation envoyée à {invited} · déjà collaborateurs : {already} · échec : {failed} (droit : {permission}).', vars);
    if (a) return msg('Simulation : invitation envoyée à {invited} · déjà collaborateurs : {already} (droit : {permission}).', vars);
    if (f) return msg('Simulation : invitation envoyée à {invited} · échec : {failed} (droit : {permission}).', vars);
    return msg('Simulation : invitation envoyée à {invited} (droit : {permission}).', vars);
  }
  if (i) {
    if (a && f) return msg('Invitation envoyée à {invited} · déjà collaborateurs : {already} · échec : {failed} (droit : {permission}).', vars);
    if (a) return msg('Invitation envoyée à {invited} · déjà collaborateurs : {already} (droit : {permission}).', vars);
    if (f) return msg('Invitation envoyée à {invited} · échec : {failed} (droit : {permission}).', vars);
    return msg('Invitation envoyée à {invited} (droit : {permission}).', vars);
  }
  if (a && f) return msg('Déjà collaborateurs : {already} · échec : {failed} (droit : {permission}).', vars);
  if (a) return msg('Déjà collaborateurs : {already} (droit : {permission}).', vars);
  return msg('Échec : {failed} (droit : {permission}).', vars);
}

/** Description of a label: those of config/repo-settings.json in `lang`, the others as written. */
function labelDescription(lang, text) {
  const known = {
    'Travail confié à Claude': inLang(lang, 'Travail confié à Claude'),
    'Développement en cours': inLang(lang, 'Développement en cours'),
    'Prêt pour le store Gladys': inLang(lang, 'Prêt pour le store Gladys'),
  };
  return Object.hasOwn(known, text) ? known[text] : text;
}

async function stepLabels(ctx) {
  const { settings, source } = await effective(ctx);
  const lang = githubLang(ctx);
  // Names stay as they are (the app finds its labels by name); descriptions in the GitHub language.
  const labels = (settings.labels ?? []).map((l) => ({ ...l, ...(l.description ? { description: labelDescription(lang, l.description) } : {}) }));
  for (const label of labels) {
    const { status } = await ctx.gh.post(`${repoPath(ctx.integ)}/labels`, label, { allow: [422] });
    if (status === 422) {
      await ctx.gh.patch(`${repoPath(ctx.integ)}/labels/${encodeURIComponent(label.name)}`, {
        color: label.color,
        description: label.description,
      });
      ctx.log(msg('Étiquette mise à jour : {label}', { label: label.name }));
    } else if (!ctx.dryRun) {
      ctx.log(msg('Étiquette créée : {label}', { label: label.name }));
    }
  }
  return { message: sim(ctx, msg('Étiquettes : {labels} ({source}).', { labels: labels.map((l) => l.name).join(', '), source })) };
}

// --- 11. Claude secret ------------------------------------------------------------------------

async function stepClaudeSecret(ctx) {
  const token = ctx.secrets.claudeToken;
  if (!ctx.integ.claude || !token) {
    return { status: 'skipped', message: msg('Sautée : aucun jeton Claude réglé.') };
  }
  const path = `${repoPath(ctx.integ)}/actions/secrets`;
  if (ctx.dryRun) {
    ctx.log(msg('Simulation : GET {path} puis chiffrement libsodium', { path: `${path}/public-key` }));
    await ctx.gh.put(`${path}/CLAUDE_CODE_OAUTH_TOKEN`, {});
    return { message: msg('Simulation : secret CLAUDE_CODE_OAUTH_TOKEN enregistré.') };
  }
  const key = await ctx.gh.get(`${path}/public-key`);
  const encrypted = await sealSecret(key.key, token);
  await ctx.gh.put(`${path}/CLAUDE_CODE_OAUTH_TOKEN`, { encrypted_value: encrypted, key_id: key.key_id });
  return { message: msg('Secret CLAUDE_CODE_OAUTH_TOKEN enregistré (chiffré).') };
}

// --- 12. forum announcement (batched) ------------------------------------------------------
// No topic per integration: launches are announced together, in one
// "Je prends :" reply of the community topic, from "Mes intégrations".

async function stepForumBatch(ctx) {
  const { integ } = ctx;
  if (integ.forum?.announced?.queued) return { message: msg('Déjà envoyée au forum (message en attente de validation par un modérateur).') };
  if (integ.forum?.announced) {
    return { message: msg('Déjà annoncée sur le forum (message n° {post}).', { post: integ.forum.announced.postNumber }) };
  }
  if (ctx.dryRun) {
    return { message: msg('Simulation : serait ajoutée au prochain message « Je prends » du forum.') };
  }
  integ.forum = { ...integ.forum, queuedAt: integ.forum?.queuedAt ?? new Date().toISOString() };
  return {
    status: (ctx.settings.forumAnnounce ?? DEFAULT_SETTINGS.forumAnnounce) === 'auto' ? 'warning' : 'done',
    message: msg('Pas encore annoncée : le message « Je prends » est à poster depuis « Mes intégrations » (compte du forum non connecté, ou envoi en échec).'),
  };
}

// --- 13. tracking issue -----------------------------------------------------------------------

async function stepTrackingIssue(ctx) {
  const { gh, integ } = ctx;
  if (integ.issueNumber && !ctx.dryRun) {
    const { status } = await gh.request('GET', `${repoPath(integ)}/issues/${integ.issueNumber}`, { allow: [404] });
    if (status === 200) return { message: msg('Issue déjà créée : #{number}', { number: integ.issueNumber }) };
  }
  const wanted = Boolean(integ.claude && ctx.secrets.claudeToken);
  // Its secret not saved (permission missing…): calling Claude now would only make a failed run.
  const noSecret = wanted && ['warning', 'error'].includes(integ.steps?.['claude-secret']?.status);
  const claude = wanted && !noSecret;
  const lang = githubLang(ctx);
  // Retry after a timeout or a restart: the issue may have been created all the same
  // (and @claude already called). Taken back instead of posting a second one.
  if (!ctx.dryRun) {
    const list = await gh.get(`${repoPath(integ)}/issues?state=all&sort=created&direction=asc&per_page=100`);
    const same = (Array.isArray(list) ? list : []).find((i) => !i.pull_request && isTrackingIssueTitle(i.title, integ.displayName));
    if (same) {
      integ.issueNumber = same.number;
      integ.links = { ...integ.links, issue: same.html_url };
      return { message: msg('Issue déjà créée à l’essai précédent : #{number}', { number: same.number }) };
    }
  }
  const labels = ['en cours', ...(claude ? ['claude'] : [])];
  const { data } = await gh.post(
    `${repoPath(integ)}/issues`,
    {
      title: issueTitle(integ.displayName, lang),
      body: issueBody({ ...integ, claude, lang }),
      labels,
    },
    { simulate: () => ({ number: 1, html_url: `${repoUrl(integ)}/issues/1` }) },
  );
  if (!ctx.dryRun) integ.issueNumber = data.number;
  integ.links = { ...integ.links, issue: data.html_url };
  const vars = { number: data.number };
  if (noSecret) {
    return {
      status: 'warning',
      message: msg('Issue #{number} créée sans appeler Claude : son secret n’est pas enregistré. Relancez l’étape « Secret Claude », puis écrivez-lui de développer l’intégration (onglet « Développement »).', vars),
    };
  }
  let message;
  if (ctx.dryRun) {
    message = claude ? msg('Simulation : issue #{number} créée, Claude est sollicité (@claude).', vars) : msg('Simulation : issue #{number} créée.', vars);
  } else {
    message = claude ? msg('Issue #{number} créée, Claude est sollicité (@claude).', vars) : msg('Issue #{number} créée.', vars);
  }
  return { message };
}

// --- 14. local reservation ---------------------------------------------------------------------

async function stepReservation(ctx) {
  const { integ } = ctx;
  const repo = `${integ.owner}/${integ.repoName}`;
  if (ctx.dryRun) return { message: msg('Simulation : {name} n’est pas réservée (rien n’a été créé).', { name: integ.displayName }) };
  await ctx.db.update((state) => {
    state.reservations = state.reservations.filter((r) => r.integrationId !== integ.id && r.repo !== repo);
    state.reservations.push({
      integrationId: integ.id,
      ideaKey: integ.ideaKey ?? null,
      name: integ.displayName,
      repo,
      categories: integ.categories,
      createdAt: new Date().toISOString(),
    });
  });
  ctx.onReservation?.();
  return { message: msg('L’idée passe « En cours » dans l’appli, en attendant le tracker.') };
}

// --- list -----------------------------------------------------------------------------------------

/**
 * option: key of the form checkbox that enables the step (always on when absent).
 * OPTIONS[].default: false for a checkbox unchecked unless asked for.
 */
export const STEPS = [
  { id: 'check-name', title: msg('Vérifier que le nom est libre'), essential: true, run: stepCheckName },
  { id: 'create-repo', title: msg('Créer le dépôt public'), essential: true, run: stepCreateRepo },
  { id: 'wait-branch', title: msg('Attendre la branche par défaut'), essential: true, run: stepWaitBranch },
  { id: 'customize', title: msg('Personnaliser (un seul commit)'), essential: true, run: stepCustomize },
  { id: 'repo-settings', title: msg('Réglages du dépôt'), option: 'settings', run: stepRepoSettings },
  { id: 'security', title: msg('Sécurité'), option: 'security', run: stepSecurity },
  { id: 'actions', title: msg('Permissions des Actions'), option: 'actionsPermissions', run: stepActionsPermissions },
  { id: 'topics', title: msg('Topics'), option: 'topics', run: stepTopics },
  { id: 'watch', title: msg('Suivi du dépôt (Watch)'), option: 'watch', run: stepWatch },
  { id: 'collaborators', title: msg('Inviter les collaborateurs'), option: 'collaborators', run: stepCollaborators },
  { id: 'labels', title: msg('Étiquettes'), option: 'labels', run: stepLabels },
  { id: 'claude-secret', title: msg('Secret Claude'), option: 'claude', run: stepClaudeSecret },
  { id: 'forum', title: msg('Annonce sur le forum (par lot)'), option: 'forum', run: stepForumBatch },
  { id: 'issue', title: msg('Issue de suivi'), option: 'issue', run: stepTrackingIssue },
  { id: 'reservation', title: msg('Réservation locale'), essential: true, run: stepReservation },
];

export const OPTIONS = [
  { key: 'settings', label: msg('Appliquer les réglages du dépôt (squash, auto-merge, détection des secrets…)') },
  // Off by default: the automatic fixes open Dependabot pull requests on every new repository.
  { key: 'security', label: msg('Activer les alertes et correctifs de sécurité (Dependabot)'), default: false },
  { key: 'actionsPermissions', label: msg('Régler les permissions des GitHub Actions') },
  { key: 'topics', label: msg('Ajouter le topic gladys-assistant-integration') },
  { key: 'watch', label: msg('Régler le suivi du dépôt (Watch, voir Réglages)') },
  { key: 'collaborators', label: msg('Inviter les collaborateurs (voir Réglages)') },
  { key: 'labels', label: msg('Créer les étiquettes claude, en cours, publication') },
  { key: 'claude', label: msg('Confier le développement à Claude (workflow, secret, @claude)') },
  { key: 'forum', label: msg('Annoncer sur le forum (« Je prends » : automatique avant le lancement, ou depuis « Mes intégrations », selon Réglages)') },
  { key: 'issue', label: msg('Créer l’issue de suivi avec la check-list') },
];
