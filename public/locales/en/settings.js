// Settings page, launch form and its specification templates
// (views/settings.js, views/launch.js, views/spec-templates.js).
export default {
  // --- views/settings.js ---
  'Réglé : laissez vide pour le garder': 'Set: leave empty to keep it',
  'Non réglé': 'Not set',
  'Sera effacé à l’enregistrement': 'Will be cleared when saved',
  Effacer: 'Clear',
  réglé: 'set',
  'non réglé': 'not set',
  'Dépôts déjà lancés': 'Repositories already launched',
  'Les réglages ci-dessus ne valent que pour les prochains dépôts. Ce bouton les écrit aussi dans le claude.yml de chaque dépôt déjà lancé (un commit par dépôt), et autorise les Actions à ouvrir les pull requests de Claude là où c’était bloqué. Enregistrez d’abord.':
    'The settings above only apply to the next repositories. This button also writes them into the claude.yml of every repository already launched (one commit per repository), and lets Actions open Claude’s pull requests where this was blocked. Save first.',
  'Mettre à jour le nombre de tours, le modèle et l’effort de Claude dans tous les dépôts déjà lancés, et autoriser les Actions à ouvrir ses pull requests ?':
    'Update Claude’s number of turns, model and effort in every repository already launched, and let Actions open its pull requests?',
  'Mise à jour des dépôts…': 'Updating the repositories…',
  'mis à jour': 'updated',
  'déjà à jour': 'already up to date',
  ignoré: 'skipped',
  erreur: 'error',
  'Aucun dépôt lancé avec Claude.': 'No repository launched with Claude.',
  'Appliquer aux dépôts déjà lancés': 'Apply to repositories already launched',
  'Test du jeton…': 'Testing the token…',
  'Compte du jeton : {login} · type : {type}': 'Token account: {login} · type: {type}',
  'expire le {date}': 'expires on {date}',
  'sans date d’expiration': 'no expiry date',
  'lecture et écriture': 'read and write',
  lecture: 'read',
  'sert à {use}': 'used to {use}',
  'Tester le jeton GitHub commun': 'Test the shared GitHub token',
  'Chaque droit est essayé sur un de vos dépôts avec une requête invalide : rien n’est modifié.':
    'Each permission is tried on one of your repositories with an invalid request: nothing is changed.',
  Origine: 'Source',
  Comptés: 'Counted',
  Gratuits: 'Free',
  Total: 'Total',
  'Quotas GitHub': 'GitHub quotas',
  'Votre jeton. Sous 500 appels restants, les boucles automatiques attendent la remise à zéro : vos clics passent d’abord.':
    'Your token. Below 500 calls left, the automatic loops wait for the reset: your clicks go first.',
  'Appels REST (par heure)': 'REST calls (per hour)',
  'Lectures groupées GraphQL (par heure)': 'Grouped GraphQL reads (per hour)',
  'Manifestes et branches de Mes intégrations, import.': 'Manifests and branches of My integrations, import.',
  'Recherche (par minute)': 'Search (per minute)',
  'Suivi des issues et pull requests, Dependabot.': 'Follow-up of issues and pull requests, Dependabot.',
  'Qui utilise les appels REST ?': 'Who uses the REST calls?',
  '{counted} comptés · {free} gratuits, dernière heure': '{counted} counted · {free} free, last hour',
  'aucun appel pour l’instant': 'no calls yet',
  '{counted} : pris sur les 5 000 appels par heure. {free} : GitHub a répondu « rien n’a changé » (code 304), ce n’est pas compté.':
    '{counted}: taken from the 5,000 calls per hour. {free}: GitHub answered “nothing changed” (code 304), which is not counted.',
  'Les appels faits avant un redémarrage de l’appli, ou par d’autres outils avec le même jeton, sont déduits des « restants » mais ne sont pas dans ce tableau.':
    'Calls made before the app restarted, or by other tools with the same token, are taken from the “left” count but are not in this table.',
  'Compté depuis le redémarrage de l’appli à {time}.': 'Counted since the app restarted at {time}.',
  expiré: 'expired',
  'expire aujourd’hui': 'expires today',
  'expire dans {n} jour': 'expires in {n} day',
  'expire dans {n} jours': 'expires in {n} days',
  '{size} Mo': '{size} MB',
  '{size} Ko': '{size} KB',
  'Remplacer tout l’état de l’appli par la sauvegarde du {date} ?': 'Replace the whole state of the app with the backup of {date}?',
  'Intégrations, réglages, jetons et comptes reviennent à cette date : ce qui a été fait depuis dans l’appli est oublié (rien n’est changé sur GitHub).':
    'Integrations, settings, tokens and accounts go back to that date: what was done in the app since then is forgotten (nothing is changed on GitHub).',
  'L’état actuel est copié d’abord : il restera dans cette liste (« avant restauration »).':
    'The current state is copied first: it will stay in this list (“before restore”).',
  Restaurer: 'Restore',
  'Restaurer une sauvegarde': 'Restore a backup',
  'Sauvegarde restaurée : {n} intégration. L’état d’avant est gardé ({copy}).':
    'Backup restored: {n} integration. The previous state is kept ({copy}).',
  'Sauvegarde restaurée : {n} intégrations. L’état d’avant est gardé ({copy}).':
    'Backup restored: {n} integrations. The previous state is kept ({copy}).',
  'aucune copie': 'no copy',
  'état d’avant une restauration': 'state before a restore',
  'sauvegarde quotidienne': 'daily backup',
  'Aucune sauvegarde pour l’instant : la première est écrite au démarrage.': 'No backup yet: the first one is written at startup.',
  'Sauvegardes désactivées (BACKUP_KEEP=0).': 'Backups turned off (BACKUP_KEEP=0).',
  Sauvegardes: 'Backups',
  'Une copie de tout l’état de l’appli (state.json) par jour, sur le même disque. « Restaurer » remet l’appli à cette date.':
    'One copy of the whole state of the app (state.json) per day, on the same disk. “Restore” puts the app back to that date.',
  'Refusé pendant un lancement, une publication ou un lot. Appli qui ne démarre plus : « node src/cli.js restore <fichier> » (voir le README).':
    'Refused during a launch, a publishing or a batch. If the app no longer starts: “node src/cli.js restore <file>” (see the README).',
  'Réglages communs': 'Shared settings',
  'Aucune modification': 'No changes',
  Enregistrer: 'Save',
  '{n} réglage modifié : pensez à enregistrer': '{n} setting changed: remember to save',
  '{n} réglages modifiés : pensez à enregistrer': '{n} settings changed: remember to save',
  'Réglages enregistrés.': 'Settings saved.',
  'Jetons communs': 'Shared tokens',
  'Nouveaux dépôts': 'New repositories',
  Automatisation: 'Automation',
  Forum: 'Forum',
  Alertes: 'Alerts',
  'Envoi…': 'Sending…',
  'Alerte d’essai envoyée : vérifiez qu’elle est bien arrivée.': 'Test alert sent: check that it arrived.',
  'Sections des réglages': 'Settings sections',

  // --- appearance.js ---
  Affichage: 'Display',
  'Pour ce navigateur seulement, appliqué tout de suite.': 'For this browser only, applied right away.',
  'Thème': 'Theme',
  'Comme l’appareil': 'Same as the device',
  Clair: 'Light',
  Sombre: 'Dark',
  Langue: 'Language',
  'Passer au thème clair': 'Switch to the light theme',
  'Passer au thème sombre': 'Switch to the dark theme',
  'Valables pour toute l’appli et tous les comptes. Seuls les administrateurs les modifient.':
    'Valid for the whole app and every account. Only administrators change them.',
  'Vos réglages à vous (mot de passe, double authentification, jeton Claude, compte du forum) sont dans {link}.':
    'Your own settings (password, two-factor authentication, Claude token, forum account) are in {link}.',
  'Jeton GitHub commun': 'Shared GitHub token',
  Réglé: 'Set',
  'Jeton Claude': 'Claude token',
  'Mode simulation': 'Simulation mode',
  Oui: 'Yes',
  Non: 'No',
  'DRY_RUN : rien n’est créé': 'DRY_RUN: nothing is created',
  Sauvegarde: 'Backup',
  Désactivée: 'Off',
  'En échec': 'Failed',
  'Pas encore faite': 'Not done yet',
  '{n} gardées': '{n} kept',
  'Cache des sources': 'Sources cache',
  Version: 'Version',
  'Lecture seule : seuls les administrateurs modifient les réglages et les jetons.':
    'Read only: only administrators change the settings and the tokens.',
  'Les jetons utilisés par l’appli.': 'The tokens used by the app.',
  'Le jeton GitHub commun sert aux personnes qui n’ont pas mis le leur dans « Mon compte ». Pour Claude, pas de jeton commun : chacun met le sien.':
    'The shared GitHub token is used by people who have not put theirs in “My account”. For Claude, there is no shared token: everyone puts their own.',
  'github_pat_… (fine-grained) ou ghp_… (classique : nécessaire pour accepter les invitations et voir les dépôts en collaboration). Les droits sont listés dans le README. Jamais réaffiché.':
    'github_pat_… (fine-grained) or ghp_… (classic: needed to accept invitations and see the repositories you collaborate on). The permissions are listed in the README. Never shown again.',
  'Enregistré : {hint}.': 'Saved: {hint}.',
  'Compte ou organisation cible (commun)': 'Target account or organization (shared)',
  'ex. mon-compte': 'e.g. my-account',
  'Vide = le compte du jeton GitHub utilisé.': 'Empty = the account of the GitHub token used.',
  'Claude (abonnement Pro, Max, Team ou Enterprise)': 'Claude (Pro, Max, Team or Enterprise plan)',
  'Le jeton de votre propre abonnement (« claude setup-token », la ligne qui commence par sk-ant-oat01-). Un abonnement Claude ne se partage pas entre plusieurs personnes. Jamais réaffiché.':
    'The token of your own plan (“claude setup-token”, the line that starts with sk-ant-oat01-). A Claude plan is not shared between several people. Never shown again.',
  'Le jeton enregistré ({hint}) n’a pas le format d’un jeton Claude (sk-ant-oat01-…) : remplacez-le.':
    'The saved token ({hint}) does not have the format of a Claude token (sk-ant-oat01-…): replace it.',
  'Pas de jeton Claude commun : les conditions d’Anthropic ne permettent pas de partager un abonnement entre plusieurs personnes. Chacun met le jeton de son propre abonnement dans {link}. Un dépôt qui a encore un ancien jeton commun : « Jeton Claude » dans Mes intégrations le remplace par le vôtre.':
    'No shared Claude token: Anthropic’s terms do not allow sharing a plan between several people. Everyone puts the token of their own plan in {link}. For a repository that still has an old shared token, “Claude token” in My integrations replaces it with yours.',
  'Mon compte → Claude': 'My account → Claude',
  'Pour tous les lancements, quel que soit le jeton GitHub utilisé.': 'For every launch, whatever GitHub token is used.',
  'Dépôt de référence (CI et options du dépôt)': 'Reference repository (CI and repository options)',
  'ex. mon-compte/gladys-mon-integration': 'e.g. my-account/gladys-my-integration',
  'Facultatif. Vide = CI du modèle et config/repo-settings.json. Sinon, chaque nouveau dépôt reprend de ce dépôt : workflows (.github/workflows), Dependabot, options de fusion, sécurité, permissions des Actions et étiquettes. Le jeton GitHub doit pouvoir le lire. Modifiable à chaque lancement.':
    'Optional. Empty = the template’s CI and config/repo-settings.json. Otherwise, each new repository takes from this repository: workflows (.github/workflows), Dependabot, merge options, security, Actions permissions and labels. The GitHub token must be able to read it. Can be changed at each launch.',
  'Topics en plus': 'Extra topics',
  'ex. domotique, zigbee': 'e.g. home-automation, zigbee',
  'Ajoutés aux dépôts, en plus de gladys-assistant-integration.': 'Added to the repositories, on top of gladys-assistant-integration.',
  'Collaborateurs invités sur chaque nouveau dépôt': 'Collaborators invited to each new repository',
  'ex. guim31, cicoub13': 'e.g. guim31, cicoub13',
  'Comptes GitHub, séparés par des virgules. Chacun reçoit une invitation à accepter (par e-mail ou sur GitHub). Vide = personne.':
    'GitHub accounts, separated by commas. Each one gets an invitation to accept (by email or on GitHub). Empty = nobody.',
  'Droit des collaborateurs': 'Collaborators’ permission',
  Lecture: 'Read',
  'Tri (issues et pull requests)': 'Triage (issues and pull requests)',
  'Écriture (recommandé)': 'Write (recommended)',
  Maintenance: 'Maintain',
  Administration: 'Admin',
  'Ne compte que pour un dépôt d’organisation : sur un compte personnel, GitHub donne toujours le droit d’écriture.':
    'Only counts for an organization repository: on a personal account, GitHub always gives write permission.',
  'Suivi des nouveaux dépôts (Watch)': 'Watching new repositories (Watch)',
  'Issues et pull requests (proche de « Personnalisé »)': 'Issues and pull requests (close to “Custom”)',
  'Toute l’activité': 'All activity',
  'Participation et @mentions seulement': 'Participating and @mentions only',
  Ignorer: 'Ignore',
  'Ne s’applique qu’avec un jeton classique (ghp_…) : avec un jeton fine-grained (github_pat_…), GitHub ne permet pas de régler le suivi, il se fait à la main (rappel dans « Mes intégrations »). Le choix « Personnalisé » de GitHub n’existe pas dans son API ; « Issues et pull requests » s’en approche : dépôt en « participation seulement » et abonnement à chaque nouvelle issue et pull request (vérifié toutes les 30 minutes).':
    'Only applies with a classic token (ghp_…): with a fine-grained token (github_pat_…), GitHub does not allow setting the watch, it is done by hand (reminder in “My integrations”). GitHub’s “Custom” choice does not exist in its API; “Issues and pull requests” comes close: repository on “participating only” and a subscription to each new issue and pull request (checked every 30 minutes).',
  'Pour toutes les intégrations, quel que soit le jeton Claude utilisé (le vôtre ou le commun).':
    'For every integration, whatever Claude token is used (yours or the shared one).',
  'Nombre de tours maximum par exécution': 'Maximum number of turns per run',
  'Pour ménager les limites de l’abonnement.': 'To spare the plan’s limits.',
  'Modèle de Claude': 'Claude model',
  'Par défaut de l’abonnement': 'Plan default',
  'Fable (le plus puissant)': 'Fable (the most powerful)',
  'Sonnet (bon équilibre)': 'Sonnet (good balance)',
  'Haiku (le plus léger, économise l’abonnement)': 'Haiku (the lightest, spares the plan)',
  'Pour les dépôts lancés à partir de maintenant (inscrit dans leur workflow claude.yml). Un modèle que l’abonnement ne propose pas fait échouer Claude : « Tester le jeton Claude » utilise ce modèle et le signale.':
    'For repositories launched from now on (written in their claude.yml workflow). A model the plan does not offer makes Claude fail: “Test the Claude token” uses this model and reports it.',
  'Effort de Claude': 'Claude effort',
  'Par défaut': 'Default',
  'Faible (rapide, économe)': 'Low (fast, thrifty)',
  Moyen: 'Medium',
  Élevé: 'High',
  'Très élevé': 'Very high',
  'Maximum (lent, consomme beaucoup)': 'Maximum (slow, uses a lot)',
  'Plus l’effort est élevé, plus Claude réfléchit avant d’agir, et plus il consomme les limites de l’abonnement.':
    'The higher the effort, the more Claude thinks before acting, and the more it uses the plan’s limits.',
  'Fin du développement': 'End of development',
  'Tout automatique : fusion des pull requests à CI verte, puis publication': 'Fully automatic: merge pull requests with green CI, then publish',
  'Publication automatique dès que vous fusionnez la pull request': 'Publish automatically as soon as you merge the pull request',
  'Manuelle (bouton « Publier »)': 'Manual (“Publish” button)',
  'Vérifié toutes les 5 minutes. Tout automatique : quand Claude a fini, l’appli ouvre sa pull request et lance la CI ; si la CI échoue, elle demande à Claude de corriger (3 fois au plus) ; si elle est verte, elle fusionne, puis publie (contrôle du store, release, topic, store) et annonce la sortie. Les pull requests de Dependabot à CI verte sont aussi fusionnées.':
    'Checked every 5 minutes. Fully automatic: when Claude is done, the app opens its pull request and runs the CI; if the CI fails, it asks Claude to fix it (3 times at most); if it is green, it merges, then publishes (store check, release, topic, store) and announces the release. Dependabot pull requests with green CI are merged too.',
  'Forum Gladys': 'Gladys forum',
  'Annonces sur le forum': 'Forum announcements',
  Automatiques: 'Automatic',
  'Manuelles (depuis « Mes intégrations »)': 'Manual (from “My integrations”)',
  'Automatiques : le message « Je prends : » (avec la liste) est posté avant les lancements, une fois les noms vérifiés ; le message « … sont sorties » est posté à la fin des publications (pour un lot : quand toutes ses intégrations sont publiées). Il faut que la personne qui lance ait connecté son compte du forum ; sinon, les messages attendent dans « Mes intégrations ».':
    'Automatic: the “Je prends :” (I’ll take it) post (with the list) is posted before the launches, once the names are checked; the “… sont sorties” (are out) post is posted when publishing ends (for a batch: when all its integrations are published). The person launching must have connected their forum account; otherwise, the posts wait in “My integrations”.',
  'Sujet des intégrations (lien)': 'Integrations topic (link)',
  'Le sujet où sont listées les idées et où chacun écrit « Je prends … ». Il est lu pour savoir si une intégration est déjà prise, et l’appli y poste ses annonces. Vide = valeur par défaut. Actuel : {link}.':
    'The topic where the ideas are listed and where everyone writes “Je prends …” (I’ll take it). It is read to know whether an integration is already taken, and the app posts its announcements there. Empty = default value. Current: {link}.',
  'Un message est envoyé hors de l’appli quand quelque chose demande votre attention : Claude arrêté sur une erreur ou sur la limite de l’abonnement, CI encore en échec après 3 demandes de correction, publication en échec, quota GitHub presque épuisé, sauvegarde en échec, jeton GitHub ou Claude qui expire dans moins de 7 jours. La même alerte part une fois par jour au plus. Les mêmes alertes arrivent aussi en notification sur les appareils où elles sont activées (Mon compte → Notifications).':
    'A message is sent outside the app when something needs your attention: Claude stopped on an error or on the plan limit, CI still failing after 3 fix requests, publishing failed, GitHub quota almost used up, backup failed, GitHub or Claude token expiring in less than 7 days. The same alert is sent once a day at most. The same alerts also arrive as notifications on the devices where they are turned on (My account → Notifications).',
  'Adresse des alertes': 'Alerts address',
  'ntfy : l’adresse du sujet (ex. https://ntfy.sh/mon-sujet). Webhook : son adresse complète. Jamais réaffichée (réglée : {hint}). « Effacer » pour ne plus recevoir d’alerte.':
    'ntfy: the topic address (e.g. https://ntfy.sh/my-topic). Webhook: its full address. Never shown again (set: {hint}). “Clear” to stop receiving alerts.',
  'ntfy : l’adresse du sujet (ex. https://ntfy.sh/mon-sujet). Webhook : son adresse complète. Jamais réaffichée. Vide = pas d’alerte.':
    'ntfy: the topic address (e.g. https://ntfy.sh/my-topic). Webhook: its full address. Never shown again. Empty = no alerts.',
  Format: 'Format',
  'Webhook JSON (Slack, Mattermost, Discord, autre)': 'JSON webhook (Slack, Mattermost, Discord, other)',
  'Webhook JSON : une requête POST avec les champs title, message, link, et text / content (le message entier).':
    'JSON webhook: a POST request with the fields title, message, link, and text / content (the whole message).',
  'Jeton des alertes': 'Alerts token',
  'Facultatif : envoyé dans l’en-tête « Authorization: Bearer … » (sujet ntfy protégé, webhook avec jeton).':
    'Optional: sent in the “Authorization: Bearer …” header (protected ntfy topic, webhook with a token).',
  'Envoyer une alerte d’essai': 'Send a test alert',
  'Enregistrez d’abord l’adresse.': 'Save the address first.',
  'Notifications sur cet appareil': 'Notifications on this device',

  // --- views/launch.js ---
  Français: 'French',
  Anglais: 'English',
  Allemand: 'German',
  Espagnol: 'Spanish',
  'Préparation du formulaire…': 'Preparing the form…',
  'Vérification du nom…': 'Checking the name…',
  'Vérification…': 'Checking…',
  Dépôt: 'Repository',
  Image: 'Image',
  'Compte GitHub cible inconnu : réglez-le dans {link}.': 'Unknown target GitHub account: set it in {link}.',
  Réglages: 'Settings',
  'Saisissez un nom': 'Enter a name',
  'Saisissez un nom.': 'Enter a name.',
  'Nom déjà pris': 'Name already taken',
  'Nom libre, à vérifier': 'Name available, to check',
  'Nom libre': 'Name available',
  'Ce nom est déjà pris.': 'This name is already taken.',
  'Nom libre, mais une source n’a pas pu être vérifiée.': 'Name available, but one source could not be checked.',
  'Nom libre, mais cité sur le forum : lisez ces messages avant de lancer (quelqu’un l’a peut-être pris).':
    'Name available, but mentioned on the forum: read these posts before launching (someone may have taken it).',
  'Nom libre partout.': 'Name available everywhere.',
  'Vérification impossible': 'Check failed',
  'Description ({lang})': 'Description ({lang})',
  'Copier l’anglais dans les champs vides': 'Copy the English into the empty fields',
  'aucun jeton Claude ({where})': 'no Claude token ({where})',
  'Simulation : dérouler toutes les étapes sans rien créer': 'Simulation: run all the steps without creating anything',
  'imposée (DRY_RUN=true)': 'forced (DRY_RUN=true)',
  'imposée : lancement réel désactivé': 'forced: real launch turned off',
  Lancer: 'Launch',
  'Lancer pour de vrai ?\n\nLe dépôt public {repo} va être créé sur GitHub, avec ses réglages, son issue de suivi et Claude.':
    'Launch for real?\n\nThe public repository {repo} will be created on GitHub, with its settings, its follow-up issue and Claude.',
  'Lancer pour de vrai ?\n\nLe dépôt public {repo} va être créé sur GitHub, avec ses réglages, son issue de suivi.':
    'Launch for real?\n\nThe public repository {repo} will be created on GitHub, with its settings and its follow-up issue.',
  'Lancement…': 'Launching…',
  'Avancé : descriptions, catégories, mots-clés, cahier des charges, options':
    'Advanced: descriptions, categories, keywords, specification, options',
  'Description du store (10 à 100 caractères)': 'Store description (10 to 100 characters)',
  'Catégories (1 à 3)': 'Categories (1 to 3)',
  'Mots-clés et cahier des charges': 'Keywords and specification',
  'Mots-clés (séparés par des virgules)': 'Keywords (separated by commas)',
  'Facultatif. Avec des mots-clés, le manifeste demande Gladys {version} minimum (règle du store).':
    'Optional. With keywords, the manifest requires Gladys {version} or later (store rule).',
  'Modèle de cahier des charges': 'Specification template',
  'Remplacer le cahier des charges déjà écrit par ce modèle ?': 'Replace the specification already written with this template?',
  Remplacer: 'Replace',
  'Choisir un modèle…': 'Choose a template…',
  'Facultatif : remplit le cahier des charges avec un plan à compléter (les « … » sont à remplacer).':
    'Optional: fills the specification with an outline to complete (replace the “…”).',
  'Cahier des charges': 'Specification',
  'Ce que l’intégration doit faire (appareils, service, API, lien vers sa documentation) : c’est ce que Claude suit. Ajouté à CLAUDE.md (section « Objectif ») et à l’issue de suivi.':
    'What the integration must do (devices, service, API, link to its documentation): this is what Claude follows. Added to CLAUDE.md (“Objectif” section) and to the follow-up issue.',
  'Ajouté à CLAUDE.md (section « Objectif ») et à l’issue de suivi.':
    'Added to CLAUDE.md (“Objectif” section) and to the follow-up issue.',
  'Actions automatiques': 'Automatic actions',
  'Vide = CI du modèle et config/repo-settings.json. Sinon, les workflows, Dependabot, les options de fusion, la sécurité, les permissions des Actions et les étiquettes sont copiés depuis ce dépôt. Valeur par défaut : page Réglages.':
    'Empty = the template’s CI and config/repo-settings.json. Otherwise, the workflows, Dependabot, merge options, security, Actions permissions and labels are copied from this repository. Default value: Settings page.',
  'Tableau de bord': 'Dashboard',
  'Nouvelle intégration': 'New integration',
  'Lancer {name}': 'Launch {name}',
  'une intégration': 'an integration',
  'Une idée hors du tracker : remplissez le nom, les descriptions, les catégories et le cahier des charges. Le nom est vérifié comme pour une idée du tracker (store, forum, GitHub).':
    'An idea outside the tracker: fill in the name, the descriptions, the categories and the specification. The name is checked as for a tracker idea (store, forum, GitHub).',
  Nom: 'Name',
  'Nom affiché dans Gladys': 'Name shown in Gladys',
  'Nom du dépôt GitHub': 'GitHub repository name',
  'Commence obligatoirement par gladys- (l’appli ne travaille que sur ces dépôts).':
    'Must start with gladys- (the app only works on these repositories).',
  'Remplissez aussi le bloc Avancé ci-dessous : descriptions (4 langues), 1 à 3 catégories et le cahier des charges que Claude suivra.':
    'Also fill in the Advanced block below: descriptions (4 languages), 1 to 3 categories and the specification Claude will follow.',
  'Le reste est rempli depuis le tracker. Claude rédige ensuite les vraies descriptions fr, de et es.':
    'The rest is filled in from the tracker. Claude then writes the real fr, de and es descriptions.',

  // --- views/spec-templates.js (prefilled specification, edited before launch) ---
  'Pour toutes les fonctions :': 'For every feature:',
  'Réglages : ce que la personne saisit dans Gladys (…), avec un bouton pour tester la connexion.':
    'Settings: what the person enters in Gladys (…), with a button to test the connection.',
  'Erreurs : un message clair quand le service ou l’appareil ne répond pas, sans arrêter l’intégration.':
    'Errors: a clear message when the service or the device does not answer, without stopping the integration.',
  'Documentation : comment obtenir les identifiants et ce que l’intégration fait, en fr, en, de et es.':
    'Documentation: how to get the credentials and what the integration does, in fr, en, de and es.',
  'Service en ligne (API cloud)': 'Online service (cloud API)',
  'Intégration du service en ligne « … » (documentation de l’API : https://…).':
    'Integration of the online service “…” (API documentation: https://…).',
  'Connexion : clé d’API ou compte « … » (OAuth2 si l’API le demande).':
    'Connection: API key or “…” account (OAuth2 if the API requires it).',
  'Appareils et données à créer dans Gladys :': 'Devices and data to create in Gladys:',
  '« … » : valeur « … » (unité « … »), lue toutes les … minutes ;': '“…”: value “…” (unit “…”), read every … minutes;',
  '« … » : commande « … » (allumer, éteindre, régler…).': '“…”: command “…” (turn on, turn off, set…).',
  'Limites de l’API : … appels par heure ; ne jamais les dépasser (intervalle de lecture réglable).':
    'API limits: … calls per hour; never exceed them (adjustable polling interval).',
  'Transport : cloud. Pays : « … ».': 'Transport: cloud. Country: “…”.',
  'Appareil sur le réseau local (HTTP, TCP)': 'Device on the local network (HTTP, TCP)',
  'Intégration des appareils « … » de la marque « … », joints sur le réseau local (documentation : https://…).':
    'Integration of the “…” devices from the “…” brand, reached on the local network (documentation: https://…).',
  'Découverte : recherche automatique sur le réseau (mDNS, SSDP ou « … ») ; sinon, saisie de l’adresse IP.':
    'Discovery: automatic search on the network (mDNS, SSDP or “…”); otherwise, the IP address is entered.',
  'Connexion : HTTP sur le port « … » (mot de passe ou jeton local si l’appareil en demande).':
    'Connection: HTTP on port “…” (password or local token if the device requires one).',
  'Pour chaque appareil trouvé :': 'For each device found:',
  'état « … » (allumé, éteint, valeur, unité « … ») ;': 'state “…” (on, off, value, unit “…”);',
  'commande « … ».': 'command “…”.',
  'Mise à jour : lecture toutes les … secondes, ou messages poussés par l’appareil s’il le permet.':
    'Updates: read every … seconds, or messages pushed by the device if it allows it.',
  'Transport : local. Aucun service en ligne n’est appelé.': 'Transport: local. No online service is called.',
  'Appareil ou passerelle MQTT': 'MQTT device or gateway',
  'Intégration des appareils « … » qui publient en MQTT (documentation des sujets : https://…).':
    'Integration of the “…” devices that publish over MQTT (topics documentation: https://…).',
  'Broker : celui de Gladys par défaut ; adresse, utilisateur et mot de passe réglables.':
    'Broker: Gladys’s by default; address, user and password can be set.',
  'Sujets écoutés : « …/+/state » ; sujets de commande : « …/+/set ».': 'Topics listened to: “…/+/state”; command topics: “…/+/set”.',
  'Découverte : un appareil est proposé dès son premier message.': 'Discovery: a device is offered as soon as it sends its first message.',
  'Pour chaque appareil :': 'For each device:',
  'valeurs lues dans le message (JSON) : « … » (unité « … ») ;': 'values read from the message (JSON): “…” (unit “…”);',
  'commandes : « … ».': 'commands: “…”.',
  'Transport : local.': 'Transport: local.',
  'Service qui appelle Gladys (webhook)': 'Service that calls Gladys (webhook)',
  'Intégration du service « … », qui envoie ses événements à une adresse (webhook) (documentation : https://…).':
    'Integration of the “…” service, which sends its events to an address (webhook) (documentation: https://…).',
  'Réception : l’intégration expose une adresse à coller dans le service ; chaque appel est vérifié (signature ou jeton secret).':
    'Receiving: the integration exposes an address to paste into the service; each call is verified (signature or secret token).',
  'Événements reçus et ce qu’ils changent dans Gladys :': 'Events received and what they change in Gladys:',
  '« … » : met à jour « … » ;': '“…”: updates “…”;',
  '« … » : déclenche une scène (déclencheur « … »).': '“…”: triggers a scene (trigger “…”).',
  'Transport : cloud (le service doit pouvoir joindre Gladys).': 'Transport: cloud (the service must be able to reach Gladys).',
  'Calendrier ou données planifiées': 'Calendar or scheduled data',
  'Intégration du calendrier « … » (format iCal / CalDAV / API « … », documentation : https://…).':
    'Integration of the “…” calendar (iCal / CalDAV / “…” API format, documentation: https://…).',
  'Connexion : adresse du calendrier, ou compte « … ».': 'Connection: calendar address, or “…” account.',
  'Synchronisation : toutes les … minutes ; les événements des … prochains jours.': 'Sync: every … minutes; the events of the next … days.',
  'Dans Gladys : les événements apparaissent dans le calendrier, avec titre, début, fin et lieu.':
    'In Gladys: the events appear in the calendar, with title, start, end and location.',
  'Déclencheurs de scène : « début d’un événement », « … minutes avant ».': 'Scene triggers: “start of an event”, “… minutes before”.',
  'Langue des textes publiés sur GitHub': 'Language of the texts published on GitHub',
  'README, CLAUDE.md, issues, pull requests, commits et messages à Claude des dépôts lancés à partir de maintenant. La documentation garde ses 4 langues (docs/fr.md, en.md, de.md, es.md). Les annonces du forum restent en français : le tracker de la communauté repère les réservations grâce à « Je prends ».':
    'README, CLAUDE.md, issues, pull requests, commits and messages to Claude of the repositories launched from now on. The documentation keeps its 4 languages (docs/fr.md, en.md, de.md, es.md). Forum announcements stay in French: the community tracker spots reservations by the words “Je prends”.',
  'Langue des journaux et des alertes': 'Language of the logs and alerts',
  'Journaux du serveur (docker compose logs) et alertes envoyées hors de l’appli. Les notifications sur les appareils suivent la langue de chaque appareil.':
    'Server logs (docker compose logs) and alerts sent outside the app. Notifications on devices follow the language of each device.',

  // Download of a backup, own end of development
  Télécharger: 'Download',
  'Télécharger la sauvegarde du {date}': 'Download the backup of {date}',
  'Restaurer la sauvegarde du {date}': 'Restore the backup of {date}',
  'Un fichier téléchargé contient les jetons et les comptes de l’appli :': 'A downloaded file holds the tokens and the accounts of the app:',
  'gardez-le dans un endroit sûr, ne l’envoyez à personne. Le mot de passe est redemandé si votre connexion n’est pas récente.':
    'keep it in a safe place, send it to nobody. The password is asked again when your login is not recent.',
  'Une intégration peut avoir son propre choix : page Suivi, onglet Développement.': 'An integration can have its own choice: Follow-up page, Development tab.',

  // Draft of the launch form
  'Brouillon repris.': 'Draft restored.',
  'Ce que vous aviez saisi le {date} est de nouveau là : gardé {n} jour dans ce navigateur, jusqu’au lancement.':
    'What you had typed on {date} is back: kept {n} day in this browser, until the launch.',
  'Ce que vous aviez saisi le {date} est de nouveau là : gardé {n} jours dans ce navigateur, jusqu’au lancement.':
    'What you had typed on {date} is back: kept {n} days in this browser, until the launch.',
  'Repartir de zéro ? Ce que vous avez saisi dans ce formulaire est effacé.': 'Start from scratch? What you typed in this form is erased.',
  'Repartir de zéro': 'Start from scratch',
};
