// English of the texts written by the server core (src/github*.js, src/claude-*.js,
// src/sources/, src/ops/): matched back by ts() in the browser, translate() for push.
export default {
  // --- src/github.js: token permissions (« used to {use} ») and levels
  'créer le dépôt, appliquer ses réglages, ses topics et ses alertes de sécurité, inviter les collaborateurs':
    'create the repository, apply its settings, topics and security alerts, invite the collaborators',
  'personnaliser les fichiers du dépôt et lire le code': 'customize the repository files and read the code',
  'ajouter les workflows dans .github/workflows': 'add the workflows in .github/workflows',
  'enregistrer le secret CLAUDE_CODE_OAUTH_TOKEN': 'save the CLAUDE_CODE_OAUTH_TOKEN secret',
  'créer l’issue de suivi, les étiquettes et écrire à Claude': 'create the follow-up issue and the labels, and write to Claude',
  'lancer la release et la CI, suivre les exécutions': 'start the release and the CI, follow the runs',
  'lire les informations de base des dépôts': 'read the basic information of the repositories',
  'Watching (dans « Account permissions » du jeton)': 'Watching (in the token’s “Account permissions”)',
  'régler le suivi (« Watch ») du nouveau dépôt et s’abonner à ses issues et pull requests':
    'set the “Watch” of the new repository and subscribe to its issues and pull requests',
  'lire les pull requests': 'read the pull requests',
  écriture: 'write',
  administration: 'admin',
  'Watching (dans « Account permissions » du jeton) ({level}) : sert à {use}': 'Watching (in the token’s “Account permissions”) ({level}): used to {use}',
  '{permission} ({level}) : sert à {use}': '{permission} ({level}): used to {use}',
  'Droit manquant sur le jeton GitHub : {permissions}.': 'Missing permission on the GitHub token: {permissions}.',
  'Droit manquant sur le jeton GitHub : {first} ; {second}.': 'Missing permission on the GitHub token: {first}; {second}.',
  'Droit manquant sur le jeton GitHub : {first} ; {second} ; {third}.': 'Missing permission on the GitHub token: {first}; {second}; {third}.',

  // --- src/github.js: errors, rate limit, quota panel
  "Limite d'appels GitHub atteinte ({limit} {per}), réessayez après {time}.": 'GitHub rate limit reached ({limit} {per}), try again after {time}.',
  "Limite d'appels GitHub atteinte ({limit} {per}).": 'GitHub rate limit reached ({limit} {per}).',
  "Limite d'appels GitHub atteinte, réessayez après {time}.": 'GitHub rate limit reached, try again after {time}.',
  "Limite d'appels GitHub atteinte.": 'GitHub rate limit reached.',
  'par heure pour ce jeton': 'per hour for this token',
  'par minute pour la recherche': 'per minute for search',
  "Limite secondaire de GitHub atteinte (trop d'actions rapprochées) : réessayez dans {seconds} s.":
    'GitHub secondary rate limit reached (too many actions close together): try again in {seconds} s.',
  'clics et divers': 'clicks and other',
  'GitHub injoignable ({reason})': 'GitHub unreachable ({reason})',
  'Accès refusé par l’appli : appel par identifiant de dépôt non autorisé.': 'Access refused by the app: calls by repository ID are not allowed.',
  'Accès refusé par l’appli : adresse GitHub invalide.': 'Access refused by the app: invalid GitHub address.',
  'Accès refusé par l’appli : seuls les dépôts gladys-… sont autorisés ({repo}).': 'Access refused by the app: only gladys-… repositories are allowed ({repo}).',
  'Jeton GitHub refusé (absent, expiré ou révoqué).': 'GitHub token refused (missing, expired or revoked).',
  'GitHub a répondu {status} à {method} {path} : {reply} ({details})': 'GitHub answered {status} to {method} {path}: {reply} ({details})',
  'GitHub a répondu {status} à {method} {path} : {reply}': 'GitHub answered {status} to {method} {path}: {reply}',
  'GitHub a répondu {status} à {method} {path} ({details})': 'GitHub answered {status} to {method} {path} ({details})',
  'GitHub a répondu {status} à {method} {path}': 'GitHub answered {status} to {method} {path}',

  // --- src/github-check.js: GitHub token check (Settings, My account)
  'Aucun jeton : collez-le dans la page Réglages.': 'No token: paste it in the Settings page.',
  'créer et régler les dépôts, issues, secrets': 'create and configure the repositories, issues, secrets',
  'ajouter les workflows .github/workflows': 'add the .github/workflows workflows',
  'Jeton classique : un jeton fine-grained est recommandé (droits plus limités).': 'Classic token: a fine-grained token is recommended (more limited permissions).',
  'Compte cible « {owner} » introuvable : {error}': 'Target account “{owner}” not found: {error}',
  'Écriture vérifiable seulement au premier lancement.': 'Write access can only be checked at the first launch.',
  'Aucun dépôt de {owner} pour tester les droits : ils seront vérifiés au premier lancement.':
    'No repository of {owner} to test the permissions: they will be checked at the first launch.',
  'Droits manquants : {permissions}.': 'Missing permissions: {permissions}.',
  'Droits testés sur {repo} sans rien modifier.': 'Permissions tested on {repo} without changing anything.',

  // --- src/claude-check.js: « Tester le jeton Claude »
  'Jeton expiré : générez-en un nouveau. ({details})': 'Token expired: generate a new one. ({details})',
  'Jeton refusé par Claude (invalide ou révoqué) : générez-en un nouveau avec « claude setup-token » et collez la longue ligne qui commence par « sk-ant-oat01- » (pas le code affiché après la connexion). ({details})':
    'Token refused by Claude (invalid or revoked): generate a new one with “claude setup-token” and paste the long line that starts with “sk-ant-oat01-” (not the code shown after signing in). ({details})',
  'Le jeton marche, mais la limite de l’abonnement est atteinte pour le moment. ({details})':
    'The token works, but the subscription limit is reached for now. ({details})',
  'Un autre test est en cours : réessayez dans quelques minutes.': 'Another test is in progress: try again in a few minutes.',
  'Délai dépassé (5 minutes) : vérifiez l’accès du serveur à Internet.': 'Timed out (5 minutes): check the server’s Internet access.',
  'Téléchargement de Claude Code impossible (npm, code {code}). {output}': 'Could not download Claude Code (npm, code {code}). {output}',
  'Téléchargement de Claude Code impossible (npm, code {code}).': 'Could not download Claude Code (npm, code {code}).',
  'Le jeton fonctionne avec le modèle {model} : Claude a répondu « {answer} ».': 'The token works with the model {model}: Claude answered “{answer}”.',
  'Le jeton fonctionne avec le modèle {model} : Claude a répondu.': 'The token works with the model {model}: Claude answered.',
  'Le jeton fonctionne : Claude a répondu « {answer} ».': 'The token works: Claude answered “{answer}”.',
  'Le jeton fonctionne : Claude a répondu.': 'The token works: Claude answered.',
  'Claude Code s’est arrêté (code {code}).': 'Claude Code stopped (code {code}).',
  'Commande « {command} » introuvable.': 'Command “{command}” not found.',

  // --- src/claude-setup.js: Claude token generation
  'Ce n’est pas un jeton Claude : un jeton commence par « sk-ant-oat01- » et c’est la longue ligne affichée à la fin de « claude setup-token ». Ce que vous avez collé ressemble au code affiché après la connexion (avec un « # ») : ce code n’est pas le jeton.':
    'This is not a Claude token: a token starts with “sk-ant-oat01-” and is the long line shown at the end of “claude setup-token”. What you pasted looks like the code shown after signing in (with a “#”): that code is not the token.',
  'Ce n’est pas un jeton Claude : un jeton commence par « sk-ant-oat01- » et c’est la longue ligne affichée à la fin de « claude setup-token ». Il contient un espace ou un retour à la ligne : copiez-le en entier, sur une seule ligne.':
    'This is not a Claude token: a token starts with “sk-ant-oat01-” and is the long line shown at the end of “claude setup-token”. It contains a space or a line break: copy it whole, on a single line.',
  'Ce n’est pas un jeton Claude : un jeton commence par « sk-ant-oat01- » et c’est la longue ligne affichée à la fin de « claude setup-token ».':
    'This is not a Claude token: a token starts with “sk-ant-oat01-” and is the long line shown at the end of “claude setup-token”.',
  '(format inconnu, {count} caractères)': '(unknown format, {count} characters)',
  'Délai dépassé (10 minutes) : recommencez.': 'Timed out (10 minutes): start again.',
  'Commande « {command} » introuvable dans l’image.': 'Command “{command}” not found in the image.',
  'La commande s’est arrêtée sans donner de jeton. {output}': 'The command stopped without giving a token. {output}',
  'La commande s’est arrêtée sans donner de jeton.': 'The command stopped without giving a token.',
  'Code refusé par Claude ({reason}). Recommencez la génération : nouveau lien, nouvelle connexion, puis collez le nouveau code (bouton « Copier le code »).':
    'Code refused by Claude ({reason}). Start the generation again: new link, new sign-in, then paste the new code (“Copy code” button).',
  'Aucune génération en cours.': 'No generation in progress.',
  'Pas encore prêt : attendez le lien de connexion.': 'Not ready yet: wait for the sign-in link.',
  'Code invalide : copiez le code entier affiché après la connexion.': 'Invalid code: copy the whole code shown after signing in.',
  'Pas de jeton reçu après le code. {output}': 'No token received after the code. {output}',
  'Pas de jeton reçu après le code.': 'No token received after the code.',
  'Jeton reçu mais non enregistré : {error}': 'Token received but not saved: {error}',

  // --- src/sources/tracker.js: tracker format, notes on the cards
  "Le format du tracker a changé : {file} n'a plus la ou les colonnes « {missing} ». Colonnes trouvées : {found}.":
    'The tracker format has changed: {file} no longer has the column(s) “{missing}”. Columns found: {found}.',
  '(aucune)': '(none)',
  "Le tracker indique « {status} », mais l'intégration liée est « {linkedStatus} »": 'The tracker says “{status}”, but the linked integration is “{linkedStatus}”',
  "Le tracker indique « {status} », mais le nom correspond à l'intégration « {name} »": 'The tracker says “{status}”, but the name matches the integration “{name}”',
  'Lancée depuis cette appli (en attente du tracker)': 'Launched from this app (waiting for the tracker)',
  'En attente de la prochaine mise à jour du tracker': 'Waiting for the next tracker update',
  "Doublon possible : même marque que « {name} » ({status}), vérifiez que ce n'est pas la même chose":
    'Possible duplicate: same brand as “{name}” ({status}), check that it is not the same thing',

  // --- src/sources/forum.js: forum account, posts
  'Code incomplet : copiez tout le code affiché par le forum.': 'Incomplete code: copy the whole code shown by the forum.',
  'Code illisible : il ne correspond pas à la dernière demande. Recommencez la connexion.': 'Unreadable code: it does not match the last request. Start the connection again.',
  'Code illisible.': 'Unreadable code.',
  'Code refusé : il ne correspond pas à cette demande.': 'Code refused: it does not match this request.',
  'Le forum n’a pas donné de clé.': 'The forum gave no key.',
  'Le forum refuse la clé (réponse {status}).': 'The forum refuses the key (response {status}).',
  'Le forum a refusé le message, et le dernier message du sujet est introuvable.': 'The forum refused the post, and the last post of the topic cannot be found.',
  'Le forum a refusé le message (réponses consécutives), et le dernier message du sujet n’est pas le vôtre.':
    'The forum refused the post (consecutive replies), and the last post of the topic is not yours.',
  'réponse {status}': 'response {status}',
  'Le forum a refusé la modification du dernier message : {reason}': 'The forum refused the edit of the last post: {reason}',
  'Le forum a refusé le message : {reason}': 'The forum refused the post: {reason}',

  // --- src/sources/store.js, services.js
  'Format inattendu du catalogue du store (index-lite.json sans "integrations").': 'Unexpected format of the store catalog (index-lite.json without "integrations").',
  'Format inattendu de la page d’état (summary.json sans "components").': 'Unexpected format of the status page (summary.json without "components").',

  // --- src/ops/alerts.js: test alert (Settings → Alerts)
  'adresse ntfy sans sujet (ex. https://ntfy.sh/mon-sujet)': 'ntfy address without a topic (e.g. https://ntfy.sh/my-topic)',
  'Aucune adresse d’alerte réglée.': 'No alert address set.',
  'service d’alerte injoignable ({reason})': 'alert service unreachable ({reason})',
  'le service d’alerte a répondu {status}': 'the alert service answered {status}',

  // --- src/ops/backup.js: « Restaurer »
  'Nom de sauvegarde inconnu.': 'Unknown backup name.',
  'Sauvegarde {name} introuvable.': 'Backup {name} not found.',
  'Sauvegarde {name} illisible ({error}).': 'Backup {name} unreadable ({error}).',
  'Sauvegarde {name} illisible : ce n’est pas du JSON.': 'Backup {name} unreadable: it is not JSON.',
  'Sauvegarde {name} refusée : ce n’est pas un état de l’appli.': 'Backup {name} refused: it is not a state of the app.',

  // --- src/ops/token-expiry.js
  'a expiré le {day}': 'expired on {day}',
  'expire aujourd’hui ({time})': 'expires today ({time})',
  'expire dans {n} jour (le {day})': 'expires in {n} day (on {day})',
  'expire dans {n} jours (le {day})': 'expires in {n} days (on {day})',
};
