// -----------------------------------------------------------------------------
// GitHub clients, sources (tracker, store, forum), dashboard, launch context and the runners.
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { log } from '../log.js';
import { Cache } from '../cache.js';
import { GitHub } from '../github.js';
import { GithubCache, tokenFingerprint } from '../github-cache.js';
import { Runner } from '../launch/runner.js';
import { searchIntegrationTopics, searchTopicMentions } from '../sources/forum.js';
import { extractClaims, fetchTopicPosts } from '../sources/forum-topic.js';
import { ThreadWatcher } from '../live/threads.js';
import { PUBLISH_STEPS } from '../publish/steps.js';
import { fetchStoreIndex } from '../sources/store.js';
import { buildBoard, fetchTracker } from '../sources/tracker.js';
import { loadRepoSettings } from '../settings.js';
import { DevMonitor } from '../live/monitor.js';
import { AuthService } from '../auth/service.js';
import { ApiError, Router } from '../web.js';
import { msg } from '../i18n.js';
import { card } from './shared.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installCore(app) {
  const { config, db, hub } = app;

  const cache = new Cache(config.cacheTtlMs);
  const shortCache = new Cache(60_000);
  const auth = new AuthService({ config, db });
  const router = new Router();
  // The GitHub token is set on the web page only (Réglages), never in .env.
  // GitHub token: the person's own (Mon compte), else the shared one (Réglages).
  // Work on a launched integration uses the token of whoever launched it.
  const githubToken = () => db.state.secrets?.githubToken || '';
  const githubTokenFor = (userId) => (userId && auth.findUser(userId)?.githubToken) || githubToken();
  const githubSource = (userId) =>
    userId && auth.findUser(userId)?.githubToken ? 'personal' : githubToken() ? 'shared' : null;
  const ownerSettingFor = (userId) => (userId && auth.findUser(userId)?.githubOwner) || db.state.settings?.owner || '';
  // Security: the app only ever reaches repositories named gladys-… (and the official template).
  const gladysOnly = { onlyGladys: true, allowRepos: [`${config.template.owner}/${config.template.repo}`] };
  const ghClients = new Map();
  const clientTokens = new Map(); // client key -> the token its remembered answers were read with
  // Answers of the conditional GETs, kept on disk across restarts.
  const githubCache = new GithubCache(config.dataDir, { keep: (key) => !key || Boolean(auth.findUser(key)) });
  /**
   * GitHub client with the token of a person (null = the shared token). One per
   * person: its conditional GETs (304, free in the quota) serve every loop and page.
   */
  function ghFor(userId) {
    const key = userId ?? '';
    if (!ghClients.has(key)) {
      const client = new GitHub({ apiUrl: config.githubApiUrl, token: () => githubTokenFor(userId), timeoutMs: config.httpTimeoutMs, ...gladysOnly });
      ghClients.set(key, client);
      clientTokens.set(key, client.token);
      githubCache.attach(key, client);
    }
    return ghClients.get(key);
  }
  /** After a change of settings or accounts: what depends on the token is read again. */
  const forgetGithub = () => {
    shortCache.clearPrefix('github:user');
    knownLogins.clear(); // another token: maybe another account
    // The remembered answers (304, free) are dropped only where the token really changed: any other
    // setting saved would make the next pass over every repository cost the full quota.
    for (const [key, client] of ghClients) {
      if (clientTokens.get(key) === client.token) continue;
      client.etags?.clear?.();
      clientTokens.set(key, client.token);
    }
  };
  // Claude: each person uses the token of their own subscription (Mon compte). Anthropic's
  // terms do not allow a subscription shared between people: no common token with accounts.
  // Accounts off (NO_PASSWORD=true): one person, whose own token is in Réglages (kept as
  // 'shared' in the data: older launches say so).
  const instanceClaudeToken = () => (config.noPassword ? db.state.secrets?.claudeToken || '' : '');
  const claudeSource = (userId) =>
    auth.findUser(userId)?.claudeToken ? 'personal' : instanceClaudeToken() ? 'shared' : null;
  const claudeTokenFor = (userId) => auth.findUser(userId)?.claudeToken || instanceClaudeToken();
  /**
   * Accounts on: a common Claude token saved by an older version is deleted (at startup).
   * The repositories that got it keep it as their secret until « Jeton Claude » replaces it.
   */
  async function dropSharedClaudeToken() {
    if (config.noPassword || !db.state.secrets?.claudeToken) return false;
    await db.update((s) => {
      delete s.secrets.claudeToken;
    });
    log.warn(msg('Jeton Claude commun supprimé : chaque personne utilise son propre abonnement (Mon compte → Claude).'));
    await auth.audit(msg('Jeton Claude commun supprimé (chacun utilise son propre abonnement Claude)'));
    return true;
  }
  const github = ghFor(null); // shared token

  const sources = {
    tracker: (opts) => cache.get('tracker', () => fetchTracker(config), opts),
    store: (opts) => cache.get('store', () => fetchStoreIndex(config), opts),
    forum: (term) =>
      shortCache.get(`forum:${term.toLowerCase()}`, () => searchIntegrationTopics(config, term)),
    mentions: (term) =>
      shortCache.get(`mentions:${term.toLowerCase()}`, () =>
        searchTopicMentions(config, forumTopicId(), term),
      ),
    // "Je prends X" of the community topic (only the new posts are downloaded).
    claims: () => {
      const id = forumTopicId();
      return shortCache.get(`claims:${id}`, async () => {
        if (!topicPosts.has(id)) topicPosts.set(id, new Map());
        const posts = await fetchTopicPosts(config, id, topicPosts.get(id));
        return extractClaims(posts, { forumUrl: config.forumUrl, topicId: id });
      });
    },
  };
  const topicPosts = new Map(); // topic id -> Map(post id -> post)

  /** Community topic: the list of ideas, where launches are announced in batches. */
  function forumTopicId() {
    return db.state.settings?.forumTopic || loadRepoSettings().forum?.topic_id || 10385;
  }
  const forumTopicUrl = () => `${config.forumUrl}/t/${forumTopicId()}`;

  /** Forum account name of a person (their own "Je prends" do not block them). */
  function forumUserOf(userId) {
    const own = auth.findUser(userId)?.forum?.username;
    if (own) return own;
    return db.state.secrets?.forumUserApiKey ? (db.state.settings?.forumUsername ?? '') : '';
  }

  async function board(opts) {
    const result = await sources.tracker(opts);
    return { result, board: buildBoard(result.value, db.read().reservations) };
  }

  async function dashboard(who, { force = false } = {}) {
    const { result, board: b } = await board({ force });
    if (force) sources.store({ force: true }).catch(() => {});
    const columns = {};
    for (const [name, items] of Object.entries(b.columns)) columns[name] = items.map(card);
    return {
      fetchedAt: new Date(result.fetchedAt).toISOString(),
      stale: result.stale,
      warning: result.error ? msg('Données en cache : {error}', { error: result.error.message }) : null,
      counts: b.counts,
      columns,
      hidden: hiddenIdeasOf(who),
    };
  }

  // Ideas a person put aside (« Masquer »: Bluetooth, WebRTC… not for now). Per
  // account, kept in the state: the same list on the phone and on the computer.
  const HIDDEN_MAX = 5000;
  const hiddenIdeasOf = (who) => db.state.hiddenIdeas?.[who.user.id] ?? [];

  /** Target account of a person: their setting, the shared one, else the owner of their token. */
  // `strict`: a GitHub failure (rate limit, token refused…) is thrown with its
  // reason, instead of looking like a missing setting.
  // The last account read for each token: when GitHub does not answer (rate
  // limit…), the filters of « Mes intégrations » keep working with it.
  // Also kept in the state (with a fingerprint of the token, never the token):
  // after a restart (update of the app) while the GitHub limit is reached, the
  // account stays known; without it every repository looked like « mine » and
  // « En collaboration » fell to 0.
  const knownLogins = new Map();
  /** `known`: only an account already known (configured, remembered), never a call to GitHub. */
  async function resolveOwner(userId, { strict = false, known = false } = {}) {
    const configured = ownerSettingFor(userId);
    if (configured) return configured;
    const token = githubTokenFor(userId);
    if (!token) return null;
    const key = githubSource(userId) === 'personal' ? userId : 'shared';
    // The account of a token does not change: read once (forgotten when a token changes).
    if (knownLogins.has(key)) return knownLogins.get(key);
    const fp = tokenFingerprint(token);
    const saved = db.state.githubLogins?.[key];
    if (saved?.token === fp && saved.login) {
      knownLogins.set(key, saved.login);
      return saved.login;
    }
    if (known) return null;
    try {
      const { value } = await shortCache.get(`github:user:${key}`, () => ghFor(userId).get('/user'));
      // Token changed while GitHub was answering: that account is the one of the old token.
      if (githubTokenFor(userId) !== token) return resolveOwner(userId, { strict, known });
      knownLogins.set(key, value.login);
      await db.update((state) => {
        state.githubLogins = { ...state.githubLogins, [key]: { login: value.login, token: fp } };
      });
      return value.login;
    } catch (err) {
      if (knownLogins.has(key)) return knownLogins.get(key);
      if (strict) throw new ApiError(502, msg('Compte GitHub du jeton illisible : {error}', { error: err.message }));
      return null;
    }
  }

  const checkDeps = {
    board: async () => (await board()).board,
    storeIndex: async () => (await sources.store()).value,
    forumSearch: async (term) => (await sources.forum(term)).value,
    forumMentions: async (term) => (await sources.mentions(term)).value,
    forumClaims: async () => (await sources.claims()).value,
    github,
  };
  const depsFor = (userId) => ({ ...checkDeps, github: ghFor(userId) });
  // Right before (and while) launching: the tracker and the store read again when their
  // copy is more than a minute old, not up to 15 (CACHE_TTL_MINUTES). The checks of a
  // batch, the « Je prends » and the launch step share that one reading. A failed
  // reading keeps the last copy (the cache serves it as « stale »).
  const FRESH_MS = 60_000;
  const freshBoard = async () => {
    const result = await sources.tracker({ maxAgeMs: FRESH_MS });
    return { result, board: buildBoard(result.value, db.read().reservations) };
  };
  const freshDepsFor = (userId) => ({
    ...depsFor(userId),
    board: async () => (await freshBoard()).board,
    storeIndex: async () => (await sources.store({ maxAgeMs: FRESH_MS })).value,
  });

  const buildContext = async (integ, addLine) => {
      const state = db.read();
      return {
        integ,
        dryRun: Boolean(integ.simulate),
        // A real one: the client of the person, whose remembered answers (304, free)
        // are shared with every loop and page and kept on disk. A simulation: its own client.
        gh: integ.simulate
          ? new GitHub({
              apiUrl: config.githubApiUrl,
              token: () => githubTokenFor(integ.launchedBy?.id),
              timeoutMs: config.httpTimeoutMs,
              dryRun: true,
              onSimulated: ({ method, path }) => addLine(msg('Simulation : {method} {path}', { method, path })),
              ...gladysOnly,
            })
          : ghFor(integ.launchedBy?.id),
        config,
        settings: { ...state.settings },
        // The Claude token of whoever launched it.
        secrets: { ...state.secrets, claudeToken: claudeTokenFor(integ.launchedBy?.id) },
        repoSettings: loadRepoSettings(),
        deps: freshDepsFor(integ.launchedBy?.id),
        forumUser: forumUserOf(integ.launchedBy?.id),
        template: config.template,
        log: addLine,
        db,
      };
  };

  const runner = new Runner({ db, hub, context: buildContext });
  // Watch mode « Issues et pull requests »: started by index.js (not in the tests).
  const threads = new ThreadWatcher({ db, ghFor: (integ) => ghFor(integ.launchedBy?.id) });
  const publisher = new Runner({
    db,
    hub,
    context: buildContext,
    steps: PUBLISH_STEPS,
    field: 'publishSteps',
    label: msg('Cette publication'),
    source: msg('publications'),
  });
  // One view and one SSE stream for both: launch + publication.
  runner.decorate = (view, integ) => ({ ...view, publish: publisher.summary(integ) });
  publisher.onChange = (id) => runner.publish(id);
  // « Relancer » a step of one while the other runs: both would write the same integration.
  runner.busy = (id) => (publisher.active.has(id) ? msg('Publication en cours : attendez la fin.') : null);
  publisher.busy = (id) => (runner.active.has(id) ? msg('Le lancement est encore en cours.') : null);

  const monitor = new DevMonitor({
    hub,
    ghFor: (integ) => ghFor(integ.launchedBy?.id),
    intervalMs: config.devPollMs,
    findInteg: (id) => structuredClone(db.state.integrations.find((i) => i.id === id) ?? null), // not a copy of the whole state
  });

  /** A launched (not simulated) integration with its tracking issue. */
  function realInteg(id, { needIssue = true } = {}) {
    const integ = runner.find(id);
    if (integ.simulate) throw new ApiError(409, msg('Simulation : il n’y a pas de développement réel à suivre.'));
    if (needIssue && !integ.issueNumber) throw new ApiError(409, msg('Pas d’issue de suivi pour cette intégration.'));
    return integ;
  }

  /**
   * « @claude … » on the tracking issue, or on the pull request `on` (its number): there,
   * Claude pushes on the branch of the pull request instead of starting a new branch.
   */
  async function postClaudeMessage(integ, text, { on } = {}) {
    const clean = String(text ?? '').trim();
    if (clean.length < 2 || clean.length > 5000) throw new ApiError(400, msg('Message vide ou trop long (5000 caractères au plus).'));
    const body = /^@claude\b/i.test(clean) ? clean : `@claude ${clean}`;
    if (config.dryRun) return { simulated: true, body };
    const { data } = await ghFor(integ.launchedBy?.id).post(`/repos/${integ.owner}/${integ.repoName}/issues/${on ?? integ.issueNumber}/comments`, { body });
    monitor.soon(integ.id);
    return { url: data.html_url, body };
  }

  Object.assign(app, { HIDDEN_MAX, auth, board, freshBoard, freshDepsFor, cache, claudeSource, claudeTokenFor, dropSharedClaudeToken, instanceClaudeToken, dashboard, depsFor, forgetGithub, forumTopicId, forumTopicUrl, ghClients, ghFor, github, githubCache, githubSource, githubToken, githubTokenFor, monitor, ownerSettingFor, postClaudeMessage, publisher, realInteg, resolveOwner, router, runner, shortCache, sources, threads });
}
