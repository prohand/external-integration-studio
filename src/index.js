// -----------------------------------------------------------------------------
// Entry point: `node src/index.js`.
// -----------------------------------------------------------------------------

import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { Db } from './db.js';
import { GITHUB_CACHE_SAVE_MS } from './github-cache.js';
import { BACKUP_CHECK_MS } from './ops/backup.js';
import { callsLastHour } from './github.js';
import { log, registerSecret, setLogLang, setLogLevel } from './log.js';
import { msg } from './i18n.js';

try {
  process.loadEnvFile();
} catch {
  // No .env file: the environment (docker compose env_file) is used as-is.
}

let config;
try {
  config = loadConfig();
} catch (err) {
  process.stderr.write(`${msg('Configuration refusée : {error}', { error: err.message })}\n`);
  process.exit(1);
}
setLogLevel(config.logLevel);
if (process.env.GITHUB_TOKEN) {
  registerSecret(process.env.GITHUB_TOKEN);
  log.warn(msg('GITHUB_TOKEN dans .env est ignoré : le jeton GitHub se règle seulement dans la page Réglages. Retirez cette ligne de .env.'));
}
registerSecret(config.appPassword);

const db = await new Db(config.dataDir).load();
setLogLang(db.state.settings?.serverLang); // Réglages → Alertes
for (const value of Object.values(db.state.secrets)) registerSecret(value);
const app = createApp({ config, db });
await app.auth.init();
await app.dropSharedClaudeToken(); // accounts on: no Claude token shared between people
await app.claudeSetup.cleanup(); // leftovers of a token generation stopped by a restart
await app.claudeCheck.cleanup(); // same for a token test
await app.runner.recover();
const cutPublications = await app.publisher.recover();
await app.resumeBatches(); // batches stopped by a restart go on
await app.resumePublications(cutPublications); // publications too, from the step cut
app.threads.start(); // watch mode « Issues et pull requests »
app.autopilot.start(); // automatic merge and publication (Réglages)
app.featuresLoop.start(); // « Demander à Claude » queue and « Terminer » follow-up
// Once an hour: who spent the GitHub quota (all tokens), to find what eats the 5 000 calls.
setInterval(() => {
  const calls = callsLastHour();
  if (!calls.length) return;
  const total = calls.reduce((n, c) => n + c.count, 0);
  const free = calls.reduce((n, c) => n + c.free, 0);
  log.info(
    msg('Appels GitHub de la dernière heure : {total} comptés, {free} gratuits (304) — {sources}', {
      total,
      free,
      sources: calls.map((c) => `${c.source} ${c.count}${c.free ? ` (+${c.free})` : ''}`).join(', '),
    }),
  );
}, 3600_000).unref();
// Answers of the conditional GETs saved now and then (and at shutdown): a restart costs no full pass.
setInterval(() => app.githubCache.save(), GITHUB_CACHE_SAVE_MS).unref();
// Backup of state.json: today's one now when missing, then checked every hour.
if (config.backupKeep) {
  app.runBackup();
  setInterval(() => app.runBackup(), BACKUP_CHECK_MS).unref();
}
// Downloads the community topic in the background: the first name check is then quick.
app.sources.claims().catch((err) => log.warn(msg('Sujet du forum non lu : {error}', { error: err.message })));

app.server.listen(config.port, config.host, () => {
  const address = `${config.host}:${config.port}${config.basePath || ''}/`;
  const accounts = config.noPassword ? msg('comptes désactivés : NO_PASSWORD=true') : msg('comptes actifs');
  log.info(
    config.dryRun
      ? msg("External Integration Studio à l'écoute sur {address} (mode simulation) ({accounts})", { address, accounts })
      : msg("External Integration Studio à l'écoute sur {address} ({accounts})", { address, accounts }),
  );
  // In Docker, « 0.0.0.0:3000 » above is inside the container: say where the
  // port is published on the host (docker-compose.yml: 127.0.0.1 unless BIND_ADDRESS).
  if (process.env.EIS_DOCKER) log.info(publishedHint(process.env));
});

function publishedHint(env) {
  const bind = env.BIND_ADDRESS || '127.0.0.1';
  const port = env.HOST_PORT || '3000';
  if (bind !== '127.0.0.1' && bind !== 'localhost') return msg("Port publié par docker compose (d'après .env) : {bind}:{port}", { bind, port });
  return msg(
    "Port publié par docker compose (d'après .env) : 127.0.0.1:{port}, donc joignable depuis ce serveur seulement (http://localhost:{port}). Depuis un autre poste : un reverse proxy, ou BIND_ADDRESS=0.0.0.0 dans .env puis « docker compose up -d ».",
    { port },
  );
}

// Read the tracker headers at startup: a format change shows up right away.
app.sources.tracker().then(
  ({ value }) =>
    log.info(msg('Tracker lu : {ideas} idées, {integrations} intégrations', { ideas: value.ideas.length, integrations: value.integrations.length })),
  (err) => log.error(msg('Tracker illisible au démarrage : {error}', { error: err.message })),
);

function shutdown(signal) {
  log.info(msg('{signal} reçu, arrêt', { signal }));
  // Exit once the server is closed, the state and the GitHub answers are saved (3 s at most).
  const closed = new Promise((resolve) => app.server.close(resolve));
  app.server.closeAllConnections?.();
  Promise.all([closed.then(() => db.flush()), app.githubCache.save().catch(() => {})]).finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
