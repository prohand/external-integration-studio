// -----------------------------------------------------------------------------
// « Statistiques », and the GitHub Actions of the repositories behind the reference.
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { Cache } from '../cache.js';
import { withSource } from '../github.js';
import { APP_WORKFLOWS } from '../launch/reference.js';
import { WORKFLOWS, actionsBehind, wantedVersions, withWantedVersions } from '../live/actions.js';
import { computeStats } from '../stats.js';
import { ApiError } from '../web.js';
import { inLang, msg, msgn } from '../i18n.js';

export const ACTIONS_BRANCH = 'studio/actions-a-jour';
// Commits made by updateActions(), in French or in English.
const OWN_COMMIT = /^ci: [\w-]+\.yml, (?:actions à jour|actions updated) \(/;
const UPDATE_MAX = 10; // repositories per request (the page sends them by packs)

/** @param {object} app - what the parts share (see ../app.js) */
export function installInsights(app) {
  const { auth, config, db, ghFor, patchInteg, realInteg, router } = app;

  // --- « Statistiques »: from the state only, no call to GitHub ---
  router.get('/api/stats', () => computeStats(db.read().integrations));

  // --- actions behind the reference ---------------------------------------------------
  // Read with GraphQL (20 repositories a call, its own quota), kept 30 minutes.
  const driftCache = new Cache(30 * 60_000);
  const referenceName = () => db.state.settings?.referenceRepo || `${config.template.owner}/${config.template.repo}`;
  // In first development, the workflows were just written from the reference, and Claude is at work.
  const eligible = (i) => !i.simulate && i.repoCreated && (i.release || i.imported);

  /** The versions wanted: the workflows of the reference (not the ones the app writes itself). */
  async function readWanted(gh) {
    const [owner, name] = referenceName().split('/');
    const dir = await gh.request('GET', `/repos/${owner}/${name}/contents/.github/workflows`, { allow: [404] });
    const entries = dir.status === 404 || !Array.isArray(dir.data) ? [] : dir.data;
    const texts = [];
    for (const entry of entries) {
      const path = `.github/workflows/${entry.name}`;
      if (entry.type !== 'file' || !/\.ya?ml$/.test(entry.name) || APP_WORKFLOWS.includes(path)) continue;
      const text = await gh.readFile(owner, name, path);
      if (text !== null) texts.push(text);
    }
    return wantedVersions(texts);
  }

  async function readDrift(userId) {
    const wanted = await readWanted(ghFor(userId));
    const list = db.read().integrations.filter(eligible);
    const byClient = new Map();
    for (const integ of list) {
      const gh = ghFor(integ.launchedBy?.id);
      if (!byClient.has(gh)) byClient.set(gh, []);
      byClient.get(gh).push(integ);
    }
    const items = [];
    let unread = 0;
    for (const [gh, group] of byClient) {
      if (!gh.token || !wanted.size) continue;
      const texts = await gh.readFiles(
        group.flatMap((i) => WORKFLOWS.map((path) => ({ owner: i.owner, repo: i.repoName, path, ref: i.defaultBranch || 'main' }))),
      );
      group.forEach((integ, n) => {
        const files = {};
        WORKFLOWS.forEach((path, k) => {
          files[path] = texts[n * WORKFLOWS.length + k];
        });
        if (Object.values(files).every((t) => t === undefined)) {
          unread += 1; // GraphQL did not answer for this one: not known
          return;
        }
        const changes = actionsBehind(files, wanted);
        if (changes.length) items.push({ id: integ.id, displayName: integ.displayName, repo: `${integ.owner}/${integ.repoName}`, owner: integ.owner, changes });
      });
    }
    items.sort((a, b) => a.displayName.localeCompare(b.displayName, 'fr'));
    return { reference: referenceName(), wanted: [...wanted].map(([action, ref]) => ({ action, ref })), items, unread, total: list.length };
  }

  router.get('/api/actions-drift', async ({ query, auth: who }) => {
    if (!app.githubTokenFor(who.user.id)) throw new ApiError(400, msg('Aucun jeton GitHub : collez le vôtre dans « Mon compte », ou un jeton commun dans « Réglages ».'));
    const { value, fetchedAt, stale, error } = await driftCache.get(`drift:${who.user.id}`, () => withSource(msg('actions à jour'), () => readDrift(who.user.id)), {
      force: query.get('refresh') === '1',
    });
    // The pull request opened from here for each repository (kept on the integration).
    const integrations = new Map(db.read().integrations.map((i) => [i.id, i]));
    return {
      ...value,
      items: value.items
        .filter((item) => integrations.has(item.id))
        .map((item) => ({ ...item, pr: integrations.get(item.id).actionsUpdate ?? null })),
      fetchedAt: new Date(fetchedAt).toISOString(),
      warning: stale ? msg('Liste de {time} : {error}', { time: new Date(fetchedAt).toLocaleTimeString('fr-FR'), error: error.message }) : null,
    };
  });

  /**
   * One repository: its workflows with the wanted versions, on the branch
   * studio/actions-a-jour, proposed in a pull request (its CI says whether the new versions work).
   */
  async function updateActions(integ, wanted) {
    const gh = ghFor(integ.launchedBy?.id);
    const repo = `/repos/${integ.owner}/${integ.repoName}`;
    const base = integ.defaultBranch || 'main';
    const changed = [];
    const files = {};
    for (const path of WORKFLOWS) {
      const { status, data } = await gh.request('GET', `${repo}/contents/${path}?ref=${encodeURIComponent(base)}`, { allow: [404] });
      if (status === 404) continue;
      const current = Buffer.from(data.content ?? '', 'base64').toString('utf8');
      files[path] = current;
      const next = withWantedVersions(current, wanted);
      if (next !== current) changed.push({ path, next, sha: data.sha });
    }
    if (!changed.length) return { status: 'unchanged', message: msg('déjà à jour') };
    const changes = actionsBehind(files, wanted);
    const existing = await gh.request('GET', `${repo}/git/ref/heads/${ACTIONS_BRANCH}`, { allow: [404] });
    if (existing.status !== 404) {
      const open = await gh.get(`${repo}/pulls?state=open&head=${encodeURIComponent(`${integ.owner}:${ACTIONS_BRANCH}`)}&per_page=1`);
      if (!Array.isArray(open) || !open.length) {
        // Left by a try that failed before its pull request, or by a pull request closed since: made
        // again from the default branch, unless someone else's commits are on it.
        const { commits = [], ahead_by: ahead } = await gh.get(`${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(ACTIONS_BRANCH)}`);
        if (commits.length < (ahead ?? 0) || !commits.every((c) => OWN_COMMIT.test(c.commit?.message ?? ''))) {
          return { status: 'skipped', message: msg('la branche {branch} contient d’autres commits : supprimez-la d’abord', { branch: ACTIONS_BRANCH }) };
        }
        await gh.request('DELETE', `${repo}/git/refs/heads/${ACTIONS_BRANCH}`, { allow: [404, 422] });
      } else {
        return { status: 'skipped', message: msg('la branche {branch} existe déjà : fusionnez ou fermez sa pull request d’abord', { branch: ACTIONS_BRANCH }) };
      }
    }
    const head = await gh.get(`${repo}/git/ref/heads/${encodeURIComponent(base)}`);
    await gh.post(`${repo}/git/refs`, { ref: `refs/heads/${ACTIONS_BRANCH}`, sha: head.object.sha });
    const lang = db.state.settings?.githubLang === 'en' ? 'en' : 'fr'; // language of the texts written on GitHub (Réglages)
    const summary = changes.map((c) => `${c.action} ${c.from} → ${c.to}`).join(', ');
    for (const file of changed) {
      await gh.put(`${repo}/contents/${file.path}`, {
        message: inLang(lang, 'ci: {file}, actions à jour ({summary})', { file: file.path.split('/').pop(), summary }).slice(0, 200),
        content: Buffer.from(file.next).toString('base64'),
        sha: file.sha,
        branch: ACTIONS_BRANCH,
      });
    }
    const { data: pr } = await gh.post(`${repo}/pulls`, {
      title: inLang(lang, 'ci: actions GitHub à jour'),
      head: ACTIONS_BRANCH,
      base,
      body:
        `${inLang(lang, 'Versions des actions alignées sur {reference} :', { reference: `\`${referenceName()}\`` })}\n\n` +
        changes
          .map((c) => `- ${inLang(lang, '{action} : {from} → {to} ({files})', { action: `\`${c.action}\``, from: c.from, to: c.to, files: c.files.map((f) => f.split('/').pop()).join(', ') })}`)
          .join('\n') +
        `\n\n${inLang(lang, 'Seules les versions changent. La CI de cette pull request dit si elles conviennent.')}`,
    });
    const update = { at: new Date().toISOString(), number: pr.number, url: pr.html_url };
    await patchInteg(integ.id, (target) => {
      target.actionsUpdate = update;
    });
    return { status: 'opened', message: msg('pull request #{number} ouverte', { number: pr.number }), pr: update };
  }

  router.post('/api/actions-drift/update', async ({ body, auth: who }) => {
    const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.map(String))] : [];
    if (!ids.length) throw new ApiError(400, msg('Aucun dépôt choisi.'));
    if (ids.length > UPDATE_MAX) throw new ApiError(400, msg('{max} dépôts au plus à la fois.', { max: UPDATE_MAX }));
    const list = ids.map((id) => realInteg(id, { needIssue: false }));
    if (config.dryRun) return { simulated: true, results: [] };
    const wanted = await readWanted(ghFor(who.user.id));
    if (!wanted.size) throw new ApiError(409, msg('Aucun workflow lisible dans le dépôt de référence {repo}.', { repo: referenceName() }));
    const results = [];
    await withSource(msg('actions à jour'), async () => {
      for (const integ of list) {
        const line = { id: integ.id, displayName: integ.displayName, repo: `${integ.owner}/${integ.repoName}` };
        try {
          results.push({ ...line, ...(await updateActions(integ, wanted)) });
        } catch (err) {
          results.push({ ...line, status: 'error', message: err.message });
          // GitHub's limit reached: the rest is not tried.
          if (err.rateLimit) break;
        }
      }
    });
    const opened = results.filter((r) => r.status === 'opened');
    if (opened.length && !who.virtual) {
      await auth.audit(msgn(opened.length, 'Actions GitHub à jour : {n} pull request ouverte', 'Actions GitHub à jour : {n} pull requests ouvertes'), { actor: who.user.username });
    }
    driftCache.clear();
    return { results };
  });
}
