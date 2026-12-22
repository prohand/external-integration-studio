// -----------------------------------------------------------------------------
// HTTP: one handler for the API, the health check, the metrics and the static files.
// One part of the application: see ../app.js, which installs the parts in order
// on the shared `app` object.
// -----------------------------------------------------------------------------

import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { log } from '../log.js';
import { roleRank } from '../auth/service.js';
import { ApiError, clientInfo, hostName, isHostAllowed, readJsonBody, send, serveStatic } from '../web.js';
import { PUBLIC_DIR } from './shared.js';
import { msg } from '../i18n.js';

/** @param {object} app - what the parts share (see ../app.js) */
export function installHttp(app) {
  const { auth, autopilot, claudeCheck, claudeSetup, config, db, hub, metrics, monitor, router, threads } = app;

  // --- HTTP -----------------------------------------------------------------------

  async function handle(req, res) {
    if (!URL.canParse(req.url, 'http://local')) return send(req, res, 400, { error: msg('Requête refusée.') });
    const url = new URL(req.url, 'http://local');
    let path = url.pathname;
    const client = clientInfo(req, config.trustProxy);

    // Health check: always answered, without auth or base path (Docker).
    // 503 when the state cannot be saved any more (disk full, rights): the container is shown unhealthy.
    if (path === '/healthz') return db.lastError ? send(req, res, 503, { ok: false, error: 'state.json non enregistré' }) : send(req, res, 200, { ok: true });
    // Numbers for a monitoring tool (Prometheus format): only with METRICS_TOKEN set, and given by the caller.
    if (path === '/metrics') {
      const given = Buffer.from(String(req.headers.authorization ?? '').replace(/^Bearer /i, ''));
      const wanted = Buffer.from(config.metricsToken);
      if (!config.metricsToken || given.length !== wanted.length || !timingSafeEqual(given, wanted)) return send(req, res, 404, { error: msg('Introuvable') });
      return send(req, res, 200, metrics(), { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' });
    }

    // DNS rebinding guard: a page of another site that resolves to this
    // server must not be able to call the API as same-origin.
    if (!isHostAllowed(req.headers.host, config.allowedHosts)) {
      log.warn(msg('Nom d’hôte refusé'), { host: String(req.headers.host ?? '').slice(0, 100), ip: client.ip });
      return send(req, res, 421, {
        error: msg('Nom d’hôte « {host} » non autorisé : ajoutez-le à ALLOWED_HOSTS dans .env.', { host: hostName(req.headers.host) }),
      });
    }

    if (config.basePath) {
      if (path === config.basePath) {
        res.writeHead(301, { location: `${config.basePath}/${url.search}` });
        return res.end();
      }
      if (!path.startsWith(`${config.basePath}/`)) return send(req, res, 404, { error: msg('Introuvable') });
      path = path.slice(config.basePath.length);
    }

    if (path.startsWith('/api/')) {
      // Requests that change something must come from the app itself
      // (custom header = no cross-site form, no simple CORS request).
      if (!['GET', 'HEAD'].includes(req.method)) {
        const site = req.headers['sec-fetch-site'];
        if (req.headers['x-requested-with'] !== 'integration-studio' || site === 'cross-site') {
          return send(req, res, 403, { error: msg('Requête refusée.') });
        }
      }
      const found = router.match(req.method === 'HEAD' ? 'GET' : req.method, path);
      if (!found) return send(req, res, 404, { error: msg('Introuvable') });
      if (found.badRequest) return send(req, res, 400, { error: msg('Requête refusée.') });
      if (found.methodNotAllowed) return send(req, res, 405, { error: msg('Méthode non autorisée') });

      // Accounts: who is calling, and may they do this?
      const who = auth.authenticate(req);
      if (!found.options.public) {
        if (!who) return send(req, res, 401, { error: msg('Connexion requise.'), details: { login: true } });
        if (who.access !== 'full' && !found.options.restricted) {
          const why =
            who.access === 'password'
              ? msg('Changez d’abord votre mot de passe (page Mon compte).')
              : msg('Activez d’abord la double authentification (page Mon compte).');
          return send(req, res, 403, { error: why, details: { access: who.access } });
        }
        const needed = found.options.role ?? (['GET', 'HEAD'].includes(req.method) ? 'viewer' : 'member');
        if (roleRank(who.user.role) < roleRank(needed)) {
          return send(req, res, 403, { error: msg('Votre rôle ne permet pas cette action.') });
        }
      }
      try {
        const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readJsonBody(req) : undefined;
        const result = await found.handler({
          req,
          res,
          params: found.params,
          query: url.searchParams,
          body,
          client,
          auth: who,
        });
        if (result !== undefined && !res.headersSent) send(req, res, 200, result);
      } catch (err) {
        // A bug or a system error (file path, stack…) is not shown: only in the logs. Errors of
        // GitHub, the forum… are (written for the person, they say what to do).
        const internal = !(err instanceof ApiError) && (err instanceof TypeError || err instanceof ReferenceError || err instanceof SyntaxError || err instanceof RangeError || /^E[A-Z]+$/.test(String(err.code ?? '')));
        const status = err instanceof ApiError ? err.status : internal ? 500 : 502;
        if (!(err instanceof ApiError)) log.error(msg('{method} {path} a échoué', { method: req.method, path }), { error: err.message });
        const message = internal ? msg('Erreur interne de l’appli : le détail est dans les journaux du serveur.') : err.message;
        if (!res.headersSent) send(req, res, status, { error: message, details: internal ? undefined : err.details });
        else res.end();
      }
      return undefined;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      if (await serveStatic(req, res, PUBLIC_DIR, path, config.basePath)) return undefined;
    }
    return send(req, res, 404, { error: msg('Introuvable') });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      log.error(msg('Erreur inattendue'), { error: err.message });
      if (!res.headersSent) send(req, res, 500, { error: msg('Erreur interne') });
    });
  });
  // SSE connections stay open: keep Node's default timeouts out of their way.
  server.requestTimeout = 0;
  server.headersTimeout = 30_000;
  server.on('close', () => {
    monitor.stopAll();
    threads.stop();
    autopilot.stop();
    hub.closeAll();
    claudeSetup.close();
    claudeCheck.close();
  });

  Object.assign(app, { server });
}
