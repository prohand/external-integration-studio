// -----------------------------------------------------------------------------
// Application: wires the configuration, the storage, the sources and the
// routes into one node:http server.
//
// The application is made of parts (src/app/*.js). Each one is installed on
// the same `app` object: it takes from it what the parts before it have set
// (clients, caches, runners, helpers), declares its routes on `app.router`,
// and adds what the others need. The order below matters only for the objects
// read at install time; a function of a later part is looked up when called.
// -----------------------------------------------------------------------------

import { Hub } from './sse.js';
import { installAnnounce } from './app/announce.js';
import { installAutopilot } from './app/autopilot.js';
import { installBranches } from './app/branches.js';
import { installClaudeRepos } from './app/claude-repos.js';
import { installClaudeTokens } from './app/claude-tokens.js';
import { installCore } from './app/core.js';
import { installDev } from './app/dev.js';
import { installFeatures } from './app/features.js';
import { installForum } from './app/forum.js';
import { installHttp } from './app/http.js';
import { installImport } from './app/import.js';
import { installInsights } from './app/insights.js';
import { installLaunches } from './app/launches.js';
import { installOps } from './app/ops.js';
import { installPublish } from './app/publish.js';
import { installSettings } from './app/settings.js';

export { APP_VERSION, REAL_LAUNCH_READY } from './app/shared.js';

const PARTS = [
  installCore, // GitHub clients, sources, dashboard, runners
  installOps, // health, metrics, alerts, backups
  installSettings, // status, dashboard and settings routes
  installForum, // forum account, announcements by hand
  installAnnounce, // automatic forum announcements
  installLaunches, // launches and batches
  installPublish, // publication
  installDev, // « Développement » tab
  installFeatures, // « Mes intégrations », « Demander à Claude », « Terminer »
  installBranches, // « Mes intégrations »: branches left open on the repositories
  installClaudeRepos, // « Mes intégrations »: « Jeton Claude », « Brancher Claude »
  installImport, // import, invitations, « Issues et PR »
  installInsights, // « Statistiques », actions behind the reference
  installAutopilot, // automatic end of development
  installClaudeTokens, // Claude token generated and tested on the server
  installHttp, // the HTTP server
];

export function createApp({ config, db, hub = new Hub(), claudeSteps }) {
  const app = { config, db, hub, claudeSteps };
  for (const install of PARTS) install(app);

  // Passes of the background loops, counted for /metrics.
  app.health.wrap('fin automatique', app.autopilot, 'checkAll');
  app.health.wrap('suivi des issues et PR', app.threads, 'checkAll');
  app.health.wrap('file et suivi « Terminer »', app.featuresLoop, 'tick');

  const { server, router, cache, sources, dashboard, runner, publisher, github, githubCache, monitor, auth, claudeSetup, claudeCheck, dropSharedClaudeToken, resumeBatches, resumePublications, threads, autopilot, featuresLoop, health, alerts, backups, runBackup, push, startDueBatches, alertTokens } = app;
  return { server, router, cache, sources, dashboard, runner, publisher, hub, github, githubCache, monitor, auth, claudeSetup, claudeCheck, dropSharedClaudeToken, resumeBatches, resumePublications, threads, autopilot, featuresLoop, health, alerts, backups, runBackup, push, startDueBatches, alertTokens };
}
