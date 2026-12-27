// English of the server logs (log.info / warn / error in src/) and of the startup
// messages: written when Réglages → Alertes → « Langue des journaux et des alertes »
// is English (src/log.js, translate()). Also the alerts sent outside the app.
export default {
  // --- src/index.js, src/config.js: startup
  'Configuration refusée : {error}': 'Configuration refused: {error}',
  'METRICS_TOKEN est trop court : 16 caractères minimum, sans espace.': 'METRICS_TOKEN is too short: 16 characters minimum, no spaces.',
  'PUBLIC_URL invalide : "{url}" (ex. https://creator.mondomaine.fr)': 'Invalid PUBLIC_URL: "{url}" (e.g. https://creator.mydomain.com)',
  'PUBLIC_URL doit commencer par https://': 'PUBLIC_URL must start with https://',
  'APP_PASSWORD est trop court : {min} caractères minimum.': 'APP_PASSWORD is too short: {min} characters minimum.',
  'GITHUB_TOKEN dans .env est ignoré : le jeton GitHub se règle seulement dans la page Réglages. Retirez cette ligne de .env.':
    'GITHUB_TOKEN in .env is ignored: the GitHub token is set only in the Settings page. Remove this line from .env.',
  'Appels GitHub de la dernière heure : {total} comptés, {free} gratuits (304) — {sources}': 'GitHub calls in the last hour: {total} counted, {free} free (304) — {sources}',
  'Sujet du forum non lu : {error}': 'Forum topic not read: {error}',
  'comptes désactivés : NO_PASSWORD=true': 'accounts off: NO_PASSWORD=true',
  'comptes actifs': 'accounts on',
  "External Integration Studio à l'écoute sur {address} (mode simulation) ({accounts})": 'External Integration Studio listening on {address} (simulation mode) ({accounts})',
  "External Integration Studio à l'écoute sur {address} ({accounts})": 'External Integration Studio listening on {address} ({accounts})',
  "Port publié par docker compose (d'après .env) : {bind}:{port}": 'Port published by docker compose (from .env): {bind}:{port}',
  "Port publié par docker compose (d'après .env) : 127.0.0.1:{port}, donc joignable depuis ce serveur seulement (http://localhost:{port}). Depuis un autre poste : un reverse proxy, ou BIND_ADDRESS=0.0.0.0 dans .env puis « docker compose up -d ».":
    'Port published by docker compose (from .env): 127.0.0.1:{port}, so reachable from this server only (http://localhost:{port}). From another machine: a reverse proxy, or BIND_ADDRESS=0.0.0.0 in .env then “docker compose up -d”.',
  'Tracker lu : {ideas} idées, {integrations} intégrations': 'Tracker read: {ideas} ideas, {integrations} integrations',
  'Tracker illisible au démarrage : {error}': 'Tracker unreadable at startup: {error}',
  '{signal} reçu, arrêt': '{signal} received, stopping',

  // --- src/auth/service.js: accounts, first start
  'Compte : {action}': 'Account: {action}',
  'Journal non écrit : {error}': 'Audit log not written: {error}',
  'APP_PASSWORD n’est plus utilisé (des comptes existent déjà) : vous pouvez le retirer de .env.':
    'APP_PASSWORD is no longer used (accounts already exist): you can remove it from .env.',
  'Compte administrateur « {username} » créé avec APP_PASSWORD. Connectez-vous, puis retirez APP_PASSWORD de .env.':
    'Administrator account “{username}” created with APP_PASSWORD. Sign in, then remove APP_PASSWORD from .env.',
  'APP_USER / APP_PASSWORD refusés ({error}) : code d’installation à la place.': 'APP_USER / APP_PASSWORD refused ({error}): setup code instead.',
  'Première installation : ouvrez l’appli et entrez ce code pour créer le compte administrateur : {code}':
    'First install: open the app and enter this code to create the administrator account: {code}',
  'Compte du forum de l’appli rattaché à {username} (il est maintenant personnel).': 'The app’s forum account is now attached to {username} (it is now personal).',

  // --- src/app/http.js
  'Nom d’hôte refusé': 'Host name refused',
  '{method} {path} a échoué': '{method} {path} failed',
  'Erreur inattendue': 'Unexpected error',

  // --- src/app/core.js, src/app/forum.js, src/app/announce.js
  'Jeton Claude commun supprimé : chaque personne utilise son propre abonnement (Mon compte → Claude).':
    'Shared Claude token removed: each person uses their own subscription (My account → Claude).',
  'Révocation de la clé du forum impossible : {error}': 'Could not revoke the forum key: {error}',
  'Annonce « sorties » : compte du forum non connecté, à poster depuis « Mes intégrations ».':
    '“Releases” announcement: forum account not connected, post it from “My integrations”.',
  'Annonce « sorties » non postée : {error}': '“Releases” announcement not posted: {error}',
  'Annonce « sorties » : {error}': '“Releases” announcement: {error}',

  // --- src/app/ops.js: backups
  'Sauvegarde écrite : {name}': 'Backup written: {name}',
  'Sauvegarde de state.json en échec : {error}': 'Backup of state.json failed: {error}',
  'state.json restauré depuis {name} (état d’avant : backups/{safety})': 'state.json restored from {name} (previous state: backups/{safety})',
  'state.json restauré depuis {name}': 'state.json restored from {name}',

  // --- src/ops/alerts.js, src/ops/push.js, src/app/settings.js
  'Alerte non envoyée ({title}) : {error}': 'Alert not sent ({title}): {error}',
  'Alerte envoyée : {title}': 'Alert sent: {title}',
  'Notification non envoyée ({title}) : {error}': 'Notification not sent ({title}): {error}',
  'Alerte d’essai : les alertes arrivent bien ici.': 'Test alert: alerts do arrive here.',

  // --- src/claude-setup.js, src/claude-check.js: Claude token
  'Dossier {dir} non supprimé : {error}': 'Folder {dir} not deleted: {error}',
  'Jeton Claude : téléchargement de Claude Code pour {username}': 'Claude token: downloading Claude Code for {username}',
  'Jeton Claude généré pour {username}': 'Claude token generated for {username}',
  'Jeton Claude : échec de la génération ({username}) : {error}': 'Claude token: generation failed ({username}): {error}',
  'Test du jeton Claude : téléchargement de Claude Code pour {username}': 'Claude token test: downloading Claude Code for {username}',
  'Jeton Claude testé avec succès ({username}, {target})': 'Claude token tested successfully ({username}, {target})',
  'Test du jeton Claude en échec ({username}) : {error}': 'Claude token test failed ({username}): {error}',

  // --- src/github-cache.js
  'Réponses GitHub gardées illisibles ({file}), ignorées : {error}': 'Saved GitHub answers unreadable ({file}), ignored: {error}',
  'Réponses GitHub non enregistrées : {error}': 'GitHub answers not saved: {error}',

  // --- src/launch/runner.js, src/app/launches.js: launches and batches
  'Ce lancement {id} interrompu': 'Launch {id} interrupted',
  'Cette publication {id} interrompu': 'Publication {id} interrupted',
  'Annonce « Je prends » de {name} : {error}': '“I’m taking it” announcement of {name}: {error}',
  'Lot {id} terminé': 'Batch {id} finished',
  'Lot {id} : heure de démarrage atteinte, lancements': 'Batch {id}: start time reached, launching',
  'Lot {id} interrompu': 'Batch {id} interrupted',
  'Lots programmés : {error}': 'Scheduled batches: {error}',

  // --- src/app/features.js, src/app/branches.js: My integrations
  '{repo} : issue de suivi non créée ({error})': '{repo}: tracking issue not created ({error})',
  '{repo} : branche principale renommée en {branch}': '{repo}: default branch renamed to {branch}',
  '{repo} : claude.yml trouvé, Claude activé': '{repo}: claude.yml found, Claude on',
  '{repo} : plus de claude.yml, Claude désactivé': '{repo}: no more claude.yml, Claude off',
  'Cache de Mes intégrations non enregistré : {error}': 'My integrations cache not saved: {error}',
  'Mes intégrations : {done} / {total} dépôts lus': 'My integrations: {done} / {total} repositories read',
  'Mes intégrations : {total} dépôts lus en {seconds} s': 'My integrations: {total} repositories read in {seconds} s',
  'Lecture de Mes intégrations interrompue : {error}': 'Reading of My integrations interrupted: {error}',
  'File « Demander à Claude » ({repo}) : {error}': '“Ask Claude” queue ({repo}): {error}',
  'File « Demander à Claude » : {error}': '“Ask Claude” queue: {error}',
  'Suivi « Terminer » : {error}': '“Finish” follow-up: {error}',
  'Cache des branches non enregistré : {error}': 'Branches cache not saved: {error}',
  'Lecture des branches interrompue : {error}': 'Reading of the branches interrupted: {error}',
  'Suppression de branches interrompue : {error}': 'Branch deletion interrupted: {error}',
  'Nettoyage des branches de {repo} : {error}': 'Branch cleanup of {repo}: {error}',

  // --- src/live/: follow-up, autopilot, issues and pull requests
  'Suivi du développement {id} : {error}': 'Development follow-up {id}: {error}',
  'Fin du développement automatique ({repo}) : {error}': 'Automatic end of development ({repo}): {error}',
  '{repo} : pull request #{number} fusionnée, publication automatique': '{repo}: pull request #{number} merged, automatic publication',
  '{repo} : pull request de Claude ouverte automatiquement': '{repo}: Claude’s pull request opened automatically',
  '{repo} : Claude relancé automatiquement ({why}, {n}/{max})': '{repo}: Claude restarted automatically ({why}, {n}/{max})',
  // {why} of the line above (written with inLang('fr', …), see github-app.js): here to be found by its shape
  'la dernière exécution a atteint la limite de {turns} tours': 'the last run reached the limit of {turns} turns',
  '{repo} : CI verte, pull request #{number} fusionnée automatiquement, publication': '{repo}: CI green, pull request #{number} merged automatically, publishing',
  '{repo} : CI en échec, correction demandée à Claude ({n}/{max})': '{repo}: CI failing, fix asked to Claude ({n}/{max})',
  'Recherche des pull requests Dependabot : {error} (lecture dépôt par dépôt)': 'Search for Dependabot pull requests: {error} (reading repository by repository)',
  '{repo} : pull request Dependabot #{number} fusionnée (« {title} »)': '{repo}: Dependabot pull request #{number} merged (“{title}”)',
  '{repo} : pull request Dependabot #{number} non fusionnée ({error})': '{repo}: Dependabot pull request #{number} not merged ({error})',
  'Suivi des issues et PR de {repo} : {error}': 'Follow-up of the issues and PRs of {repo}: {error}',
  'Recherche des nouvelles issues et pull requests : {error} (lecture dépôt par dépôt)': 'Search for new issues and pull requests: {error} (reading repository by repository)',
  'Abonné à la pull request #{number} de {repo}': 'Subscribed to pull request #{number} of {repo}',
  'Abonné à l’issue #{number} de {repo}': 'Subscribed to issue #{number} of {repo}',
};
