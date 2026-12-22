// Login, first setup, two-factor authentication, passkeys, My account, Users,
// forum account, notifications (auth.js, forum-account.js, push.js).
export default {
  // Roles
  Administrateur: 'Administrator',
  Membre: 'Member',
  Lecteur: 'Viewer',

  // Passkeys, password confirmation, recovery codes
  'Les clés d’accès demandent une adresse en HTTPS avec un nom de domaine (ou http://localhost). Passez par votre reverse proxy pour les utiliser.':
    'Passkeys need an HTTPS address with a domain name (or http://localhost). Go through your reverse proxy to use them.',
  'Opération annulée ou délai dépassé.': 'Operation cancelled or timed out.',
  'Cette clé d’accès est déjà enregistrée sur cet appareil.': 'This passkey is already registered on this device.',
  'Erreur de la clé d’accès.': 'Passkey error.',
  'Confirmez avec votre mot de passe.': 'Confirm with your password.',
  Confirmation: 'Confirmation',
  'Mot de passe actuel': 'Current password',
  'J’ai mis mes codes en lieu sûr': 'I’ve stored my codes safely',
  'Codes de secours — External Integration Studio ({user})': 'Recovery codes — External Integration Studio ({user})',
  'Chaque code ne sert qu’une fois.': 'Each code works only once.',
  'codes-de-secours.txt': 'recovery-codes.txt',
  'Télécharger (.txt)': 'Download (.txt)',
  'Codes de secours : notez-les maintenant, ils ne seront plus affichés.': 'Recovery codes: write them down now, they won’t be shown again.',
  'Ils remplacent la double authentification si vous perdez votre téléphone ou votre clé. Chaque code ne sert qu’une fois.':
    'They replace two-factor authentication if you lose your phone or your key. Each code works only once.',
  Copié: 'Copied',
  'Copie refusée par le navigateur : sélectionnez le texte et copiez-le à la main.': 'The browser refused to copy: select the text and copy it by hand.',
  'Copie refusée par le navigateur : ouvrez le lien, ou scannez le QR code.': 'The browser refused to copy: open the link, or scan the QR code.',
  Copier: 'Copy',

  // Top bar, login, setup
  'Mon compte ({role})': 'My account ({role})',
  Déconnexion: 'Log out',
  'Session expirée : reconnectez-vous.': 'Session expired: please log in again.',
  'Il vous reste {n} code(s) de secours : générez-en de nouveaux dans « Mon compte ».':
    'Recovery codes left: {n}. Generate new ones in “My account”.',
  'Se connecter avec une clé d’accès': 'Log in with a passkey',
  Connexion: 'Login',
  'Nom d’utilisateur': 'Username',
  'Mot de passe': 'Password',
  'Se connecter': 'Log in',
  ou: 'or',
  'Code de secours': 'Recovery code',
  'Un des 10 codes notés à l’activation. Il ne servira qu’une fois.': 'One of the 10 codes saved at activation. It works only once.',
  Valider: 'Confirm',
  'Double authentification': 'Two-factor authentication',
  'Code de l’application d’authentification': 'Authenticator app code',
  '6 chiffres, renouvelés toutes les 30 secondes.': '6 digits, renewed every 30 seconds.',
  'Utiliser ma clé d’accès': 'Use my passkey',
  'Utiliser un code de secours': 'Use a recovery code',
  '← Retour': '← Back',
  'Première installation': 'First setup',
  'Créez le compte administrateur. Le code d’installation est affiché dans les journaux du conteneur :':
    'Create the administrator account. The setup code is shown in the container logs:',
  'Les deux mots de passe sont différents.': 'The two passwords don’t match.',
  'Code d’installation': 'Setup code',
  '12 caractères minimum. Une phrase de plusieurs mots est idéale.': '12 characters minimum. A phrase of several words is ideal.',
  'Confirmer le mot de passe': 'Confirm password',
  'Créer le compte': 'Create account',
  'Se déconnecter': 'Log out',
  'Nouveau mot de passe': 'New password',
  'Votre mot de passe est temporaire : choisissez-en un nouveau pour continuer.': 'Your password is temporary: choose a new one to continue.',
  'Elle est obligatoire sur cette appli : ajoutez au moins une méthode pour continuer.':
    'It is required on this app: add at least one method to continue.',

  // Password, authenticator app, passkeys
  'Mot de passe changé. Vos autres sessions sont fermées.': 'Password changed. Your other sessions are closed.',
  '12 caractères minimum, sans votre nom d’utilisateur.': '12 characters minimum, without your username.',
  'Changer le mot de passe': 'Change password',
  'Code à 6 chiffres de l’application': '6-digit code from the app',
  'Ouvrez votre application d’authentification (Aegis, 2FAS, Google Authenticator, Bitwarden, 1Password…).':
    'Open your authenticator app (Aegis, 2FAS, Google Authenticator, Bitwarden, 1Password…).',
  'Scannez ce QR code, ou entrez la clé à la main.': 'Scan this QR code, or enter the key by hand.',
  'Tapez le code à 6 chiffres affiché par l’application.': 'Type the 6-digit code shown by the app.',
  'QR code à scanner avec l’application d’authentification': 'QR code to scan with the authenticator app',
  'Clé :': 'Key:',
  'Ouvrir dans l’application (sur ce téléphone)': 'Open in the app (on this phone)',
  'Valider le code': 'Confirm code',
  Continuer: 'Continue',
  OK: 'OK',
  'Application d’authentification': 'Authenticator app',
  activée: 'enabled',
  'non activée': 'not enabled',
  'Un code à 6 chiffres sur votre téléphone, renouvelé toutes les 30 secondes.': 'A 6-digit code on your phone, renewed every 30 seconds.',
  'Retirer l’application d’authentification ?': 'Remove the authenticator app?',
  Retirer: 'Remove',
  Activer: 'Enable',
  'Nom (ex. Téléphone, YubiKey)': 'Name (e.g. Phone, YubiKey)',
  'Nom de la clé d’accès': 'Passkey name',
  'Clés d’accès (passkeys)': 'Passkeys',
  '{n} enregistrée(s)': '{n} saved',
  aucune: 'none',
  'Empreinte, visage, code PIN du téléphone ou clé de sécurité (YubiKey…). Protège contre l’hameçonnage, et permet de se connecter sans mot de passe.':
    'Fingerprint, face, phone PIN or security key (YubiKey…). Protects against phishing, and lets you log in without a password.',
  synchronisée: 'synced',
  'ajoutée le {date}': 'added on {date}',
  'utilisée le {date}': 'used on {date}',
  'Nouveau nom de la clé d’accès :': 'New name for the passkey:',
  Renommer: 'Rename',
  'Supprimer la clé d’accès « {name} » ? Pensez à la retirer aussi de l’appareil.':
    'Delete the passkey “{name}”? Remember to remove it from the device too.',
  Supprimer: 'Delete',
  'Ajouter une clé d’accès': 'Add a passkey',
  'Codes de secours': 'Recovery codes',
  '{n} restant(s)': '{n} left',
  'Pour vous connecter si vous perdez votre téléphone ou votre clé. Générer de nouveaux codes annule les anciens.':
    'To log in if you lose your phone or your key. Generating new codes cancels the old ones.',
  'Générer 10 nouveaux codes ? Les anciens ne marcheront plus.': 'Generate 10 new codes? The old ones will stop working.',
  Générer: 'Generate',
  'Générer de nouveaux codes': 'Generate new codes',

  // Sessions (browser and system of a device, how the session was opened)
  '{browser} sur {os}': '{browser} on {os}',
  Inconnu: 'Unknown',
  'mot de passe': 'password',
  'mot de passe + application': 'password + app',
  'mot de passe + code de secours': 'password + recovery code',
  'mot de passe + clé d’accès': 'password + passkey',
  'clé d’accès': 'passkey',
  installation: 'setup',
  Appareil: 'Device',
  'Adresse IP': 'IP address',
  'Dernière activité': 'Last activity',
  'cette session': 'this session',
  'Fermer toutes les autres sessions': 'Close all other sessions',

  // Claude token: generate and test on the server
  '1/3 · Téléchargement de Claude Code sur le serveur (environ 1 minute)…': '1/3 · Downloading Claude Code on the server (about 1 minute)…',
  '2/3 · Démarrage de la connexion…': '2/3 · Starting the sign-in…',
  'Vérification du code…': 'Checking the code…',
  'Enregistrement du jeton…': 'Saving the token…',
  'Générer le jeton ici (sans ordinateur)': 'Generate the token here (no computer needed)',
  'Une autre génération est en cours : réessayez dans quelques minutes.': 'Another generation is in progress: try again in a few minutes.',
  'Le serveur télécharge Claude Code le temps de la génération (environ 400 Mo, supprimés à la fin). Vous vous connectez à Claude sur n’importe quel appareil, un téléphone par exemple.':
    'The server downloads Claude Code for the generation (about 400 MB, deleted at the end). You sign in to Claude on any device, a phone for example.',
  'Collez le code affiché après la connexion': 'Paste the code shown after signing in',
  'Ouvrez ce lien et connectez-vous à votre compte Claude (Pro, Max, Team ou Enterprise) :':
    'Open this link and sign in to your Claude account (Pro, Max, Team or Enterprise):',
  'Se connecter à Claude': 'Sign in to Claude',
  'Lien copié': 'Link copied',
  'Copier le lien': 'Copy link',
  'Ou scannez ce QR code avec votre téléphone': 'Or scan this QR code with your phone',
  'QR code du lien de connexion à Claude': 'QR code of the Claude sign-in link',
  'Après la connexion, Claude affiche un code : copiez-le et collez-le ici.': 'After signing in, Claude shows a code: copy it and paste it here.',
  'Jeton Claude enregistré. Claude Code a été supprimé du serveur.': 'Claude token saved. Claude Code has been deleted from the server.',
  'La génération a échoué.': 'The generation failed.',
  'Autre solution : sur n’importe quel ordinateur ou serveur Linux, lancez :': 'Another way: on any computer or Linux server, run:',
  'puis collez le jeton affiché à la fin dans le champ ci-dessus.': 'then paste the token shown at the end in the field above.',
  Réessayer: 'Try again',
  '1/2 · Téléchargement de Claude Code sur le serveur (environ 1 minute)…': '1/2 · Downloading Claude Code on the server (about 1 minute)…',
  '2/2 · Question envoyée à Claude avec le jeton…': '2/2 · Question sent to Claude with the token…',
  'Le jeton fonctionne.': 'The token works.',
  'Tester à nouveau': 'Test again',
  'Le test a échoué.': 'The test failed.',
  'Tester le jeton Claude': 'Test the Claude token',
  'Un autre test est en cours : réessayez dans une minute.': 'Another test is in progress: try again in a minute.',
  'Le serveur télécharge Claude Code (supprimé à la fin) et pose une question très courte à Claude avec ce jeton. Environ 1 minute ; utilise un tout petit peu de l’abonnement.':
    'The server downloads Claude Code (deleted at the end) and asks Claude a very short question with this token. About 1 minute; uses a tiny bit of the subscription.',

  // Personal GitHub token
  'Réglé ({hint}) : collez-en un autre pour le remplacer': 'Set ({hint}): paste another one to replace it',
  'Jeton GitHub personnel': 'Personal GitHub token',
  'Vide = le compte du jeton (ou le compte commun)': 'Empty = the token’s account (or the shared account)',
  'Test du jeton…': 'Testing the token…',
  'Compte du jeton : {login} · type : {type}': 'Token account: {login} · type: {type}',
  autre: 'other',
  'expire le {date}': 'expires on {date}',
  'sert à {use}': 'used to {use}',
  'Vos lancements utilisent votre propre jeton GitHub ({hint}).': 'Your launches use your own GitHub token ({hint}).',
  'Aucun jeton personnel : vos lancements utilisent le jeton GitHub commun (Réglages).':
    'No personal token: your launches use the shared GitHub token (Settings).',
  'Aucun jeton GitHub : ni personnel, ni commun. Les lancements réels sont impossibles.':
    'No GitHub token, neither personal nor shared. Real launches are not possible.',
  réglé: 'set',
  'non réglé': 'not set',
  'Facultatif. Un jeton fine-grained (github_pat_…) avec les droits listés dans le README. Les dépôts que vous lancez sont créés avec ce jeton, et leur suivi (Claude, publication) l’utilise ensuite. Jamais réaffiché.':
    'Optional. A fine-grained token (github_pat_…) with the permissions listed in the README. The repositories you launch are created with this token, and their follow-up (Claude, publishing) uses it afterwards. Never shown again.',
  Enregistrer: 'Save',
  'Effacer votre jeton GitHub ? Vos lancements utiliseront le jeton commun.': 'Clear your GitHub token? Your launches will use the shared token.',
  Effacer: 'Clear',
  'Compte ou organisation cible': 'Target account or organization',
  'Tester le jeton GitHub que j’utilise': 'Test the GitHub token I use',

  // Personal Claude token
  'Réglé : collez-en un autre pour le remplacer': 'Set: paste another one to replace it',
  'Collez le jeton de « claude setup-token »': 'Paste the token from “claude setup-token”',
  'Jeton Claude personnel': 'Personal Claude token',
  'Le jeton enregistré ({hint}) n’a pas le format d’un jeton Claude : Claude le refusera.':
    'The saved token ({hint}) does not look like a Claude token: Claude will reject it.',
  'Un jeton commence par « sk-ant-oat01- » (la longue ligne affichée à la fin de « claude setup-token ») ; le code affiché après la connexion n’est pas le jeton. Remplacez-le ci-dessous.':
    'A token starts with “sk-ant-oat01-” (the long line shown at the end of “claude setup-token”); the code shown after signing in is not the token. Replace it below.',
  'Vos lancements utilisent votre propre abonnement Claude. Jeton enregistré : {hint}.': 'Your launches use your own Claude subscription. Saved token: {hint}.',
  'Aucun jeton : Claude ne travaillera pas sur vos lancements. Il n’y a pas de jeton commun : chacun utilise son propre abonnement Claude.':
    'No token: Claude won’t work on your launches. There is no shared token: everyone uses their own Claude subscription.',
  'Abonnement Pro, Max, Team ou Enterprise : pas de clé API, pas de facturation à l’usage. Le jeton est valable 1 an. Il est enregistré dans chaque dépôt que vous lancez (secret CLAUDE_CODE_OAUTH_TOKEN) et n’est jamais réaffiché.':
    'Pro, Max, Team or Enterprise subscription: no API key, no pay-as-you-go billing. The token is valid for 1 year. It is saved in each repository you launch (CLAUDE_CODE_OAUTH_TOKEN secret) and is never shown again.',
  'Ou, si vous avez déjà un jeton (commande {cmd} sur un ordinateur), collez-le ici :':
    'Or, if you already have a token ({cmd} command on a computer), paste it here:',
  'Effacer votre jeton Claude ? Les dépôts déjà lancés gardent le leur.': 'Clear your Claude token? Repositories already launched keep theirs.',

  // Token end
  'Le jeton {kind} utilisé a expiré le {when} : remplacez-le.': 'The {kind} token in use expired on {when}: replace it.',
  'Le jeton {kind} utilisé expire le {when} ({left}) : un jeton Claude dure un an.':
    'The {kind} token in use expires on {when} ({left}): a Claude token lasts one year.',
  'Le jeton {kind} utilisé expire le {when} ({left}).': 'The {kind} token in use expires on {when} ({left}).',
  'Une alerte part chaque jour d’ici là.': 'An alert is sent every day until then.',

  // My account page
  'Comptes désactivés (NO_PASSWORD=true) : c’est le reverse proxy qui authentifie.':
    'Accounts turned off (NO_PASSWORD=true): the reverse proxy handles authentication.',
  'Vos réglages à vous : sécurité, jetons GitHub et Claude, compte du forum et sessions.':
    'Your own settings: security, GitHub and Claude tokens, forum account and sessions.',
  Utilisateur: 'User',
  Rôle: 'Role',
  Active: 'On',
  Inactive: 'Off',
  'Dernière connexion': 'Last login',
  'Aucune double authentification : votre compte n’est protégé que par le mot de passe.':
    'No two-factor authentication: your account is protected only by the password.',
  'Forum Gladys': 'Gladys forum',
  'Les lancements sont annoncés par lot, dans un seul message « Je prends : » du sujet des intégrations candidates, préparé et posté depuis « Mes intégrations ».':
    'Launches are announced by batch, in a single “Je prends :” (I’ll take it) post in the candidate integrations topic, prepared and posted from “My integrations”.',
  Notifications: 'Notifications',
  'Sessions ouvertes': 'Open sessions',

  // Users page (administrators)
  'Comptes désactivés (NO_PASSWORD=true).': 'Accounts turned off (NO_PASSWORD=true).',
  'Réservé aux administrateurs.': 'Administrators only.',
  'Comptes, rôles, règles de sécurité et journal des actions sensibles.': 'Accounts, roles, security rules and log of sensitive actions.',
  'Mot de passe temporaire de {username} :': 'Temporary password for {username}:',
  'Transmettez-le par un canal sûr. Il devra être changé à la première connexion. Il ne sera plus affiché.':
    'Pass it on through a safe channel. It must be changed at first login. It won’t be shown again.',
  'Vide = généré': 'Empty = generated',
  'Compte {username} créé (mot de passe temporaire à changer à la première connexion).':
    'Account {username} created (temporary password to change at first login).',
  'Mot de passe temporaire': 'Temporary password',
  Créer: 'Create',
  'Rôle de {username}': 'Role of {username}',
  appli: 'app',
  '{n} clé(s)': '{n} passkey(s)',
  Actions: 'Actions',
  'Réinitialiser le mot de passe de {username} ? Un mot de passe temporaire sera généré.':
    'Reset the password of {username}? A temporary password will be generated.',
  Réinitialiser: 'Reset',
  'Réinitialiser le mot de passe': 'Reset password',
  'Retirer la double authentification de {username} (appli, clés d’accès, codes de secours) ?':
    'Remove two-factor authentication from {username} (app, passkeys, recovery codes)?',
  'Réinitialiser la double authentification': 'Reset two-factor authentication',
  'Fermer ses sessions': 'Close their sessions',
  Réactiver: 'Re-enable',
  Désactiver: 'Disable',
  'Supprimer définitivement le compte {username} ?': 'Permanently delete the account {username}?',
  '(vous)': '(you)',
  désactivé: 'disabled',
  'mot de passe temporaire': 'temporary password',
  'Double auth.': '2FA',
  '{n} session(s)': '{n} session(s)',
  'Double authentification obligatoire pour tous': 'Two-factor authentication required for everyone',
  'Les comptes sans double authentification devront en ajouter une à leur prochaine connexion avant de pouvoir utiliser l’appli.':
    'Accounts without two-factor authentication will have to add it at their next login before they can use the app.',
  Comptes: 'Accounts',
  'Administrateur : tout, dont les jetons et les comptes. Membre : lance et publie des intégrations. Lecteur : consulte seulement.':
    'Administrator: everything, including tokens and accounts. Member: launches and publishes integrations. Viewer: read only.',
  'Nouveau compte': 'New account',
  Journal: 'Log',
  Action: 'Action',
  Date: 'Date',
  Par: 'By',
  'Compte visé': 'Target account',

  // Forum account (forum-account.js)
  'Sujet des intégrations :': 'Integrations topic:',
  'la liste des idées et les « Je prends » de chacun, lus pour savoir si une intégration est déjà prise.':
    'the list of ideas and everyone’s “Je prends” (I’ll take it) posts, read to know whether an integration is already taken.',
  'Connecté en tant que {name} : vos messages « Je prends » sont postés à ce nom.':
    'Connected as {name}: your “Je prends” (I’ll take it) posts are made under this name.',
  '(inconnu)': '(unknown)',
  'Déconnecter votre compte du forum ? La clé sera révoquée sur le forum.': 'Disconnect your forum account? The key will be revoked on the forum.',
  Déconnecter: 'Disconnect',
  'Collez ici le code affiché par le forum': 'Paste the code shown by the forum here',
  'Après l’étape 1.': 'After step 1.',
  '2. Collez le code affiché par le forum': '2. Paste the code shown by the forum',
  'Ouvrir le forum et autoriser': 'Open the forum and authorize',
  'Recommencer la connexion': 'Restart the connection',
  'Connecter mon compte du forum': 'Connect my forum account',
  'Votre propre compte du forum Gladys : l’appli demande au forum une clé personnelle (lecture et écriture). Aucune adresse de retour : rien n’est exposé sur Internet.':
    'Your own Gladys forum account: the app asks the forum for a personal key (read and write). No callback address: nothing is exposed on the Internet.',
  '1. Autoriser l’appli sur le forum': '1. Authorize the app on the forum',

  // Notifications (push.js)
  'Une notification arrive sur cet appareil quand quelque chose vous attend : Claude arrêté, CI encore en échec, publication faite ou en échec, jeton qui expire bientôt.':
    'A notification arrives on this device when something needs you: Claude stopped, CI still failing, publishing done or failed, token expiring soon.',
  'À activer sur chaque appareil (téléphone, ordinateur). Sur iPhone et iPad : installez d’abord l’appli sur l’écran d’accueil.':
    'Turn it on on each device (phone, computer). On iPhone and iPad: first add the app to the home screen.',
  'Ce navigateur ne sait pas recevoir de notifications ici. Sur iPhone et iPad : Safari → Partager → « Sur l’écran d’accueil », puis ouvrez l’appli installée.':
    'This browser can’t receive notifications here. On iPhone and iPad: Safari → Share → “Add to Home Screen”, then open the installed app.',
  'Les notifications demandent HTTPS (ou http://localhost) : passez par votre reverse proxy.':
    'Notifications need HTTPS (or http://localhost): go through your reverse proxy.',
  'Activer sur cet appareil': 'Turn on for this device',
  'Notifications refusées par le navigateur : autorisez-les pour ce site dans ses réglages, puis réessayez.':
    'Notifications refused by the browser: allow them for this site in its settings, then try again.',
  'Notifications activées sur cet appareil.': 'Notifications turned on for this device.',
  'Désactiver sur cet appareil': 'Turn off for this device',
  'Envoyer un essai': 'Send a test',
  'Notification d’essai envoyée à {n} appareil.': 'Test notification sent to {n} device.',
  'Notification d’essai envoyée à {n} appareils.': 'Test notification sent to {n} devices.',
  'Les notifications sont bloquées pour ce site dans ce navigateur : autorisez-les dans ses réglages.':
    'Notifications are blocked for this site in this browser: allow them in its settings.',
  'Actives sur cet appareil': 'On for this device',
  'Inactives sur cet appareil': 'Off for this device',
  'depuis le {date}': 'since {date}',
  'cet appareil': 'this device',
};
