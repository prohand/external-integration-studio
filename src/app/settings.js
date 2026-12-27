// -----------------------------------------------------------------------------
// Routes: status, dashboard, settings, GitHub token check, test alert.
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { STORE_CATEGORIES } from '../categories.js';
import { Cache } from '../cache.js';
import { claudeSubscriptions } from '../claude-subscriptions.js';
import { GitHub, RESERVE_CALLS, callsLastHour } from '../github.js';
import { RELEVANT, fetchServiceStatus } from '../sources/services.js';
import { checkToken } from '../github-check.js';
import { KEYWORDS_MIN_GLADYS } from '../launch/files.js';
import { OPTIONS, STEPS } from '../launch/steps.js';
import { DEFAULT_SETTINGS, publicSettings, saveSettings, validateSettingsUpdate } from '../settings.js';
import { parseReferenceRepo } from '../launch/reference.js';
import { ApiError } from '../web.js';
import { msg } from '../i18n.js';
import { APP_VERSION, REAL_LAUNCH_READY } from './shared.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installSettings(app) {
  const { HIDDEN_MAX, alerts, auth, backups, claudeSource, claudeTokenFor, config, dashboard, db, forgetGithub, forumTopicUrl, ghFor, github, githubSource, githubTokenFor, ownerSettingFor, resolveOwner, router } = app;
  // Defined by a part installed later: looked up when called.
  const forumOf = (...args) => app.forumOf(...args);

  // The GitHub calls are counted in memory: from this start on (said in Réglages).
  const startedAt = new Date().toISOString();

  // State of GitHub and Claude (their status pages), kept 3 minutes: every page asks it.
  const servicesCache = new Cache(3 * 60_000);
  const serviceState = async (key, url) => {
    try {
      return (await servicesCache.get(key, () => fetchServiceStatus(url, RELEVANT[key], { timeoutMs: config.httpTimeoutMs }))).value;
    } catch (err) {
      return { level: 'unknown', url, components: [], incidents: [], error: err.message };
    }
  };

  // --- routes -------------------------------------------------------------------

  // Quotas of the token, for the gauge of the menu (asked every minute): what the app already
  // knows from GitHub's answers, no call to GitHub.
  router.get('/api/quota', ({ auth: who }) => {
    const gh = ghFor(who.user.id);
    const calls = callsLastHour(githubTokenFor(who.user.id));
    return {
      tokenSet: Boolean(githubTokenFor(who.user.id)),
      core: gh.quota(),
      graphql: gh.quota('graphql'),
      search: gh.quota('search'),
      // Below it, the automatic loops wait for the reset (the clicks go first).
      reserve: RESERVE_CALLS,
      top: calls.slice(0, 4),
      // Claude subscriptions: what the automatic loops saw (limit reached, at work, queue). No call.
      claude: claudeSubscriptions(db.state.integrations).map((s) => ({ ...s, mine: s.shared ? claudeSource(who.user.id) === 'shared' : s.key === `user:${who.user.id}`, old: s.shared && !config.noPassword })),
      total: calls.reduce((t, c) => ({ count: t.count + c.count, free: t.free + c.free }), { count: 0, free: 0 }),
      startedAt,
    };
  });

  router.get('/api/services', async () => {
    const [github, claude] = await Promise.all([serviceState('github', config.githubStatusUrl), serviceState('claude', config.claudeStatusUrl)]);
    return { github, claude };
  });

  router.get('/api/status', async ({ auth: who }) => {
    const state = db.state; // read only, nothing of it is handed out as is
    return {
      version: APP_VERSION,
      dryRun: config.dryRun,
      realLaunch: REAL_LAUNCH_READY,
      githubTokenSet: Boolean(githubTokenFor(who.user.id)),
      githubTokenSource: githubSource(who.user.id),
      owner: await resolveOwner(who.user.id),
      // Last known GitHub quota of this token (null before the first call): { remaining, limit, resetAt }.
      githubQuota: ghFor(who.user.id).quota(),
      // Same for the two other quotas the app uses: GraphQL (files read together) and search.
      githubQuotas: { graphql: ghFor(who.user.id).quota('graphql'), search: ghFor(who.user.id).quota('search') },
      alertsSet: alerts.enabled,
      // End of this person's tokens, when known: { github, claude }, each { expiresAt, days, soon } or null.
      tokens: app.tokenExpiry(who.user.id),
      backup: { keep: config.backupKeep, lastAt: backups.lastAt ? new Date(backups.lastAt).toISOString() : null, error: backups.lastError },
      // Who spent it: calls of the last hour by source (« Fin automatique », « Mes intégrations »…).
      githubCalls: callsLastHour(githubTokenFor(who.user.id)),
      startedAt,
      claudeTokenSet: Boolean(claudeTokenFor(who.user.id)),
      claudeTokenSource: claudeSource(who.user.id),
      referenceRepo: state.settings.referenceRepo || '',
      forumTopicUrl: forumTopicUrl(),
      forumAnnounce: state.settings.forumAnnounce ?? DEFAULT_SETTINGS.forumAnnounce,
      forumReady: Boolean(forumOf(who)),
      cacheMinutes: config.cacheTtlMs / 60_000,
      categories: STORE_CATEGORIES,
      options: OPTIONS,
      steps: STEPS.map((s) => ({ id: s.id, title: s.title, essential: Boolean(s.essential), option: s.option ?? null })),
      keywordsMinGladys: KEYWORDS_MIN_GLADYS,
    };
  });

  router.get('/api/dashboard', ({ auth: who }) => dashboard(who));
  // Forces a new download; the previous data stays available if it fails.
  router.post('/api/refresh', ({ auth: who }) => dashboard(who, { force: true }));

  // « Masquer » / « Réafficher » ideas of the dashboard: a personal view, open to viewers too.
  router.put(
    '/api/ideas/hidden',
    async ({ body, auth: who }) => {
      const keys = Array.isArray(body?.keys) ? [...new Set(body.keys.map(String).filter((k) => k && k.length <= 300))] : [];
      if (!keys.length) throw new ApiError(400, msg('Aucune idée choisie.'));
      const hide = body.hidden !== false;
      return db.update((state) => {
        const all = { ...state.hiddenIdeas };
        const mine = new Set(all[who.user.id] ?? []);
        for (const k of keys) {
          if (hide) mine.add(k);
          else mine.delete(k);
        }
        if (mine.size > HIDDEN_MAX) throw new ApiError(400, msg('{max} idées masquées au plus.', { max: HIDDEN_MAX }));
        if (mine.size) all[who.user.id] = [...mine];
        else delete all[who.user.id];
        state.hiddenIdeas = all;
        return { hidden: [...mine] };
      });
    },
    { role: 'viewer' },
  );

  router.get('/api/settings', () => publicSettings(db.state));

  // Probes the token rights without changing anything (see github-check.js).
  // target 'shared': the shared token (Réglages); otherwise the token this person launches with.
  router.post('/api/github/check', async ({ body, auth: who }) => {
    forgetGithub();
    if (body?.target === 'shared') return checkToken(github, { owner: db.state.settings.owner || null });
    return checkToken(ghFor(who.user.id), { owner: ownerSettingFor(who.user.id) || null });
  });
  /** The reference repository must be readable with the GitHub token (`sharedToken`: the shared one being saved with it). */
  async function checkReference(fullName, userId, sharedToken) {
    const fresh = sharedToken && githubSource(userId) !== 'personal';
    if (!fresh && !githubTokenFor(userId)) return;
    const gh = fresh
      ? new GitHub({ apiUrl: config.githubApiUrl, token: sharedToken, timeoutMs: config.httpTimeoutMs, etags: false, onlyGladys: true, allowRepos: [`${config.template.owner}/${config.template.repo}`] })
      : ghFor(userId);
    const { status } = await gh.request('GET', `/repos/${fullName}`, { allow: [404] }).catch((err) => {
      throw new ApiError(400, msg('Dépôt de référence {repo} : {error}', { repo: fullName, error: err.message }));
    });
    if (status === 404) {
      throw new ApiError(400, msg('Dépôt de référence {repo} introuvable, ou pas accessible avec le jeton GitHub.', { repo: fullName }));
    }
  }

  router.put(
    '/api/settings',
    async ({ body, auth: a, client }) => {
      // Accounts on: no Claude token shared between people (Anthropic's terms).
      if (body?.claudeToken && !config.noPassword) {
        throw new ApiError(400, msg('Plus de jeton Claude commun : chaque personne met le sien dans « Mon compte → Claude » (un abonnement Claude ne se partage pas).'));
      }
      const wanted = body?.referenceRepo === undefined ? '' : parseReferenceRepo(body.referenceRepo);
      if (wanted) await checkReference(wanted, a.user.id, validateSettingsUpdate(body).secrets.githubToken);
      const result = await saveSettings(db, body ?? {});
      forgetGithub();
      const audited = { githubToken: msg('Jeton GitHub'), claudeToken: msg('Jeton Claude'), alertUrl: msg('Adresse des alertes'), alertToken: msg('Jeton des alertes') };
      for (const name of Object.keys(audited)) {
        if (body?.[name] !== undefined) {
          await auth.audit(body[name] ? msg('{what} modifié', { what: audited[name] }) : msg('{what} effacé', { what: audited[name] }), {
            actor: a.user.username,
            ip: client.ip,
          });
        }
      }
      return result;
    },
    { role: 'admin' },
  );

  // « Envoyer une alerte d’essai »: the service answers, or the reason is said.
  router.post(
    '/api/alerts/test',
    async () => {
      if (!alerts.enabled) throw new ApiError(400, msg('Aucune adresse d’alerte réglée : enregistrez-la d’abord.'));
      try {
        await alerts.send({ title: 'External Integration Studio', message: msg('Alerte d’essai : les alertes arrivent bien ici.') });
      } catch (err) {
        throw new ApiError(502, msg('Alerte d’essai non envoyée : {error}.', { error: err.message }));
      }
      return { ok: true };
    },
    { role: 'admin' },
  );

  Object.assign(app, { checkReference });
}
