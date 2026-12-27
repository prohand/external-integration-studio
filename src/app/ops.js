// -----------------------------------------------------------------------------
// Exploitation: health, metrics, alerts sent outside the app, backups.
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { QUOTA_RESOURCES, RESERVE_CALLS, callsLastHour, tokenExpiresAt } from '../github.js';
import { Alerts } from '../ops/alerts.js';
import { Backups, settleRestored } from '../ops/backup.js';
import { Health, prometheusText } from '../ops/health.js';
import { MAX_SUBSCRIPTIONS, Push, cleanSubscription } from '../ops/push.js';
import { claudeTokenEnd, expiryText, expiryView } from '../ops/token-expiry.js';
import { tokenFingerprint } from '../github-cache.js';
import { log, registerSecret, setLogLang } from '../log.js';
import { ApiError, send } from '../web.js';
import { langOf, msg } from '../i18n.js';
import { MAX_FIX_REQUESTS } from '../live/autopilot.js';
import { DEFAULT_SETTINGS } from '../settings.js';
import { APP_VERSION } from './shared.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installOps(app) {
  const { auth, config, db, ghClients, publisher, router, runner } = app;

  // --- exploitation: health, alerts sent outside the app, backups ---------------------
  const health = new Health();
  // Notifications on the phones and browsers subscribed (Mon compte → Notifications).
  const push = new Push({ db, subject: 'https://github.com/prohand/external-integration-studio', timeoutMs: config.httpTimeoutMs });
  /** The administrators (the only person when the accounts are off): what is not about one integration. */
  const adminIds = () => (config.noPassword ? ['proxy'] : auth.users().filter((u) => u.role === 'admin' && !u.disabled).map((u) => u.id));
  const alerts = new Alerts({
    db,
    timeoutMs: config.httpTimeoutMs,
    push: {
      has: (to) => push.has(to ?? adminIds()),
      send: (alert, to, key) => push.notify(to ?? adminIds(), { title: alert.title, body: alert.message, url: alert.page ?? '', tag: key }),
    },
    target: () => ({
      url: db.state.secrets?.alertUrl || '',
      format: db.state.settings?.alertFormat ?? DEFAULT_SETTINGS.alertFormat,
      token: db.state.secrets?.alertToken || '',
    }),
    lang: () => db.state.settings?.serverLang ?? DEFAULT_SETTINGS.serverLang, // Réglages → Alertes
  });
  const backups = new Backups({ dataDir: config.dataDir, keep: config.backupKeep });
  /** Today's backup of state.json, when not done yet (called at start, then every hour). */
  const runBackup = () =>
    health
      .track('sauvegarde', () => backups.run())
      .then((name) => {
        if (name) log.info(msg('Sauvegarde écrite : {name}', { name }));
        return alerts.clear('backup');
      })
      .catch((err) => {
        log.warn(msg('Sauvegarde de state.json en échec : {error}', { error: err.message }));
        return alerts.notify('backup', { title: msg('Sauvegarde en échec'), message: msg('La sauvegarde automatique de state.json a échoué : {error}', { error: err.message }) });
      });

  // --- « Restaurer » a backup (Réglages → Sauvegardes, administrators) ---------------------
  router.get(
    '/api/backups',
    async () => ({ keep: config.backupKeep, items: await backups.details() }),
    { role: 'admin' },
  );

  // « Télécharger »: the file holds every token and account, so the password is asked again.
  router.post(
    '/api/backups/download',
    async ({ req, res, body, auth: who, client }) => {
      await auth.confirmIdentity({ auth: who, body, client });
      const name = String(body?.name ?? '');
      const content = await backups.file(name).catch((err) => {
        throw new ApiError(400, err.message);
      });
      await auth.audit(msg('Sauvegarde téléchargée ({name})', { name }), { actor: who.user.username, ip: client.ip });
      send(req, res, 200, content, { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="${name}"` });
    },
    { role: 'admin' },
  );

  /**
   * state.json replaced by the backup `name`. The current state is copied first
   * (avant-restauration-….json.gz). Refused while something writes the state for long
   * (launch, publication, batch). The sessions of the people still known stay open.
   */
  async function restoreBackup(name) {
    checkIdle();
    let restored;
    try {
      restored = settleRestored(await backups.read(name));
    } catch (err) {
      throw new ApiError(400, err.message);
    }
    if (!config.noPassword && !restored.users?.length) {
      throw new ApiError(400, msg('Cette sauvegarde ne contient aucun compte : la restaurer fermerait l’appli à tout le monde. Utilisez la ligne de commande (voir le README).'));
    }
    const safety = await backups.safetyCopy();
    await db.update((draft) => {
      checkIdle(); // again: something may have started while the files were read
      const users = new Set((restored.users ?? []).map((u) => u.id));
      const sessions = (draft.sessions ?? []).filter((s) => users.has(s.userId));
      for (const key of Object.keys(draft)) delete draft[key];
      Object.assign(draft, { version: 1, reservations: [], batches: [], ...restored, sessions });
    });
    // Steps cut in the middle when the backup was made: marked as interrupted, as after a restart.
    await runner.recover();
    await publisher.recover();
    for (const value of Object.values(db.state.secrets ?? {})) if (typeof value === 'string') registerSecret(value);
    await auth.init(); // the secrets of the accounts never reach the logs
    setLogLang(db.state.settings?.serverLang);
    // What was read with the state of before is forgotten (tokens, accounts, lists).
    app.forgetGithub();
    for (const cache of [app.cache, app.shortCache, app.featuresCache, app.importCache, app.threadsCache]) cache?.clear();
    log.warn(safety ? msg('state.json restauré depuis {name} (état d’avant : backups/{safety})', { name, safety }) : msg('state.json restauré depuis {name}', { name }));
    return { ok: true, restored: name, safety, integrations: db.state.integrations.length };
  }
  function checkIdle() {
    if (runner.active.size) throw new ApiError(409, msg('Lancement en cours : attendez la fin avant de restaurer.'));
    if (publisher.active.size) throw new ApiError(409, msg('Publication en cours : attendez la fin avant de restaurer.'));
    if ((db.state.batches ?? []).some((b) => b.status === 'running')) throw new ApiError(409, msg('Lot en cours : attendez la fin avant de restaurer.'));
  }
  router.post(
    '/api/backups/restore',
    async ({ body, auth: who, client }) => {
      const result = await restoreBackup(String(body?.name ?? ''));
      await auth.audit(msg('Sauvegarde restaurée ({name})', { name: result.restored }), { actor: who.user.username, ip: client.ip });
      return result;
    },
    { role: 'admin' },
  );

  // What needs a person on one integration: said once a day at most, until it is over.
  const INTEG_ALERTS = {
    'claude-stopped': msg('Claude s’est arrêté sur une erreur. Ouvrez la page de suivi (« Relancer Claude »).'),
    'claude-limit': msg('Limite d’abonnement Claude atteinte : Claude reprendra quand elle sera passée.'),
    'ci-failed': msg('La CI échoue encore après {n} demandes de correction à Claude : à regarder à la main.', { n: MAX_FIX_REQUESTS }),
    conflict: msg('La pull request de Claude est encore en conflit après {n} demandes : à régler à la main.', { n: MAX_FIX_REQUESTS }),
    'publish-error': msg('La publication de la nouvelle version a échoué. Ouvrez la page de suivi.'),
  };
  async function alertOutcome(integ, outcome) {
    for (const kind of Object.keys(INTEG_ALERTS)) if (kind !== outcome) await alerts.clear(`${kind}:${integ.id}`);
    if (!INTEG_ALERTS[outcome]) return;
    await alerts.notify(`${outcome}:${integ.id}`, {
      title: `${integ.displayName} (${integ.owner}/${integ.repoName})`,
      message: INTEG_ALERTS[outcome],
      link: `${config.githubWebUrl}/${integ.owner}/${integ.repoName}`,
      page: `#/suivi/${integ.id}`,
    }, { to: peopleOf(integ) });
  }
  /** Who an integration is about: the person who launched it, and the administrators. */
  const peopleOf = (integ) => {
    const launcher = integ.launchedBy?.id;
    const known = config.noPassword || (launcher && auth.findUser(launcher)?.disabled === false); // deleted or disabled: told nothing
    return [...new Set([known ? launcher : null, ...adminIds()].filter(Boolean))];
  };

  /** Good news, to the devices only (never to the alert address): « publiée ». */
  async function notifyPublished(id) {
    const integ = db.state.integrations.find((i) => i.id === id);
    if (!integ?.release || integ.simulate || !['done', 'warning'].includes(publisher.summary(integ).status)) return 0;
    return push.notify(peopleOf(integ), {
      title: msg('{name} est publiée', { name: integ.displayName }),
      body: msg('Version {version} dans le store Gladys.', { version: integ.release.version }),
      url: `#/suivi/${integ.id}`,
      tag: `published:${integ.id}:${integ.release.version}`,
    });
  }

  // --- notifications of the app (Web Push): each person turns them on per device ---------
  const SELF = { role: 'viewer' };
  router.get('/api/push', async ({ auth: who }) => ({
    publicKey: (await push.keys()).publicKey,
    devices: push.subscriptionsOf(who.user.id).map((s) => ({ endpoint: s.endpoint, device: s.device, createdAt: s.createdAt })),
    max: MAX_SUBSCRIPTIONS,
  }));
  router.post(
    '/api/push/subscribe',
    async ({ body, auth: who, req }) => {
      const subscription = cleanSubscription(body);
      if (!subscription) throw new ApiError(400, msg('Abonnement refusé : ce navigateur n’utilise pas un service de notification connu.'));
      await push.subscribe(who.user.id, subscription, deviceName(req.headers['user-agent']), langOf(req)); // notifications in the language of the page
      return { ok: true };
    },
    SELF,
  );
  router.post(
    '/api/push/unsubscribe',
    async ({ body, auth: who }) => ({ ok: await push.unsubscribe(who.user.id, String(body?.endpoint ?? '')) }),
    SELF,
  );
  router.post(
    '/api/push/test',
    async ({ auth: who }) => {
      if (!push.subscriptionsOf(who.user.id).length) throw new ApiError(400, msg('Aucun appareil abonné : activez d’abord les notifications sur cet appareil.'));
      const delivered = await push.notify([who.user.id], { title: 'External Integration Studio', body: msg('Notification d’essai : elles arrivent bien ici.'), url: '#/', tag: 'test' });
      if (!delivered) throw new ApiError(502, msg('Notification d’essai non envoyée : le détail est dans les journaux du serveur.'));
      return { ok: true, delivered };
    },
    SELF,
  );

  // --- end of the tokens: said 7 days before (alert address and devices) -----------------
  /** The tokens of a person: { github, claude }, each { expiresAt, days, soon } or null (unknown, or no end). */
  function tokenExpiry(userId) {
    const user = auth.findUser(userId);
    const github = user?.githubToken || db.state.secrets?.githubToken || '';
    const claudeAt = user?.claudeToken ? user.claudeTokenAt : config.noPassword && db.state.secrets?.claudeToken ? db.state.settings?.claudeTokenAt : null;
    return { github: expiryView(tokenExpiresAt(github)), claude: expiryView(claudeTokenEnd(claudeAt)) };
  }
  const asked = new Map(); // token fingerprint -> last time its end date was asked to GitHub
  /** Every token of the app with its end date: [{ key, kind, owner, to, view }]. */
  async function tokensEnding() {
    const out = [];
    const people = [{ id: null, username: null, github: db.state.secrets?.githubToken, claudeAt: config.noPassword && db.state.secrets?.claudeToken ? db.state.settings?.claudeTokenAt : null }];
    for (const u of config.noPassword ? [] : auth.users().filter((x) => !x.disabled)) {
      people.push({ id: u.id, username: u.username, github: u.githubToken, claudeAt: u.claudeToken ? u.claudeTokenAt : null });
    }
    for (const person of people) {
      const to = person.id ? [...new Set([person.id, ...adminIds()])] : undefined;
      if (person.github) {
        const fp = tokenFingerprint(person.github);
        // No answer of GitHub with this token yet (quiet day): one call a day, free (/rate_limit).
        if (!tokenExpiresAt(person.github) && Date.now() - (asked.get(fp) ?? 0) > 24 * 3600_000) {
          asked.set(fp, Date.now());
          await app.ghFor(person.id).request('GET', '/rate_limit').catch(() => {});
        }
        const view = expiryView(tokenExpiresAt(person.github));
        if (view) out.push({ key: `token-github:${fp}`, kind: 'GitHub', username: person.username, to, view });
      }
      const claude = expiryView(claudeTokenEnd(person.claudeAt));
      if (claude) out.push({ key: `token-claude:${person.id ?? 'shared'}`, kind: 'Claude', username: person.username, to, view: claude });
    }
    return out;
  }
  /** Called by the minute loop: one alert a day for each token in its last 7 days (or over). */
  async function alertTokens() {
    if (!alerts.enabled && !(db.state.push?.subscriptions ?? []).length) return;
    for (const token of await tokensEnding()) {
      if (!token.view.soon) {
        await alerts.clear(token.key);
        continue;
      }
      await alerts.notify(token.key, {
        title: token.username
          ? msg('Jeton {kind} de {username} : {expiry}', { kind: token.kind, username: token.username, expiry: expiryText(token.view) })
          : msg('Jeton {kind} commun : {expiry}', { kind: token.kind, expiry: expiryText(token.view) }),
        message:
          token.kind === 'GitHub'
            ? msg('Refaites un jeton sur GitHub (mêmes droits), puis collez-le dans « Mon compte » (ou « Réglages » pour le jeton commun). Sans lui : plus de lancement, de suivi ni de publication.')
            : msg('Un jeton Claude dure un an : générez-en un nouveau (« Mon compte → Claude »), puis « Jeton Claude » dans Mes intégrations pour le mettre sur les dépôts. Sans lui, Claude s’arrête.'),
        page: '#/compte',
      }, { to: token.to });
    }
  }
  /** GitHub quota of a token under the reserve: the background loops wait, said once per reset. */
  async function alertQuotas() {
    if (!alerts.enabled && !(db.state.push?.subscriptions ?? []).length) return;
    for (const client of ghClients.values()) {
      const q = client.token ? client.quota() : null;
      if (!q || q.remaining >= RESERVE_CALLS) continue;
      await alerts.notify(`quota:${tokenFingerprint(client.token)}:${q.resetAt ?? ''}`, {
        title: msg('Quota GitHub presque épuisé'),
        message: quotaMessage(q),
      });
    }
  }
  /** Whole sentences (translated as they are): with or without the size of the quota and the time of its reset. */
  function quotaMessage(q) {
    const vars = { remaining: q.remaining, limit: q.limit, time: q.resetAt ? new Date(q.resetAt).toLocaleTimeString('fr-FR') : '' };
    if (q.limit && q.resetAt) return msg('Il reste {remaining} appels sur {limit} pour un jeton GitHub : les boucles automatiques attendent la remise à zéro de {time}.', vars);
    if (q.limit) return msg('Il reste {remaining} appels sur {limit} pour un jeton GitHub : les boucles automatiques attendent la remise à zéro.', vars);
    if (q.resetAt) return msg('Il reste {remaining} appels pour un jeton GitHub : les boucles automatiques attendent la remise à zéro de {time}.', vars);
    return msg('Il reste {remaining} appels pour un jeton GitHub : les boucles automatiques attendent la remise à zéro.', vars);
  }

  /** Numbers for /metrics (Prometheus). */
  function metrics() {
    const integrations = db.state.integrations ?? [];
    const real = integrations.filter((i) => !i.simulate);
    const quota = (field) =>
      // One client per person, several with the shared token: each token once.
      [...new Map([...ghClients.values()].filter((c) => c.token).map((c) => [c.token, c])).values()]
        .flatMap((c) => QUOTA_RESOURCES.map((resource) => ({ labels: { resource, token: tokenFingerprint(c.token) }, value: c.quota(resource)?.[field] })));
    const loops = (pick) => [...health.loops].map(([loop, l]) => ({ labels: { loop }, value: pick(l) }));
    const memory = process.memoryUsage();
    return prometheusText([
      { name: 'eis_info', help: 'Version of the app.', values: [{ labels: { version: APP_VERSION }, value: 1 }] },
      { name: 'eis_uptime_seconds', help: 'Seconds since the app started.', values: [{ value: Math.round((Date.now() - health.startedAt) / 1000) }] },
      { name: 'eis_memory_rss_bytes', help: 'Memory used by the process.', values: [{ value: memory.rss }] },
      { name: 'eis_heap_used_bytes', help: 'JavaScript heap used.', values: [{ value: memory.heapUsed }] },
      { name: 'eis_state_write_ok', help: '1 when the last write of state.json went through.', values: [{ value: db.lastError ? 0 : 1 }] },
      {
        name: 'eis_integrations',
        help: 'Integrations in the app.',
        values: [
          { labels: { kind: 'real' }, value: real.length },
          { labels: { kind: 'simulated' }, value: integrations.length - real.length },
          { labels: { kind: 'published' }, value: real.filter((i) => i.release).length },
          { labels: { kind: 'autopilot_error' }, value: real.filter((i) => i.autopilot?.last?.outcome === 'error').length },
        ],
      },
      {
        name: 'eis_github_calls_last_hour',
        help: 'GitHub REST calls of the last hour, by source; counted="no": answered 304, free.',
        values: callsLastHour().flatMap((c) => [
          { labels: { source: c.source, counted: 'yes' }, value: c.count },
          { labels: { source: c.source, counted: 'no' }, value: c.free },
        ]),
      },
      { name: 'eis_github_quota_remaining', help: 'Calls left before the reset, by quota and token (fingerprint).', values: quota('remaining') },
      { name: 'eis_github_quota_limit', help: 'Size of the quota, by quota and token (fingerprint).', values: quota('limit') },
      { name: 'eis_loop_runs_total', help: 'Passes of each background loop.', type: 'counter', values: loops((l) => l.runs) },
      { name: 'eis_loop_errors_total', help: 'Failed passes of each background loop.', type: 'counter', values: loops((l) => l.errors) },
      { name: 'eis_loop_last_run_timestamp_seconds', help: 'End of the last pass of each background loop.', values: loops((l) => (l.lastAt ? Math.round(l.lastAt / 1000) : NaN)) },
      { name: 'eis_alerts_sent_total', help: 'Alerts sent.', type: 'counter', values: [{ value: alerts.sent }] },
      { name: 'eis_alerts_failed_total', help: 'Alerts that could not be sent.', type: 'counter', values: [{ value: alerts.failed }] },
      { name: 'eis_push_devices', help: 'Devices subscribed to the notifications of the app.', values: [{ value: (db.state.push?.subscriptions ?? []).length }] },
      { name: 'eis_push_sent_total', help: 'Notifications sent to the devices.', type: 'counter', values: [{ value: push.sent }] },
      { name: 'eis_push_failed_total', help: 'Notifications that could not be sent to a device.', type: 'counter', values: [{ value: push.failed }] },
      { name: 'eis_backup_last_timestamp_seconds', help: 'Last backup of state.json.', values: [{ value: backups.lastAt ? Math.round(backups.lastAt / 1000) : NaN }] },
      { name: 'eis_backup_ok', help: '1 when the last backup went through (or backups are off).', values: [{ value: backups.lastError ? 0 : 1 }] },
    ]);
  }

  /** « Chrome sur Android », « Safari sur iPhone »… from the User-Agent, to tell the devices apart. */
  function deviceName(agent) {
    const ua = String(agent ?? '');
    const browser = /Edg(A|iOS)?\//.test(ua) ? 'Edge' : /(Firefox|FxiOS)\//.test(ua) ? 'Firefox' : /(Chrome|CriOS)\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : msg('Navigateur');
    // One whole text per system (« {browser} sur {system} » would match any text with « sur »).
    if (/Android/.test(ua)) return msg('{browser} sur Android', { browser });
    if (/iPhone|iPad/.test(ua)) return msg('{browser} sur iPhone ou iPad', { browser });
    if (/Windows/.test(ua)) return msg('{browser} sur Windows', { browser });
    if (/Mac OS X/.test(ua)) return msg('{browser} sur Mac', { browser });
    if (/Linux/.test(ua)) return msg('{browser} sur Linux', { browser });
    return browser;
  }

  Object.assign(app, { alertOutcome, alertQuotas, alertTokens, alerts, backups, health, metrics, notifyPublished, push, restoreBackup, runBackup, tokenExpiry });
}
