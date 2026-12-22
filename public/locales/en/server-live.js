// Texts written by the server for live development (src/live/, src/app/features.js,
// autopilot.js, dev.js): activity feed, alerts, « Terminer » outcomes, import reasons…
export default {
  // --- src/live/dev.js: activity feed and alerts ---
  échec: 'failure',
  annulé: 'cancelled',
  'délai dépassé': 'timed out',
  'Réponse de Claude : {text}': 'Reply from Claude: {text}',
  'Message de {author} : {text}': 'Message from {author}: {text}',
  'Claude a démarré': 'Claude started',
  'Claude a terminé': 'Claude finished',
  'Claude s’est arrêté ({reason})': 'Claude stopped ({reason})',
  'Pull request #{number} ouverte : {title}': 'Pull request #{number} opened: {title}',
  'Pull request #{number} fusionnée': 'Pull request #{number} merged',
  'Commit {sha} : {message}': 'Commit {sha}: {message}',
  'CI réussie sur {sha}': 'CI passed on {sha}',
  'CI en échec sur {sha}': 'CI failed on {sha}',
  'Limite d’abonnement Claude atteinte : réessayez après {date}.': 'Claude subscription limit reached: try again after {date}.',
  'Limite d’abonnement Claude atteinte.': 'Claude subscription limit reached.',
  'Claude a atteint la limite de {turns} tours avant d’avoir fini : « Relancer Claude » le fait reprendre (ou augmentez le nombre de tours dans Réglages, puis « Appliquer aux dépôts déjà lancés »).':
    'Claude reached the limit of {turns} turns before finishing: “Restart Claude” makes it resume (or raise the number of turns in Settings, then “Apply to repositories already launched”).',
  'La dernière exécution de Claude a échoué.': 'Claude’s last run failed.',
  'CI en échec : {failures}.': 'CI failed: {failures}.',
  'CI en échec : voir le détail.': 'CI failed: see the details.',

  // --- src/live/monitor.js, autopilot.js, threads.js ---
  'CI lancée sur {branch} ({sha})': 'CI started on {branch} ({sha})',
  'page Développement ouverte': 'Development page open',
  'fin automatique': 'automatic finish',
  'suivi des issues et PR': 'issue and PR follow-up',
  'Dépôt introuvable': 'Repository not found',

  // --- src/live/import.js: repositories not offered, errors ---
  'du compte cible : voir l’onglet « Mon compte »': 'from the target account: see the “My account” tab',
  'déjà dans Mes intégrations': 'already in My integrations',
  archivé: 'archived',
  fork: 'fork',
  'lecture seule : il faut le droit d’écriture (demandez-le au propriétaire)': 'read-only: write access is needed (ask the owner for it)',
  'lecture du manifeste impossible : {error}': 'cannot read the manifest: {error}',
  'pas de {file}': 'no {file}',
  '{file} illisible': '{file} unreadable',
  '{file} absent ou illisible sur {branch}.': '{file} missing or unreadable on {branch}.',
  'Issues de {repo} illisibles ({error}) : issue de suivi pas créée, pour ne pas la créer deux fois.':
    'Issues of {repo} unreadable ({error}): tracking issue not created, so as not to create it twice.',

  // --- src/live/features.js: « Terminer » outcomes ---
  '{file} absent ou illisible.': '{file} missing or unreadable.',
  'Rien n’a été demandé à Claude pour cette intégration.': 'Nothing was asked of Claude for this integration.',
  'Déjà publiée depuis la demande.': 'Already published since the request.',
  'Publication en cours.': 'Publishing in progress.',
  'La dernière publication a échoué : voyez la page de suivi.': 'The last publishing failed: see the follow-up page.',
  'Claude travaille encore.': 'Claude is still working.',
  'Claude s’était arrêté avant la fin : relancé.': 'Claude had stopped before the end: restarted.',
  'Limite d’abonnement Claude atteinte : relancé automatiquement quand elle est passée.':
    'Claude subscription limit reached: restarted automatically once it has passed.',
  'Claude s’est arrêté sur une erreur : voyez la page de suivi (« Relancer Claude »).':
    'Claude stopped on an error: see the follow-up page (“Restart Claude”).',
  'Claude n’a encore rien poussé.': 'Claude has not pushed anything yet.',
  'Pull request ouverte, CI lancée.': 'Pull request opened, CI started.',
  'Pull request en brouillon : à passer en « Ready for review ».': 'Draft pull request: switch it to “Ready for review”.',
  'CI lancée sur la pull request.': 'CI started on the pull request.',
  'CI en cours.': 'CI running.',
  'CI en échec : correction demandée à Claude.': 'CI failed: fix requested from Claude.',
  'CI en échec : déjà signalé à Claude, voyez la pull request.': 'CI failed: already reported to Claude, see the pull request.',
  'CI verte : en attente de votre fusion de la pull request.': 'CI green: waiting for you to merge the pull request.',
  'CI verte : pull request fusionnée, publication lancée.': 'CI green: pull request merged, publishing started.',
  'Pull request fusionnée : publication de la nouvelle version lancée.': 'Pull request merged: publishing of the new version started.',

  // --- src/app/features.js ---
  'Mes intégrations': 'My integrations',
  'Dépôt introuvable sur GitHub (supprimé ?).': 'Repository not found on GitHub (deleted?).',
  'Premier développement pas encore publié : Claude ajoute déjà déclencheurs, actions, widgets et langues (voir « Suivi »).':
    'First development not published yet: Claude is already adding triggers, actions, widgets and languages (see “Follow-up”).',
  '« {name} » : premier développement pas encore publié : Claude ajoute déjà déclencheurs, actions, widgets et langues (voir « Suivi »).':
    '“{name}”: first development not published yet: Claude is already adding triggers, actions, widgets and languages (see “Follow-up”).',
  'Claude n’est pas activé sur ce dépôt (pas de claude.yml).': 'Claude is not enabled on this repository (no claude.yml).',
  'Claude n’est pas activé sur « {name} » (pas de claude.yml).': 'Claude is not enabled on “{name}” (no claude.yml).',
  'Lancement en cours : attendez la fin.': 'Launch in progress: wait for it to end.',
  'Publication en cours : attendez la fin.': 'Publishing in progress: wait for it to end.',
  'Claude travaille déjà sur ce dépôt : attendez la fin.': 'Claude is already working on this repository: wait for it to end.',
  'Rien ne manque : déclencheurs, actions de scène, widgets et traductions sont déjà là.':
    'Nothing is missing: triggers, scene actions, widgets and translations are already there.',
  'CLAUDE.md déjà à jour': 'CLAUDE.md already up to date',
  'CLAUDE.md mis à jour': 'CLAUDE.md updated',
  'CLAUDE.md non mis à jour : {error}': 'CLAUDE.md not updated: {error}',
  'Aucune intégration choisie.': 'No integration selected.',
  'Déjà en cours.': 'Already in progress.',
  'file « Demander à Claude »': '“Ask Claude” queue',
  'suivi « Terminer »': '“Finish” follow-up',

  // --- src/app/autopilot.js (audit log), src/app/dev.js ---
  'Intégration retirée de la liste (dépôt {repo} gardé sur GitHub)': 'Integration removed from the list (repository {repo} kept on GitHub)',
  'Intégration oubliée (dépôt {repo} supprimé)': 'Integration forgotten (repository {repo} deleted)',
  'Claude relancé à la main : en attente de sa nouvelle exécution.': 'Claude restarted by hand: waiting for its new run.',
  'Aucune branche de travail trouvée.': 'No working branch found.',

  // --- stops of Claude (src/live/dev.js), the automatic end, branches, import, queue ---
  'Journal de Claude illisible pour l’instant : {error}': 'Claude’s log cannot be read for now: {error}',
  'La dernière exécution de Claude a dépassé la durée maximale avant d’avoir fini : « Relancer Claude » le fait reprendre.':
    'Claude’s last run went over the maximum duration before finishing: “Restart Claude” makes it resume.',
  'La dernière exécution de Claude a été annulée avant la fin : « Relancer Claude » le fait reprendre.':
    'Claude’s last run was cancelled before the end: “Restart Claude” makes it resume.',
  'la dernière exécution a dépassé la durée maximale': 'the last run went over the maximum duration',
  'Fin du développement automatique : dernier passage non enregistré ({error})': 'Automatic end of development: last pass not saved ({error})',
  'Nom de branche invalide.': 'Invalid branch name.',
  'import déjà commencé': 'import already started',
  'Demande à Claude déjà en cours d’envoi.': 'Request to Claude already being sent.',

  // --- conflicts of Claude's pull request, end of development per integration ---
  'La pull request #{number} est en conflit avec la branche {base}. Fusionne {base} dans la branche de la pull request, règle les conflits en gardant le travail des deux côtés, relance npm test, npm run lint et npm run format:check, puis pousse sur la même branche.':
    'Pull request #{number} conflicts with the {base} branch. Merge {base} into the branch of the pull request, resolve the conflicts keeping the work of both sides, run npm test, npm run lint and npm run format:check again, then push to the same branch.',
  '{repo} : pull request #{number} en conflit, résolution demandée à Claude ({n}/{max})': '{repo}: pull request #{number} has conflicts, Claude was asked to resolve them ({n}/{max})',
  'Pull request en conflit : résolution demandée à Claude.': 'Pull request with conflicts: Claude was asked to resolve them.',
  'Pull request encore en conflit après les demandes à Claude : à régler à la main.': 'Pull request still in conflict after the requests to Claude: to be resolved by hand.',
  'Dépôt d’un autre compte ({owner}) : rien n’y est fusionné ni publié automatiquement. « Terminer » et « Publier » restent possibles.':
    'Repository of another account ({owner}): nothing is merged or published there automatically. “Finish” and “Publish” remain possible.',
};
