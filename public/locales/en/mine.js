// « Mes intégrations » page: the page, « À faire », reminders, forum batches
// (views/mine.js), GitHub Actions behind (views/actions.js), GitHub and Claude
// status (views/services.js).
export default {
  // views/mine.js — page head and filters
  Actualiser: 'Refresh',
  'Ajouter des intégrations Gladys de GitHub pas lancées depuis l’appli : votre compte, les dépôts où vous êtes collaborateur, vos invitations':
    'Add Gladys integrations from GitHub that were not launched from the app: your account, the repositories you collaborate on, your invitations',
  Importer: 'Import',
  'Enregistre votre jeton Claude comme secret CLAUDE_CODE_OAUTH_TOKEN des dépôts affichés (filtres et onglet) qui ont claude.yml. Remplace le secret actuel.':
    'Saves your Claude token as the CLAUDE_CODE_OAUTH_TOKEN secret of the repositories shown (filters and tab) that have claude.yml. Replaces the current secret.',
  'Aucun dépôt affiché n’a claude.yml : « Brancher Claude » sur la ligne d’abord.':
    'No repository shown has claude.yml: use “Connect Claude” on its row first.',
  'Jeton Claude': 'Claude token',
  'Mes intégrations': 'My integrations',
  'Lots récents': 'Recent batches',
  '{n} en cours': '{n} in progress',
  'tous terminés': 'all finished',
  'Lot de {n} : {names}': 'Batch of {n}: {names}',
  simulation: 'simulation',
  'Nom, dépôt, personne…': 'Name, repository, person…',
  'Rechercher par nom, dépôt ou personne': 'Search by name, repository or person',
  Type: 'Type',
  'Type : tous': 'Type: all',
  Dépôts: 'Repositories',
  'Dépôts : tous': 'Repositories: all',
  'Les miens': 'Mine',
  'En collaboration': 'Shared with me',
  'Filtrer par état': 'Filter by state',

  // « À faire »: how it works
  'Ce qui manque :': 'What is missing:',
  'sans déclencheurs ni widgets, une intégration d’appareil ne sert ni dans les scènes ni sur les tableaux de bord (les calendriers et l’IA n’en ont pas). Les textes doivent aussi exister en allemand et en espagnol.':
    'without triggers or widgets, a device integration cannot be used in scenes or on dashboards (calendars and AI have none). The texts must also exist in German and Spanish.',
  'Demander à Claude :': 'Ask Claude:',
  'met à jour CLAUDE.md du dépôt et écrit à Claude dans l’issue de suivi. Une demande à la fois par abonnement Claude, les autres attendent leur tour. « Redemander à Claude » refait la demande si Claude n’a rien fait.':
    'updates the repository’s CLAUDE.md and writes to Claude in the follow-up issue. One request at a time per Claude subscription, the others wait their turn. “Ask Claude again” sends the request again if Claude did nothing.',
  'Brancher Claude :': 'Connect Claude:',
  'pour un dépôt sans Claude (pas de claude.yml) : ajoute claude.yml, autorise les Actions à ouvrir des pull requests, enregistre votre jeton Claude comme secret et crée l’issue de suivi. Rien ne démarre : « Demander à Claude » ensuite.':
    'for a repository without Claude (no claude.yml): adds claude.yml, allows Actions to open pull requests, saves your Claude token as a secret and creates the follow-up issue. Nothing starts: use “Ask Claude” next.',
  'Jeton Claude :': 'Claude token:',
  'enregistre votre jeton Claude comme secret CLAUDE_CODE_OAUTH_TOKEN (sur la ligne, ou en haut pour tous les dépôts affichés). Utile après un jeton expiré, ou pour faire travailler Claude sur votre abonnement.':
    'saves your Claude token as the CLAUDE_CODE_OAUTH_TOKEN secret (on the row, or at the top for all the repositories shown). Useful after a token expired, or to have Claude work on your subscription.',
  'Relancer Claude :': 'Restart Claude:',
  'quand Claude s’est arrêté (erreur, ou 3 relances automatiques sans finir) : il reprend son travail là où il s’est arrêté.':
    'when Claude stopped (an error, or 3 automatic restarts without finishing): it picks up its work where it stopped.',
  'Terminer :': 'Finish:',
  'quand Claude a fini, ouvre sa pull request, la fusionne quand la CI est verte, puis publie la nouvelle version. L’appli suit ensuite toute seule ; en lot, un seul message sur le forum.':
    'when Claude is done, opens its pull request, merges it when the CI is green, then publishes the new version. The app then follows on its own; in a batch, a single message on the forum.',
  'À faire': 'To do',
  'Comment ça marche ?': 'How does it work?',

  // Security alerts to turn on
  'Alertes de sécurité à activer sur GitHub : {n} dépôt': 'Security alerts to turn on in GitHub: {n} repository',
  'Alertes de sécurité à activer sur GitHub : {n} dépôts': 'Security alerts to turn on in GitHub: {n} repositories',
  'GitHub ne permet pas de le faire automatiquement (et pas du tout avec un jeton fine-grained). Pour chaque dépôt : ouvrez-le, cliquez sur {watch} → {custom}, cochez {issues}, {prs} et {alerts}, puis {apply}. Cliquez ensuite sur « Fait ».':
    'GitHub does not allow doing it automatically (and not at all with a fine-grained token). For each repository: open it, click {watch} → {custom}, tick {issues}, {prs} and {alerts}, then {apply}. Then click “Done”.',
  'Ouvrir le dépôt': 'Open the repository',
  Fait: 'Done',
  'Marquer les {n} dépôts comme faits ?': 'Mark the {n} repositories as done?',
  'Tout marquer comme fait': 'Mark all as done',

  // Forum batches
  'Annonces sur le forum : {n} intégration à annoncer': 'Forum announcements: {n} integration to announce',
  'Annonces sur le forum : {n} intégrations à annoncer': 'Forum announcements: {n} integrations to announce',
  'Le message « Je prends : » réserve les intégrations lancées.':
    'The “Je prends :” (I’ll take it) message reserves the launched integrations.',
  'Sorties à annoncer sur le forum : {n} intégration publiée': 'Releases to announce on the forum: {n} integration published',
  'Sorties à annoncer sur le forum : {n} intégrations publiées': 'Releases to announce on the forum: {n} integrations published',
  'Le message de sortie donne la version et le lien de chaque intégration publiée.':
    'The release message gives the version and the link of each published integration.',
  'Message à poster sur le forum': 'Message to post on the forum',
  'Poster ce message public dans le sujet des intégrations du forum Gladys ({n} intégration) ?':
    'Post this public message in the integrations topic of the Gladys forum ({n} integration)?',
  'Poster ce message public dans le sujet des intégrations du forum Gladys ({n} intégrations) ?':
    'Post this public message in the integrations topic of the Gladys forum ({n} integrations)?',
  Poster: 'Post',
  'Mode simulation : rien n’a été posté.': 'Simulation mode: nothing was posted.',
  'Poster sur le forum': 'Post on the forum',
  'Poster quand même': 'Post anyway',
  'Rien à faire : l’appli poste un seul message quand tout le lot sera sorti. En postant maintenant, le reste du lot aura un message à part.':
    'Nothing to do: the app posts a single message once the whole batch is released. If you post now, the rest of the batch will get a separate message.',
  'Le lot n’est pas fini : attendez qu’il soit sorti pour un seul message. En postant maintenant, le reste du lot aura un message à part.':
    'The batch is not finished: wait until it is released for a single message. If you post now, the rest of the batch will get a separate message.',
  '{intro} On annonce par lot dans {topic}. Relisez et modifiez le message avant de le poster.':
    '{intro} Announcements are made by batch in {topic}. Read and edit the message before posting it.',
  'le sujet des intégrations candidates': 'the candidate integrations topic',
  'attend le reste de son lot ({done} sur {total} sorties)': 'waiting for the rest of its batch ({done} of {total} released)',
  'Connectez d’abord votre compte du forum dans {page} : le message est posté à votre nom.':
    'First connect your forum account in {page}: the message is posted under your name.',
  Réglages: 'Settings',
  'Mon compte': 'My account',

  // Batch badges
  'Les lancements démarreront tout seuls à cette heure': 'The launches will start on their own at this time',
  'Programmé : {when}': 'Scheduled: {when}',
  Annulé: 'Cancelled',
  'Lancements en cours': 'Launches in progress',
  'Reste : {names}': 'Left: {names}',
  '{n} / {total} publiée': '{n} / {total} published',
  '{n} / {total} publiées': '{n} / {total} published',
  'Tout publié': 'All published',
  'leurs lots': 'their batches',
  'leur lot ({done} sur {n} sortie)': 'their batch ({done} of {n} released)',
  'leur lot ({done} sur {n} sorties)': 'their batch ({done} of {n} released)',
  'son lot ({done} sur {n} sortie)': 'its batch ({done} of {n} released)',
  'son lot ({done} sur {n} sorties)': 'its batch ({done} of {n} released)',

  // « À faire » rows
  'Redemander à Claude de compléter {n} intégration déjà demandée ?': 'Ask Claude again to complete {n} integration already requested?',
  'Redemander à Claude de compléter {n} intégrations déjà demandées ?': 'Ask Claude again to complete {n} integrations already requested?',
  'Demander à Claude de compléter {n} intégration ?': 'Ask Claude to complete {n} integration?',
  'Demander à Claude de compléter {n} intégrations ?': 'Ask Claude to complete {n} integrations?',
  Redemander: 'Ask again',
  Demander: 'Ask',
  'Mode simulation : rien n’a été envoyé.': 'Simulation mode: nothing was sent.',
  '{n} demande envoyée tout de suite, {queued} en file d’attente : une à la fois par abonnement Claude.':
    '{n} request sent right away, {queued} queued: one at a time per Claude subscription.',
  '{n} demandes envoyées tout de suite, {queued} en file d’attente : une à la fois par abonnement Claude.':
    '{n} requests sent right away, {queued} queued: one at a time per Claude subscription.',
  'Publier {n} mise à jour faite par Claude ?': 'Publish {n} update made by Claude?',
  'Publier {n} mises à jour faites par Claude ?': 'Publish {n} updates made by Claude?',
  Terminer: 'Finish',
  Lot: 'Batch',
  Masquer: 'Hide',
  '{n} jamais demandée à Claude': '{n} never requested from Claude',
  '{n} jamais demandées à Claude': '{n} never requested from Claude',
  '{n} déjà demandée sans résultat': '{n} already requested with no result',
  '{n} déjà demandées sans résultat': '{n} already requested with no result',
  '{n} sans Claude sur le dépôt : « Brancher Claude » d’abord': '{n} without Claude on the repository: “Connect Claude” first',
  '{n} à faire à la main': '{n} to do by hand',
  '{n} déjà en cours (voir « Demandes à Claude »)': '{n} already in progress (see “Requests to Claude”)',
  'GitHub : {n} appels restants': 'GitHub: {n} calls left',
  'jusqu’à {time} : sous {reserve}, les boucles automatiques (fin automatique, suivi) attendent la remise à zéro, vos clics passent d’abord':
    'until {time}: below {reserve}, the automatic loops (automatic finish, follow-up) wait for the reset, your clicks go first',
  Détail: 'Details',
  '{name} : limite Claude atteinte': '{name}: Claude limit reached',
  'reprise {when}': 'resumes {when}',
  'heure de reprise inconnue': 'resume time unknown',
  '{n} intégration en attente ({names}) : relance automatique ensuite': '{n} integration waiting ({names}): restarted automatically afterwards',
  '{n} intégrations en attente ({names}) : relance automatique ensuite': '{n} integrations waiting ({names}): restarted automatically afterwards',
  'Claude peut s’arrêter en route : mieux vaut attendre la fin avant de relancer':
    'Claude may stop midway: better wait until it is over before restarting',
  'lancements, CI et publications peuvent échouer : mieux vaut attendre la fin avant de relancer':
    'launches, CI and publishing may fail: better wait until it is over before restarting',
  'Page d’état ↗': 'Status page ↗',
  '{n} demande à Claude en cours': '{n} request to Claude in progress',
  '{n} demandes à Claude en cours': '{n} requests to Claude in progress',
  Suivre: 'Follow',
  '{n} demande à Claude terminée': '{n} request to Claude finished',
  '{n} demandes à Claude terminées': '{n} requests to Claude finished',
  'publiée : {names}': 'published: {names}',
  'publiées : {names}': 'published: {names}',
  Voir: 'View',
  Vu: 'Seen',
  '{n} intégration à compléter': '{n} integration to complete',
  '{n} intégrations à compléter': '{n} integrations to complete',
  'il manque des déclencheurs, actions, widgets ou textes en allemand/espagnol. {parts}':
    'triggers, actions, widgets or German/Spanish texts are missing. {parts}',
  'Voir la liste': 'View the list',
  'Redemander à Claude ({n})': 'Ask Claude again ({n})',
  'Déjà demandées : refait la demande, seulement si Claude n’a rien fait': 'Already requested: sends the request again, only if Claude did nothing',
  'Demander à Claude ({n})': 'Ask Claude ({n})',
  'Jamais demandées : Claude ajoute ce qui manque dans chaque dépôt': 'Never requested: Claude adds what is missing in each repository',
  'Brancher Claude ({n})': 'Connect Claude ({n})',
  'Sans claude.yml : ajoute claude.yml, votre jeton Claude comme secret et l’issue de suivi ; « Demander à Claude » ensuite':
    'No claude.yml: adds claude.yml, your Claude token as a secret and the follow-up issue; then “Ask Claude”',
  '{n} mise à jour à publier': '{n} update to publish',
  '{n} mises à jour à publier': '{n} updates to publish',
  'Claude a fini : pull request, CI, fusion et publication': 'Claude is done: pull request, CI, merge and publishing',
  'Terminer ({n})': 'Finish ({n})',
  '{n} intégration où Claude s’est arrêté': '{n} integration where Claude stopped',
  '{n} intégrations où Claude s’est arrêté': '{n} integrations where Claude stopped',
  'sur une erreur, ou après 3 relances : rien n’avance tant qu’il n’est pas relancé (« Relancer Claude » sur la ligne, « Suivi » pour voir pourquoi)':
    'on an error, or after 3 restarts: nothing moves until it is restarted (“Restart Claude” on the row, “Follow-up” to see why)',
  '{n} invitation GitHub': '{n} GitHub invitation',
  '{n} invitations GitHub': '{n} GitHub invitations',
  'en attente : à accepter pour importer ces dépôts': 'pending: accept them to import these repositories',
  '{n} dépôt': '{n} repository',
  '{n} dépôts': '{n} repositories',
  'alertes de sécurité à activer à la main sur GitHub': 'security alerts to turn on by hand in GitHub',
  Ouvrir: 'Open',
  '{reserve} et {release}': '{reserve} and {release}',
  '{n} « Je prends »': '{n} “Je prends” (I’ll take it)',
  '{n} sortie': '{n} release',
  '{n} sorties': '{n} releases',
  'à annoncer sur le forum (et {n} sortie en attente de {batch})': 'to announce on the forum (and {n} release waiting for {batch})',
  'à annoncer sur le forum (et {n} sorties en attente de {batch})': 'to announce on the forum (and {n} releases waiting for {batch})',
  'à annoncer sur le forum': 'to announce on the forum',
  'Relire et poster': 'Review and post',
  '{n} sortie en attente de {batch}': '{n} release waiting for {batch}',
  '{n} sorties en attente de {batch}': '{n} releases waiting for {batch}',
  'un seul message sera posté sur le forum, tout seul, quand le lot sera sorti':
    'a single message will be posted on the forum, automatically, once the batch is released',
  'un seul message à poster sur le forum quand le lot sera sorti': 'a single message to post on the forum once the batch is released',
  'Branches ouvertes': 'Open branches',
  '{n} branche à trier': '{n} branch to sort out',
  '{n} branches à trier': '{n} branches to sort out',
  'sur {n} dépôt : {summary}': 'in {n} repository: {summary}',
  'sur {n} dépôts : {summary}': 'in {n} repositories: {summary}',
  'Supprimer les {n} sans risque': 'Delete the {n} safe ones',
  'Supprimer celle sans risque': 'Delete the safe one',
  'Déjà fusionnées, ou sans rien de plus que la branche principale : rien n’est perdu.':
    'Already merged, or with nothing more than the main branch: nothing is lost.',
  '{n} dépôt avec des actions GitHub en retard': '{n} repository with outdated GitHub Actions',
  '{n} dépôts avec des actions GitHub en retard': '{n} repositories with outdated GitHub Actions',
  'sur le modèle ({list}…)': 'compared with the template ({list}…)',
  '{n} pull request déjà ouverte': '{n} pull request already open',
  '{n} pull requests déjà ouvertes': '{n} pull requests already open',
  'Ouvrir les {n} PR': 'Open the {n} PRs',
  'Ouvrir la PR': 'Open the PR',
  'Une branche et une pull request par dépôt : seules les versions des actions changent, la branche principale n’est pas touchée':
    'One branch and one pull request per repository: only the versions of the actions change, the main branch is not touched',

  // views/actions.js
  'Ouvrir une pull request « actions GitHub à jour » ?': 'Open an “up-to-date GitHub Actions” pull request?',
  'Ouvrir {n} pull requests « actions GitHub à jour » ?': 'Open {n} “up-to-date GitHub Actions” pull requests?',
  'Dans chaque dépôt : une branche studio/actions-a-jour où seules les versions des actions changent, et sa pull request. La branche principale n’est pas touchée : la CI de la pull request dit si les nouvelles versions conviennent.':
    'In each repository: a studio/actions-a-jour branch where only the versions of the actions change, and its pull request. The main branch is not touched: the pull request’s CI tells whether the new versions work.',
  'Ouvrir les {n}': 'Open all {n}',
  'Ouvrir la pull request': 'Open the pull request',
  'Mode simulation : rien n’a été modifié sur GitHub.': 'Simulation mode: nothing was changed on GitHub.',
  '{mark} {name} : {message}': '{mark} {name}: {message}',
  '{n} pull request ouverte': '{n} pull request opened',
  '{n} pull requests ouvertes': '{n} pull requests opened',
  'Actions GitHub en retard : {n} dépôt': 'Outdated GitHub Actions: {n} repository',
  'Actions GitHub en retard : {n} dépôts': 'Outdated GitHub Actions: {n} repositories',
  'Comparées aux workflows de {reference} (le dépôt de référence des Réglages, sinon le modèle officiel). Seules les versions en « v… » comptent ; une version figée par un commit est laissée telle quelle.':
    'Compared with the workflows of {reference} (the reference repository in Settings, else the official template). Only “v…” versions count; a version pinned to a commit is left as it is.',
  'Intégrations publiées ou importées seulement.': 'Published or imported integrations only.',
  '{n} dépôt non lu (GitHub n’a pas répondu).': '{n} repository not read (GitHub did not answer).',
  '{n} dépôts non lus (GitHub n’a pas répondu).': '{n} repositories not read (GitHub did not answer).',
  'Ouvrir les {n} pull requests': 'Open the {n} pull requests',
  'Le message ne correspond plus à la sélection :': 'The message no longer matches the selection:',
  '{names} : encore dans le texte, mais pas coché.': '{names}: still in the text, but not ticked.',
  '{names} : coché, mais absent du texte.': '{names}: ticked, but not in the text.',
  'Corrigez le texte avant de poster.': 'Correct the text before posting.',

  // views/services.js
  normal: 'normal',
  maintenance: 'maintenance',
  'incident en cours': 'ongoing incident',
  ralenti: 'slow',
  'panne partielle': 'partial outage',
  panne: 'outage',
  'état inconnu': 'unknown status',
  '{name} : {status}': '{name}: {status}',
  '{name} : page d’état injoignable ({error})': '{name}: status page unreachable ({error})',
  '{name} : page d’état injoignable': '{name}: status page unreachable',
  '{name} : {details}. Cliquez pour voir la page d’état.': '{name}: {details}. Click to see the status page.',
  '{name} : tout fonctionne ({components}).': '{name}: all working ({components}).',

  // Sort, queue
  'Tri : plus récentes': 'Sort: most recent',
  'Tri : nom': 'Sort: name',
  'Tri : état': 'Sort: status',
  'Tri : dernière sortie': 'Sort: last release',
  'Trier la liste': 'Sort the list',
  'Vider la file ({n})': 'Empty the queue ({n})',
};
