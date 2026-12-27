# External Integration Studio pour Gladys Assistant

> Anciennement **External Integration Creator** (dépôt et image `external-integration-creator`).

Petite application web, à héberger chez soi, pour la communauté [Gladys Assistant](https://gladysassistant.com) :

1. trouver une **intégration externe libre** (personne ne travaille dessus) ;
2. **lancer son développement en un clic** : dépôt GitHub, réglages, issue de suivi, annonce sur le forum… ;
3. **suivre le développement en direct**, y compris quand Claude écrit le code ;
4. **publier** l'intégration dans le store Gladys.

Chacun lance sa propre instance, avec son propre jeton GitHub. Il n'y a pas d'instance publique, et aucune donnée n'est partagée.

> **État du projet** : les 5 phases sont faites : tableau de bord, lancement en 1 clic (simulation ou réel), annonces sur le forum, suivi en direct du développement par Claude, publication dans le store. Tout est testé contre de faux serveurs ; le premier vrai lancement servira de test en conditions réelles.

---

## Sommaire

- [Installation avec Docker](#installation-avec-docker)
- [Comptes, double authentification et passkeys](#comptes-double-authentification-et-passkeys)
- [Créer le jeton GitHub](#créer-le-jeton-github)
- [Dépôt de référence (CI et options du dépôt)](#dépôt-de-référence-ci-et-options-du-dépôt)
- [Jeton Claude (abonnement Pro, Max, Team ou Enterprise)](#jeton-claude-abonnement-pro-max-team-ou-enterprise)
- [Suivre le développement en direct](#suivre-le-développement-en-direct)
- [Publier dans le store](#publier-dans-le-store)
- [Connecter son compte du forum](#connecter-son-compte-du-forum)
- [Derrière un reverse proxy (exemple Pangolin)](#derrière-un-reverse-proxy-exemple-pangolin)
- [Sauvegarder /data](#sauvegarder-data)
- [Supervision et alertes](#supervision-et-alertes)
- [Langue de l'interface](#langue-de-linterface-français--anglais)
- [Thème clair ou sombre](#thème-clair-ou-sombre)
- [Mode simulation](#mode-simulation)
- [D'où viennent les données](#doù-viennent-les-données)
- [Développement et tests](#développement-et-tests)

---

## Installation avec Docker

Prérequis : Docker avec le plugin `docker compose`. L'image est publiée sur `ghcr.io/prohand/external-integration-studio`, pour `amd64` : pas besoin de cloner le dépôt. Sur une autre architecture (Raspberry Pi, par exemple), construisez l'image vous-même (voir plus bas).

```bash
mkdir external-integration-studio && cd external-integration-studio

# les deux seuls fichiers nécessaires
curl -fsSLO https://raw.githubusercontent.com/prohand/external-integration-studio/main/docker-compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/prohand/external-integration-studio/main/.env.example
nano .env                       # facultatif au départ : tout se règle aussi dans l'interface
                                # depuis un autre poste du réseau : BIND_ADDRESS=0.0.0.0 (voir plus bas)

mkdir -p data
sudo chown 1000:1000 data       # l'appli tourne avec l'utilisateur "node" (uid 1000), pas root

docker compose up -d
docker compose logs external-integration-studio | grep installation   # code de première installation
```

Ouvrez ensuite `http://localhost:3000` sur le serveur :

1. **Première installation** : entrez le code affiché dans les journaux, puis créez le compte administrateur (nom + mot de passe de 12 caractères minimum). Le code change à chaque redémarrage tant qu'aucun compte n'existe.
2. **Double authentification** : elle est obligatoire par défaut. Ajoutez une application d'authentification (QR code) ou une clé d'accès (passkey). Notez les 10 codes de secours affichés.
3. **Mon compte** : collez votre jeton GitHub et votre jeton Claude (voir plus bas). Un jeton GitHub commun peut aussi être mis dans **Réglages** ; pour Claude, il n'y a pas de jeton commun.

> **Le port est ouvert sur `127.0.0.1` par défaut** : l'appli ne répond alors qu'au serveur lui-même, pas aux autres postes du réseau. Le journal le rappelle au démarrage (`Port publié par docker compose…`).

Pour y accéder depuis un autre poste, passez par un reverse proxy (obligatoire pour les passkeys : HTTPS et nom de domaine), ou réglez `BIND_ADDRESS=0.0.0.0` (voir [Derrière un reverse proxy](#derrière-un-reverse-proxy-exemple-pangolin)).

Variante : `APP_PASSWORD` (12 caractères minimum) dans `.env` crée directement le premier administrateur (`APP_USER`, `admin` par défaut), sans code d'installation. Retirez-le de `.env` ensuite.

Quelques chiffres :

- image : environ 62 Mo compressée ;
- mémoire au repos : environ 20 Mo ; limite à 512 Mo dans `docker-compose.yml`, car la génération du jeton Claude (quelques minutes, une fois par an) monte à environ 250 Mo ;
- une seule dépendance npm.

Les réglages se trouvent dans `.env` (chaque ligne est commentée dans `.env.example`). Les plus utiles :

| Variable | Rôle | Par défaut |
| --- | --- | --- |
| `PORT` | port d'écoute dans le conteneur | `3000` |
| `HOST_PORT` | port publié sur l'hôte | `3000` |
| `BASE_PATH` | sous-chemin derrière un proxy, par ex. `/gladys-creator` | vide |
| `APP_PASSWORD` | crée le premier administrateur (`APP_USER`) au premier démarrage, 12 caractères minimum | vide (code d'installation) |
| `NO_PASSWORD` | `true` = comptes désactivés, seulement derrière un reverse proxy qui authentifie (Pangolin, Authelia…) | `false` |
| `SESSION_DAYS` | durée maximale d'une session | `7` |
| `SESSION_IDLE_HOURS` | déconnexion après ce temps sans activité | `12` |
| `PUBLIC_URL` | adresse publique (ex. `https://creator.mondomaine.fr`), pour les passkeys si le proxy ne transmet pas l'adresse | vide (déduite de la requête) |
| `BIND_ADDRESS` | adresse où docker compose publie le port : `127.0.0.1` = cette machine seulement | `127.0.0.1` |
| `ALLOWED_HOSTS` | noms de domaine acceptés (ex. `creator.mondomaine.fr`) ; les adresses IP et `localhost` marchent toujours | vide |
| `TRUST_PROXY` | `true` seulement derrière un reverse proxy | `false` |
| `DRY_RUN` | mode simulation : rien n'est créé | `false` |
| `CACHE_TTL_MINUTES` | durée du cache des sources | `15` |
| `TZ` | fuseau horaire des heures écrites par le serveur (« réessayez après 21:58 »…), par ex. `Europe/Brussels`, `America/Montreal` | `Europe/Paris` |

Mise à jour :

```bash
docker compose pull
docker compose up -d
```

Étiquettes de l'image : `latest` (dernière release), `X.Y.Z` et `X.Y` (une version précise, pour ne pas changer de version sans le vouloir).

Construire l'image soi-même (pour modifier le code) : clonez le dépôt, décommentez `build: .` dans `docker-compose.yml`, puis `docker compose up -d --build`.

---

## Comptes, double authentification et passkeys

L'appli agit avec votre jeton GitHub : chaque personne a son propre compte, protégé par un mot de passe **et** une double authentification.

**Connexion** (page de connexion de l'appli) :

- nom d'utilisateur + mot de passe, puis un code de l'application d'authentification, une clé d'accès ou un code de secours ;
- ou directement une **clé d'accès (passkey)** : empreinte, visage, code PIN du téléphone, YubiKey… Elle vaut double authentification à elle seule (l'appareil + le PIN ou la biométrie), et protège contre l'hameçonnage.

**Mon compte** (clic sur votre nom, en haut à droite) :

- application d'authentification (TOTP : Aegis, 2FAS, Google Authenticator, Bitwarden…) : QR code à scanner, puis un code pour confirmer ;
- clés d'accès : ajouter, renommer, supprimer ;
- 10 codes de secours (un seul usage chacun), à régénérer si besoin ;
- jeton Claude personnel (voir [Jeton Claude](#jeton-claude-abonnement-pro-max-team-ou-enterprise)) ;
- compte du forum Gladys (voir [Connecter son compte du forum](#connecter-son-compte-du-forum)) ;
- changement du mot de passe (ferme les autres sessions) ;
- sessions ouvertes (appareil, adresse IP, dernière activité), à fermer à distance.

Les changements sensibles redemandent le mot de passe si la connexion date de plus de 10 minutes.

**Utilisateurs** (administrateurs) :

| Rôle | Peut |
| --- | --- |
| Administrateur | tout, dont les comptes et les réglages communs (jeton GitHub commun) |
| Membre | lancer, suivre et publier des intégrations, écrire à Claude |
| Lecteur | consulter seulement |

- créer un compte : mot de passe temporaire (généré ou choisi), à changer à la première connexion ;
- changer le rôle, désactiver, supprimer, réinitialiser le mot de passe ou la double authentification, fermer les sessions ;
- rendre la double authentification obligatoire ou non (obligatoire par défaut) ;
- **journal** : connexions réussies et ratées, changements de comptes et de jetons, avec l'adresse IP.

Le dernier administrateur actif ne peut pas être supprimé, désactivé ou rétrogradé.

**Protections** :

- mots de passe hachés avec scrypt (jamais stockés en clair) ;
- cookie de session `HttpOnly` et `SameSite=Strict` (et `Secure` en HTTPS) ;
- après 10 échecs depuis une même adresse, elle est bloquée 15 minutes ; après 100 échecs au total, toutes les adresses sont ralenties ; un compte est bloqué 15 minutes après 20 échecs ;
- même message d'erreur pour un compte inconnu ou un mauvais mot de passe ;
- un code TOTP ou un code de secours ne sert qu'une fois.

**Passkeys : conditions.** Le navigateur ne les autorise qu'en **HTTPS avec un nom de domaine** (ou sur `http://localhost`). Pas sur `http://192.168.x.x`. Passez par votre reverse proxy. Une passkey est liée au nom de domaine : si vous le changez, ajoutez-en une nouvelle.

**Administrateur bloqué** (téléphone perdu, plus de codes de secours) :

```bash
docker compose stop
docker compose run --rm external-integration-studio node src/cli.js users
docker compose run --rm external-integration-studio node src/cli.js reset admin
docker compose start
```

`reset` donne un mot de passe temporaire, retire la double authentification et ferme les sessions. Arrêtez bien l'appli avant : elle et la commande écrivent le même fichier.

---

## Créer le jeton GitHub

L'appli utilise un jeton **fine-grained** (plus sûr qu'un jeton classique : les droits sont limités).

1. Sur GitHub, ouvrez **Settings → Developer settings → Personal access tokens → Fine-grained tokens**.
2. Cliquez sur **Generate new token**.
3. **Token name** : par exemple `external-integration-studio`.
4. **Expiration** : choisissez une durée (90 jours, par exemple). Vous referez un jeton à l'expiration.
5. **Resource owner** : votre compte, ou l'organisation où les dépôts seront créés.
6. **Repository access** : **All repositories**. C'est obligatoire : l'appli crée de nouveaux dépôts, qui ne peuvent pas être choisis à l'avance.
7. **Repository permissions** :

   | Droit | Niveau | À quoi il sert |
   | --- | --- | --- |
   | Administration | Read and write | créer le dépôt, appliquer ses réglages, topics, alertes de sécurité, inviter les collaborateurs |
   | Contents | Read and write | personnaliser les fichiers (un seul commit), lire le code |
   | Workflows | Read and write | ajouter `.github/workflows/claude.yml` |
   | Secrets | Read and write | enregistrer le secret `CLAUDE_CODE_OAUTH_TOKEN` |
   | Issues | Read and write | issue de suivi, étiquettes, messages à Claude |
   | Actions | Read and write | lancer la release, la CI, suivre les exécutions |
   | Pull requests | Read and write | ouvrir la pull request de Claude et, en « tout automatique », fusionner les pull requests à CI verte (Claude, Dependabot) sur vos propres dépôts |
   | Metadata | Read-only | obligatoire (coché d'office) |

8. **Account permissions** :

   | Droit | Niveau | À quoi il sert |
   | --- | --- | --- |
   | Watching | Read-only | lire les dépôts suivis (test du jeton). Avec un jeton fine-grained, GitHub ne permet **pas** de régler le suivi d'un dépôt, même en « Read and write » : l'étape « Suivi du dépôt » est sautée et le réglage se fait à la main (rappel dans **Mes intégrations**) |

9. Cliquez sur **Generate token** et copiez le jeton (`github_pat_…`).
10. Dans l'appli, collez-le et cliquez sur **Enregistrer** : il est gardé dans `/data` et n'est **jamais réaffiché**. Pas besoin de redémarrer. Deux possibilités :
    - **Mon compte → GitHub** : votre **jeton personnel** (et, si besoin, votre compte ou organisation cible). Vos lancements créent les dépôts avec ce jeton, et tout le suivi de ces dépôts (Claude, publication, abonnements) l'utilise ensuite ;
    - **Réglages → GitHub → Jeton GitHub commun** (administrateurs) : utilisé par les personnes qui n'ont pas de jeton personnel.

    Le bouton **Tester le jeton GitHub que j'utilise** (Mon compte) ou **Tester le jeton GitHub commun** (Réglages) vérifie chaque droit sans rien modifier.

   Le jeton se règle **seulement dans l'interface** : une ligne `GITHUB_TOKEN=` dans `.env` est ignorée (un avertissement s'affiche dans les journaux).

Ensuite, dans l'appli, page **Réglages → Tester le jeton GitHub** :

- elle affiche le compte du jeton et sa date d'expiration ;
- elle essaie chaque droit sur un de vos dépôts existants, avec des requêtes volontairement invalides : **rien n'est modifié**. Un droit présent donne ✓, un droit manquant ✗, avec à quoi il sert ;
- l'écriture des droits Workflows et Secrets ne peut pas se tester sans rien écrire : elle est vérifiée au premier lancement (?) ;
- si votre compte n'a encore aucun dépôt, les droits seront vérifiés au premier lancement.

Pendant un lancement, si un droit manque, l'étape concernée dit lequel et à quoi il sert. Ajoutez le droit au jeton sur GitHub, puis cliquez sur **Relancer** sur cette étape.

### Sécurité : seulement les dépôts `gladys-…`

L'appli ne travaille **que** sur les dépôts dont le nom commence par `gladys-` (majuscules ou minuscules), plus le modèle officiel `GladysAssistant/integration-template-js` :

- tout appel GitHub vers un autre dépôt est **bloqué dans l'appli**, avant même d'être envoyé à GitHub ;
- les listes de GitHub (vos dépôts, dépôts en collaboration, invitations) sont filtrées dès réception : les autres dépôts ne sont ni affichés, ni lus, ni gardés ;
- le nom du dépôt d'un lancement et le **dépôt de référence** doivent commencer par `gladys-` ;
- seules les invitations à un dépôt `gladys-…` sont listées et peuvent être acceptées ;
- le test du jeton n'essaie ses droits que sur un dépôt `gladys-…`.

Le jeton GitHub, lui, garde ses droits : un jeton classique `repo` peut techniquement tout lire. Protégez-le (date d'expiration, `/data` sauvegardé en lieu sûr).

### Accepter les invitations (jeton classique)

L'onglet **Mes intégrations → Importer → Invitations** liste les invitations à collaborer reçues sur GitHub, et permet de les accepter.

- **Avec un jeton fine-grained**, deux limites de GitHub, quels que soient les droits cochés :
  - l'acceptation est **impossible** : cet appel (`PATCH /user/repository_invitations/{id}`) n'est pas ouvert à ce type de jeton. Elle se fait alors sur GitHub (lien **Voir** de chaque invitation) ;
  - le jeton ne voit que les dépôts de son propriétaire (**Resource owner**) : les dépôts d'**autres comptes** où vous êtes collaborateur n'apparaissent **pas** dans l'onglet **Avec mes droits** (un avertissement le rappelle), et l'appli ne peut pas y travailler.
- **Pour les dépôts en collaboration**, utilisez donc un **jeton classique** à la place du jeton fine-grained :
  1. Sur GitHub : **Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic)**.
  2. **Note** : `external-integration-studio`. **Expiration** : une durée, 90 jours par exemple.
  3. **Scopes** : cochez **`repo`** (ses sous-cases se cochent d'office, dont `repo:invite` pour les invitations) et **`workflow`** (pour écrire `.github/workflows/claude.yml`). Rien d'autre.
  4. **Generate token**, copiez le jeton (`ghp_…`) et collez-le dans **Mon compte → GitHub** (ou **Réglages → Jeton GitHub commun**), à la place de l'ancien. Les dépôts déjà lancés passent sur le nouveau jeton.
  5. **Tester le jeton GitHub** : `repo` et `workflow` doivent être en ✓. Le message « un jeton fine-grained est recommandé » est normal.

  Un jeton classique `repo` donne accès à **tous** vos dépôts (pas seulement les dépôts Gladys) : gardez une date d'expiration et ne le partagez pas. Il permet aussi le **Suivi (Watch)** des nouveaux dépôts. Si l'étape « Suivi du dépôt » échoue quand même, ajoutez le scope **`notifications`** au jeton, puis **Relancer**.

- **Dépôt en collaboration absent de « Avec mes droits »** : il faut un nom en `gladys-…`, le droit d'**écriture** sur le dépôt (une invitation en lecture seule ne suffit pas) et un fichier `gladys-assistant-integration.json`. Sous la liste, **« N dépôts non proposés : voir pourquoi »** donne la raison pour chaque dépôt `gladys-…` écarté (déjà dans Mes intégrations, lecture seule, du compte cible, archivé, fork, pas de manifeste…).
- **Les nombres en haut de chaque onglet** s'additionnent : « Votre jeton voit N dépôts gladys-… : X à importer, Y non proposés ». N compte tous les dépôts `gladys-…` que le jeton voit (pas seulement ceux qu'on peut importer).
- **Liste gardée 10 minutes** : elle lit le manifeste de chaque dépôt (1 appel pour 40 dépôts). Rouvrir le panneau ne relit rien ; **Actualiser** relit GitHub. Accepter une invitation relit aussi l'onglet « Avec mes droits ».
- **3 000 dépôts au plus** sont lus par onglet. Au-delà, un avertissement « Liste coupée » le dit : certaines intégrations peuvent manquer.
- **Dans Mes intégrations**, le filtre **Dépôts** montre **Les miens** par défaut ; choisissez **En collaboration** ou **Tous** pour voir les autres.
- **Erreurs pendant l'acceptation** : GitHub limite les actions trop rapprochées (« limite secondaire ») et répond parfois 502. L'appli réessaie seule deux fois (après 3 puis 10 secondes), et **Accepter les N invitations** fait une pause d'une seconde et demie entre deux invitations. Si GitHub demande d'attendre plus longtemps, le message dit combien de secondes : réessayez ensuite.
- **Limite d'appels GitHub atteinte pendant un import** : l'import s'arrête au premier dépôt refusé ; les suivants sont marqués « non tenté » (aucun appel gaspillé). Relancez l'import après l'heure indiquée : les dépôts déjà importés sont ignorés.

### Limite de 5 000 appels GitHub par heure

Chaque jeton GitHub a droit à 5 000 appels par heure. Pour la ménager :

- **toutes** les lectures sont conditionnelles (ETag) : une réponse qui n'a pas changé revient en 304, qui ne compte pas. L'appli garde les dernières réponses (6 000 au plus, 24 Mo compressés au plus par jeton) et les enregistre dans `DATA_DIR/github-cache.bin` (toutes les 15 minutes et à l'arrêt) : après un redémarrage, elles servent encore. Ce fichier peut être supprimé sans risque (appli arrêtée) ;
- pendant que Claude travaille, la fin automatique ne lit que sa dernière exécution (1 appel) au lieu de tout l'état du dépôt ;
- les pull requests de **Dependabot** à fusionner sont trouvées avec la **recherche GitHub** (une requête par compte propriétaire, quota à part de 30 par minute) : seuls les dépôts qui en ont sont lus, au lieu de tous les dépôts toutes les 5 minutes. Si la recherche échoue, tous les dépôts sont lus comme avant ;
- **Mes intégrations** ne cherche le travail de Claude (pull request, branche) que là où il peut y en avoir : Claude sur le dépôt, et une demande en cours ou une première version pas encore publiée. Ailleurs, 1 lecture (le manifeste) au lieu de 3 à 6 ;
- **Mes intégrations** et **Importer** lisent les manifestes **ensemble** : 1 appel GraphQL pour 20 à 40 dépôts (quota GraphQL, à part), au lieu d'un appel par dépôt. Mes intégrations y lit aussi la présence de `claude.yml` : un dépôt où Claude est ajouté (ou retiré) après son import est mis à jour, avec son issue de suivi. Si GraphQL échoue, lecture dépôt par dépôt comme avant ;
- le suivi **« Issues et pull requests »** demande à la recherche GitHub quels dépôts ont une nouvelle issue ou pull request (2 requêtes par compte propriétaire, toutes les 30 minutes) et ne lit que ceux-là. La date du dernier contrôle est gardée avec chaque intégration : un redémarrage ne relit pas tout. Dépôt jamais contrôlé, contrôle de plus de 7 jours ou recherche en échec : le dépôt est lu ;
- une même lecture demandée deux fois au même moment (deux boucles, deux pages) n'est envoyée qu'une fois ; la fin automatique ne relit pas les exécutions de Claude qu'elle vient de lire ;
- un dépôt **sans Claude** (pas de `claude.yml`) n'est plus interrogé sur les exécutions de Claude : GitHub répondait 404, compté à chaque fois ;
- les **404** de quelques lectures répétées (exécutions de Claude sans `claude.yml`, manifeste absent, dépôt supprimé) sont retenus 10 minutes : GitHub les compte à chaque fois. **Actualiser** dans Mes intégrations, ou une écriture de l'appli sur le dépôt, les fait redemander ;
- les étapes (jobs) d'une exécution **en cours** sont relues une fois par minute au plus (elles changent sans arrêt, donc chaque lecture compte) ; l'état de l'exécution, lui, reste lu toutes les 20 secondes ;
- la liste des pull requests est demandée à la même adresse par le suivi, Mes intégrations et « Terminer » : une seule réponse gardée ;
- **import** : le manifeste et `claude.yml` de tout le lot sont lus en 1 appel GraphQL (2 appels de moins par dépôt) ;
- **limite secondaire** de GitHub (trop d'actions rapprochées) : une attente courte (15 secondes au plus) est faite par l'appli, puis l'appel est renvoyé ; une attente plus longue est dite (« réessayez dans N s »), et aucun appel ne part avec ce jeton avant la fin, comme GitHub le demande ;
- **Réglages** affiche aussi les quotas **GraphQL** et **recherche** restants ;
- les étapes d'une exécution terminée (jobs) et le journal d'une exécution de Claude arrêtée sont lus une seule fois ;
- le compte GitHub du jeton est lu une seule fois (relu quand le jeton change) ;
- la fin automatique ne relit une intégration publiée avec une demande à Claude en cours que toutes les 10 minutes, comme le suivi après « Terminer » ;
- les étapes de **lancement** et de **publication** utilisent le client GitHub de la personne : leurs lectures profitent des réponses gardées (304 gratuits) par les boucles et les pages, et gardées sur disque ;
- pendant une **publication**, l'attente des workflows (contrôle du store, release) relit GitHub toutes les 10 secondes la première minute, puis toutes les 30 secondes, puis toutes les minutes après 5 minutes (`PUBLISH_POLL_SECONDS` règle la base) : un build Docker de 15 minutes coûte environ 25 appels au lieu de 90 ;
- sous 500 appels restants, les boucles automatiques attendent la remise à zéro : les clics passent d'abord.

**Toujours sous les yeux** : le menu de gauche montre une jauge **API GitHub** (appels REST restants, vert, orange sous 20 %, rouge sous 500) ; sur téléphone, une pastille en haut à droite. Un clic ouvre un panneau avec les trois quotas (REST, GraphQL, recherche), l'heure de remise à zéro et les plus gros consommateurs de l'heure, et un lien vers **Réglages**. Sous 500 appels, une ligne s'ajoute aussi dans **À faire**. Relu toutes les minutes, sans appel à GitHub (l'appli connaît les quotas par les réponses de GitHub).

**Qui consomme ?** **Réglages** affiche **Appels GitHub (dernière heure)**, dans un tableau par origine (lancements, publications, fin automatique, Mes intégrations, import, clics et divers…), pour votre jeton : les appels comptés et, à côté, les réponses 304 gratuites. Les journaux donnent le même total une fois par heure, tous jetons confondus (« Appels GitHub de la dernière heure : … »).

---

### Abonnements Claude : limite atteinte, reprise

Le panneau des quotas (jauge **API GitHub** du menu) a aussi un bloc **Abonnements Claude**, un par jeton utilisé (le vôtre, ceux des autres) :

- **Limite atteinte** ou **Pas de limite vue** ;
- l'heure de **reprise** quand Claude l'a donnée, et les intégrations qui attendent (relancées toutes seules ensuite) ;
- le nombre d'intégrations **en cours**, de demandes **en file**, et de dépôts sur cet abonnement.

Quand une limite est atteinte, **À faire** (dans **Mes intégrations**) le dit aussi, avec l'heure de reprise.

C'est ce que l'appli a déjà vu dans les exécutions de Claude (fin automatique, demandes à Claude) : aucun appel en plus, ni à GitHub ni à Claude. Le **pourcentage utilisé** (limite de 5 heures, limite de la semaine) n'est pas affiché : un jeton `claude setup-token` ne permet pas de le lire.

## Dépôt de référence (CI et options du dépôt)

Par défaut, un nouveau dépôt reprend la CI du modèle officiel et les options de `config/repo-settings.json`. Pour partir plutôt d'un dépôt existant (une intégration déjà publiée par exemple), indiquez-le dans **Réglages → Dépôt de référence**, sous la forme `propriétaire/dépôt` (un lien GitHub est aussi accepté). La valeur peut être changée à chaque lancement (formulaire de lancement, partie avancée ; laisser vide = sans référence).

Ce qui est copié depuis le dépôt de référence :

| Quoi | Détail |
| --- | --- |
| CI | tous les fichiers `.github/workflows/*.yml` (ils remplacent ceux du modèle qui ont le même nom), les scripts `.github/scripts/*` qu'ils lancent, et `.github/dependabot.yml` |
| Options du dépôt | issues, wiki, boutons de fusion (squash, merge, rebase), auto-merge, suppression des branches, détection des secrets |
| Sécurité | alertes Dependabot, correctifs automatiques, signalement privé |
| Actions | permissions du jeton des workflows, approbation des PR |
| Étiquettes | toutes celles du dépôt de référence |

Ce qui ne change pas :

- `claude.yml` et `store-check.yml` sont toujours écrits par l'appli ;
- `workflow_dispatch:` est ajouté à `ci.yml` (l'appli lance la CI) ;
- « Allow GitHub Actions to create and approve pull requests » reste activé quand Claude est utilisé, même si le dépôt de référence l'a coupé : sinon Claude ne peut pas ouvrir ses pull requests. Pour les dépôts déjà lancés : **Réglages → Claude → Appliquer aux dépôts déjà lancés** ;
- les topics, le type de release et les réglages de Claude restent ceux de `config/repo-settings.json` (les topics sont propres à chaque intégration).

Droits du jeton GitHub : il doit pouvoir **lire** le dépôt de référence (Contents et Metadata en lecture). Pour copier aussi les options, la sécurité et les permissions des Actions, il faut en plus **Administration** en lecture sur ce dépôt. Ce qui n'est pas lisible reprend la valeur de `config/repo-settings.json`, et le journal du lancement l'indique. Le dépôt est vérifié à l'enregistrement et au lancement.

---

## Jeton Claude (abonnement Pro, Max, Team ou Enterprise)

Claude peut écrire le code de l'intégration directement dans le dépôt, via GitHub Actions. L'appli utilise **uniquement un abonnement Claude** (Pro, Max, Team ou Enterprise), jamais une clé d'API payante.

Chaque intégration est construite sur le **SDK officiel des intégrations externes Gladys**, [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (le dépôt part du modèle officiel, qui l'utilise). Le `CLAUDE.md` et l'issue créés par l'appli demandent à Claude de :

- tout faire passer par le SDK (jamais d'appel direct à l'API ou à la WebSocket de Gladys) ;
- passer le SDK à sa dernière version avant de coder ;
- suivre le README du SDK (livré dans `node_modules`) et ses types ;
- utiliser les constantes du SDK (catégories, types, unités) et son faux Gladys pour les tests ;
- retirer le code d'exemple du modèle qui ne sert pas à l'intégration.

**Le plus simple : depuis l'appli, sans ordinateur** (page **Mon compte → Claude**, bouton **Générer le jeton ici**) :

1. Le serveur télécharge Claude Code (environ 400 Mo, une minute environ) dans `/data/claude-setup`.
2. L'appli lance la commande officielle `claude setup-token` et affiche un lien de connexion, avec un QR code.
3. Ouvrez le lien sur n'importe quel appareil (un téléphone par exemple) et connectez-vous à votre compte Claude.
4. Claude affiche un code : collez-le dans l'appli et cliquez sur **Valider**.
5. Le jeton est enregistré, et **Claude Code est supprimé du serveur**.

Le dossier téléchargé est aussi supprimé si vous annulez, en cas d'erreur, après 10 minutes sans réponse, et au redémarrage de l'appli. Une seule génération à la fois. La commande ne reçoit aucun réglage de l'appli (ni le jeton GitHub, ni les mots de passe). Le serveur doit pouvoir joindre le registre npm et claude.ai.

Bon à savoir : l'appli lit l'écran de la commande officielle. Si une mise à jour de Claude Code change cet affichage, la génération peut échouer : l'appli propose alors la méthode manuelle.

**Méthode manuelle** (sur un ordinateur ou un serveur Linux) :

```bash
claude setup-token
```

ou, sans rien installer :

```bash
docker run --rm -it node:22 npx -y @anthropic-ai/claude-code@latest setup-token
```

Connectez-vous avec votre compte Claude (sur un serveur, appuyez sur `c` pour copier le lien et ouvrez-le sur un autre appareil). Le jeton s'affiche à la fin : collez-le dans **Mon compte → Claude**. Il est gardé dans `/data` et n'est **jamais réaffiché**.

Chaque personne met son propre jeton dans **Mon compte → Claude** : ses lancements utilisent **son** abonnement (sur l'offre Team, son siège).

**Pas de jeton Claude commun.** Les [conditions d'Anthropic](https://code.claude.com/docs/en/legal-and-compliance) ne permettent pas de partager un abonnement Claude entre plusieurs personnes. Depuis la version 0.32 :

- sans jeton personnel, Claude ne travaille pas sur vos lancements (la case Claude est décochée) ;
- un jeton commun enregistré par une version précédente est **supprimé au démarrage** (noté dans le journal d'audit), et **Réglages** n'en accepte plus ;
- les dépôts qui ont reçu cet ancien jeton le gardent comme secret GitHub : le panneau des quotas les liste sous **Ancien jeton commun**. **Jeton Claude** dans **Mes intégrations** le remplace par le vôtre. Pensez aussi à révoquer l'ancien jeton côté Claude ;
- comptes désactivés (`NO_PASSWORD=true`) : l'appli n'a qu'une personne, son jeton Claude se règle dans **Réglages**.

**Tester le jeton** : une fois le jeton enregistré, le bouton **Tester le jeton Claude** (dans **Mon compte → Claude** ; dans **Réglages** quand les comptes sont désactivés) vérifie qu'il marche, comme le feront les lancements :

1. le serveur télécharge Claude Code dans `/data/claude-check` (environ 1 minute) ;
2. il lance la commande officielle `claude -p "Réponds seulement : OK"` avec le jeton ;
3. l'appli affiche le résultat (« Le jeton fonctionne », ou la raison du refus : jeton invalide, expiré, limite atteinte…), puis **supprime Claude Code du serveur**.

Le test utilise un tout petit peu de l'abonnement. Un seul test à la fois, et jamais pendant une génération de jeton. La commande ne reçoit que le jeton à tester (ni le jeton GitHub, ni les mots de passe).

À chaque lancement, l'appli enregistre le jeton de la personne qui lance comme secret `CLAUDE_CODE_OAUTH_TOKEN` dans le nouveau dépôt (chiffré avec la clé publique du dépôt). Le workflow `claude.yml` (`anthropics/claude-code-action@v1`) l'utilise. Sans jeton, les étapes liées à Claude sont simplement sautées. Changer de jeton ne modifie pas les dépôts déjà lancés : pour eux, **Jeton Claude** dans **Mes intégrations** (voir plus bas).

Bon à savoir :

- l'usage de Claude dans GitHub Actions compte sur l'abonnement, comme votre usage normal ;
- les conditions d'Anthropic prévoient ce jeton pour un usage ordinaire de Claude Code par son titulaire : chacun son jeton, pour ses propres dépôts ;
- au bout d'un an, générez un nouveau jeton (bouton **Générer le jeton ici** ou commande).

Pour ménager les limites de l'abonnement, chaque exécution de Claude est limitée à **100 tours** par défaut (Réglages → Claude, ou `config/repo-settings.json`, clé `claude.max_turns`). Ces réglages (tours, modèle, effort) s'appliquent aux dépôts lancés ensuite ; le bouton **Appliquer aux dépôts déjà lancés** (Réglages → Claude, administrateurs) les écrit aussi dans le `claude.yml` de chaque dépôt existant, avec un commit par dépôt (un `claude.yml` modifié à la main sans `--max-turns` est laissé tel quel).

**Modèle et effort** (Réglages → Claude) : par défaut, Claude Code prend le modèle et l'effort par défaut de l'abonnement. Vous pouvez choisir un modèle (`fable`, `opus`, `sonnet`, `haiku`, ou un nom complet `claude-…`) et un effort (`low`, `medium`, `high`, `xhigh`, `max`). Ils sont inscrits dans le `claude.yml` des dépôts lancés ensuite (options `--model` et `--effort` de Claude Code) ; les dépôts déjà lancés gardent les leurs. Un modèle léger et un effort faible ménagent les limites de l'abonnement, utile avec les lots. **Tester le jeton Claude** utilise le modèle choisi : un modèle absent de l'abonnement est donc signalé tout de suite.

---

## Lancer plusieurs intégrations d'un coup (lots)

Sur le **tableau de bord**, chaque idée « Libre » a une case **Lot**. Cochez de 2 à 10 idées : une barre apparaît au-dessus des colonnes, et reste en haut de l'écran quand on fait défiler, avec le bouton **Lancer le lot**.

- Tout est vérifié avant de commencer (idées encore libres, noms de dépôts) : si une idée pose problème, rien n'est créé.
- Les lancements se font **l'un après l'autre** (pour ménager les limites de GitHub), chacun avec les mêmes étapes qu'un lancement normal.
- **Avant de lancer**, chaque idée est vérifiée comme un lancement seul. Si l'une a quelque chose à voir (nom déjà pris, **intégration proche** de même marque ou même sigle, message du forum qui la cite), une fenêtre liste les idées avec ce qui a été trouvé : celles-là sont décochées, on coche celles à lancer quand même.
- **Avant les lancements**, un seul message « Je prends : » avec la liste est posté dans le sujet du forum (case cochée par défaut en mode automatique, compte du forum connecté). Les noms sont vérifiés d'abord : si l'un est déjà pris, rien n'est lancé ni annoncé. Sans compte du forum, le message attend dans **Mes intégrations**, prêt à poster.
- La case **Confier à Claude** peut être décochée : avec Claude, les dépôts sont développés en même temps, ce qui consomme vite les limites de l'abonnement.
- La page du lot montre l'avancement ; les lots récents sont listés en haut de **Mes intégrations**, sous **À faire** (bloc **Lots récents**, replié : un clic l'ouvre, et le navigateur s'en souvient). Si l'appli redémarre pendant un lot, il reprend avec les lancements pas encore commencés.
- **Actualiser** (en haut de la page du lot) relit le lot : une fois les lancements terminés, la page ne se relit plus toute seule, alors que les publications continuent.
- Après les lancements, la page du lot suit les **publications** (« 4 / 5 publiées », ce qui reste, **Claude arrêté** s'il le faut) et le **message de sortie** sur le forum : un seul pour tout le lot, quand la dernière est publiée. Dans **Lots récents**, le badge dit « 4 / 5 publiées » tant que tout n'est pas sorti, puis « Tout publié ».
- **Démarrer à** (dans la barre du lot) : laissez vide pour lancer tout de suite, ou choisissez une heure (7 jours à l'avance au plus) : la nuit, ou juste après la remise à zéro de l'abonnement Claude. Tout est vérifié et enregistré tout de suite (et le « Je prends : » posté) ; **rien n'est créé sur GitHub** avant l'heure. Le lot démarre ensuite tout seul, même page fermée, et même si l'appli a redémarré entre-temps (une heure passée pendant l'arrêt : il démarre au redémarrage). Sa page montre **Lancer maintenant** et **Annuler le lot** (ses lancements sont oubliés ; un « Je prends : » déjà posté reste à modifier à la main). Dans **Lots récents**, le badge dit « Programmé : … ».

---

## Suivre le développement en direct

**Actualiser** (en haut de la page de suivi) relit l'intégration et rouvre le suivi en direct. Si la connexion en direct est perdue pour de bon, la notification propose le même bouton : pas besoin de recharger la page (pratique dans l'appli installée, qui n'a pas de bouton de rechargement).

L'onglet **Développement** d'une intégration montre ce qui se passe dans le dépôt :

- **le plan de Claude** : son commentaire de suivi dans l'issue, avec ses cases à cocher en check-list et une barre d'avancement ;
- **l'exécution de Claude** (workflow `claude.yml`) : état, durée, étapes et lien vers la page de l'exécution ;
- **les commits** de la branche de Claude et les fichiers modifiés (+/−) ;
- **la pull request** : état, résultat de la CI et lien vers le diff. Le bouton **Ouvrir la PR** la crée avec votre jeton ;
- **le fil d'activité** : démarrages, commits, résultats de la CI, messages envoyés.

Les problèmes sont affichés en haut, avec un bouton **Relancer Claude** :

- **limite d'abonnement atteinte** (lue dans le journal de l'exécution), avec l'heure de fin de la limite quand elle est connue (sinon, l'appli réessaie 5 heures après l'arrêt) ;
- **tests en échec** dans la CI, avec le job et l'étape en cause. « Relancer Claude » lui envoie alors le lien de la CI et lui demande de corriger (sur la pull request ouverte s'il y en a une, sinon sur l'issue).

Le champ **Écrire à Claude** poste un commentaire « @claude … » dans l'issue, avec des boutons rapides : « Explique ce que tu fais », « Ajoute des tests », « Fais plus simple », « Arrête-toi là et ouvre la PR ».

Bon à savoir :

- GitHub est relu **toutes les 20 secondes, seulement quand la page est ouverte et visible** (`DEV_POLL_SECONDS`) : un onglet en arrière-plan ou une fenêtre réduite ne coûte rien, la page se remet à jour quand on y revient. Quand rien ne bouge (ni Claude ni la CI en cours), la relecture ralentit : toutes les minutes après 3 minutes sans changement, toutes les 5 minutes après 15 minutes ; une action depuis la page (message, relance, pull request) ou sa réouverture remet 20 secondes. Il n'y a pas de webhook : rien à ouvrir sur Internet. Les relectures sans changement ne comptent pas dans la limite d'appels GitHub (réponses 304) ;
- les commits poussés par Claude (avec le jeton du workflow) ne déclenchent pas la CI tout seuls : l'appli lance la CI (`ci.yml`) sur chaque nouveau commit de la branche de Claude.

### Mes intégrations : déclencheurs, widgets, langues

La page **Mes intégrations** montre :

- des **compteurs cliquables** (en développement, publiées, en erreur, sans déclencheurs ou widgets) qui filtrent la liste ;
- une **recherche** (nom, dépôt, personne), un filtre par état et un **tri** (plus récentes, nom, état, dernière sortie), retenu dans ce navigateur ;
- pour chaque dépôt, ce que contient son manifeste : **déclencheurs** (`scene_triggers`), **actions de scène** (`scene_actions`), **widgets** (`widgets`), textes traduits en **allemand et espagnol**, `transports` (local / cloud) et `countries`. Les exemples du modèle ne comptent pas. Si Claude a une pull request ouverte, c'est son manifeste qui est lu ;
- les liens **Suivi** et **Dépôt**.
- un bouton **Retirer** sur chaque ligne (un doublon, un dépôt à ne plus suivre ici) : l'intégration quitte la liste, **rien n'est changé sur GitHub**. L'appli ne la suit plus (Claude, publication, issues et PR). Le dépôt reste proposé par **Importer**, mais **décoché** et marqué « Retiré » : il ne revient pas par erreur avec « Tout importer ». Le cocher et l'importer le reprend ;
- **Dépôt supprimé** quand GitHub ne trouve plus le dépôt (404) : le même bouton le retire de la liste.
- avec des centaines de dépôts, la lecture se fait **en arrière-plan** : la page montre tout de suite ce qui est connu, puis se complète (« lecture des dépôts sur GitHub : 340 / 1131 » en haut), vos dépôts d'abord. La lecture avance par paquets de 20 dépôts (1 appel GraphQL pour leurs manifestes, puis le reste) : les lignes se remplissent au fur et à mesure. Les derniers résultats sont **gardés sur disque** (`features-cache.json` dans `/data`, enregistré toutes les 30 secondes pendant la lecture) : après un redémarrage ou une mise à jour, la liste s'affiche aussitôt, puis se met à jour. Les journaux du serveur disent où en est une longue lecture (« Mes intégrations : 340 / 1131 dépôts lus »).
- **Claude arrêté** quand la fin automatique a vu Claude s'arrêter sur une erreur, son exécution annulée à la main, ou après 3 relances sans finir : il n'avance plus tout seul. Le bouton **Relancer Claude** de la ligne lui demande de reprendre ; l'onglet **Claude arrêté** et une ligne de **À faire** les regroupent (sans appel GitHub de plus : c'est le dernier passage de la fin automatique).

**Intégrations proches** : la vérification du nom (lancement, lot) cherche aussi une intégration déjà faite ou en cours **de même marque ou de même sigle**, sous un autre nom (« DSMR Reader » / « DSMR Smart Meter », « Engie France » / « ENGIE Belgium ») : un mot rare dans le tracker et le store, pas un mot courant (« google », « météo », « smart »…). Ce n'est pas un blocage : un avertissement à vérifier avant de lancer.

**Branches ouvertes** : dans **À faire**, « N branches à trier » ouvre la liste des branches de chaque dépôt (sauf la branche principale), avec leur état :

- **sans pull request** (ou pull request fermée sans fusion) : du travail jamais proposé, souvent de Claude. **Ouvrir la PR** le propose sur la branche principale ; **Supprimer** le jette (l'appli prévient que ses commits ne seront plus sur aucune branche) ;
- **déjà fusionnée** (et rien poussé depuis) ou **rien de plus que la branche principale** : **Supprimer** ne perd rien ;
- **pull request ouverte** : montrée pour mémoire, jamais supprimée d'ici.

**Par lot** : **Supprimer les N sans risque** (dans **À faire**) supprime d'un coup les branches déjà fusionnées ou sans rien de plus que la branche principale. Dans la liste, chaque branche a une case : **Cocher les N sans risque**, puis **Supprimer la sélection** (on peut aussi cocher des branches avec du travail : la confirmation prévient qu'il sera perdu). Juste avant, l'appli relit les branches : une branche dont la pull request est ouverte n'est jamais supprimée, et en « sans risque », une branche qui a reçu du travail entre-temps est gardée. La suppression se fait **sur le serveur, en arrière-plan**, une branche après l'autre (GitHub n'aime pas les rafales) : **À faire** montre l'avancement (« Suppression des branches : 12 / 45 », avec une barre), et les pauses que GitHub demande parfois (« reprise dans 40 s ») sont attendues au lieu de tout arrêter. On peut quitter la page : en revenant, l'avancement est là ; à la fin, le résultat (supprimées, gardées et pourquoi).

Les intégrations en **premier développement** (lancées ici, pas encore publiées) ne sont pas comptées ni listées : leurs branches sont le travail en cours de Claude. Elles apparaissent une fois l'intégration publiée.

**Actions GitHub en retard** : dans **À faire**, « N dépôts avec des actions GitHub en retard » compare les `uses: …@v4` des workflows de chaque intégration publiée ou importée (`ci.yml`, `release.yml`, `store-check.yml`, `claude.yml`) à ceux du **dépôt de référence** (Réglages), sinon du modèle officiel, que Dependabot tient à jour. **Ouvrir la PR** (ou **Ouvrir les N PR**) crée dans le dépôt la branche `studio/actions-a-jour`, où seules les versions changent, et sa pull request : la branche principale n'est pas touchée, et la CI de la pull request dit si les nouvelles versions conviennent. C'est l'appli qui le fait, pas Claude : le jeton des Actions n'a pas le droit de modifier les workflows. Seules les versions en `v…` sont comparées (jamais baissées) ; une version figée par un commit est laissée telle quelle. Si la branche existe encore sans pull request ouverte, elle est refaite, sauf si quelqu'un d'autre y a ajouté des commits. Lu avec GraphQL (1 appel pour 20 dépôts), gardé 30 minutes.

La branche principale ne se supprime jamais. Les branches sont lues **ensemble** avec GraphQL (1 appel pour 20 dépôts, quota GraphQL à part), 30 par dépôt au plus, gardées 30 minutes (**Actualiser** relit tout). Avec des centaines de dépôts, la lecture se fait en arrière-plan (« lecture des branches sur GitHub : 340 / 1131 » dans **À faire**) ; les dernières branches lues sont gardées sur disque (`branches-cache.json` dans `/data`) : après un redémarrage, elles s'affichent aussitôt. Ensuite, un dépôt n'est **relu que s'il a reçu une poussée** depuis la dernière lecture (sa date est demandée à GitHub : 1 appel GraphQL léger pour 50 dépôts) ; une relecture complète reste faite une fois par jour. Pareil pour **Mes intégrations**. Chaque suppression est notée dans le journal d'audit.

Avant la version 0.13, les règles données à Claude lui faisaient retirer les scènes et widgets d'exemple, sans en écrire d'autres, et ne parlaient ni de `transports`, ni de `countries`, ni des langues `de` / `es` du manifeste. Pour ces dépôts, le bouton **Demander à Claude** (ou **Demander à Claude pour les N**) :

1. ajoute les nouvelles règles dans `CLAUDE.md` du dépôt ;
2. écrit à Claude dans l'issue de suivi, en listant ce qui manque (et lui demande de vérifier `transports` et `countries`).

**À compléter** ne compte que les intégrations **publiées** ou **importées**. Une intégration lancée ici et pas encore publiée est en premier développement : Claude y ajoute déjà déclencheurs, actions, widgets et langues (c'est dans la checklist de l'issue). L'appli refuse donc une deuxième demande sur elle.

**Intégrations déjà développées** (importées, lancées avant, ou jeton expiré) :

- **Brancher Claude** (sur la ligne, ou **Brancher Claude (N)** dans **À faire**) : pour un dépôt sans `claude.yml`. L'appli ajoute `.github/workflows/claude.yml` (mêmes versions d'actions que la CI du dépôt, tours, modèle et effort des **Réglages**), autorise les Actions à ouvrir des pull requests, enregistre votre jeton Claude comme secret `CLAUDE_CODE_OAUTH_TOKEN` et crée l'issue de suivi. Rien ne démarre : **Demander à Claude** ensuite.
- **Jeton Claude** (sur la ligne, ou en haut de la page pour tous les dépôts affichés qui ont `claude.yml`) : enregistre votre jeton Claude comme secret `CLAUDE_CODE_OAUTH_TOKEN`, à la place de l'actuel. Utile après un jeton expiré, ou pour faire travailler Claude sur votre abonnement.

Le jeton envoyé est le vôtre (**Mon compte** ; **Réglages** quand les comptes sont désactivés). La file « une demande à la fois par abonnement » suit ensuite ce jeton. Les deux actions sont notées dans le journal d'audit ; à la limite de GitHub, le reste n'est pas tenté.

**Suivre les demandes** : dans **À faire**, « N demandes à Claude » résume où elles en sont (en file, envoyées, en PR / CI, à fusionner, à regarder, publiées) ; **Suivre** ouvre la liste : chaque demande avec son étape, sa place dans la file (« 2ᵉ sur 3 » : une demande à la fois par abonnement Claude), la date d'envoi, le lien du message, et **Relancer Claude** quand il s'est arrêté. **Retirer de la file** enlève une demande pas encore envoyée ; **Vider la file** (dans **À faire**) les enlève toutes. Les problèmes en premier ; les demandes publiées restent 3 jours dans la liste. Quand toutes sont terminées, la ligne de **À faire** passe en vert (« 5 demandes à Claude terminées ») et disparaît avec **Vu** (retenu dans ce navigateur). La liste se met à jour toute seule toutes les 30 secondes, sans appel GitHub (c'est ce que la file et la fin automatique ont déjà vu).

Quand sa pull request est fusionnée : **Publier une nouvelle version** sur la page de suivi (automatique pour une intégration pas encore publiée, si la fin automatique est active). Les nouveaux lancements ont déjà ces règles, et un `SECURITY.md` au nom de l'intégration.

### Issues et PR

La page **Issues et PR** (menu de gauche) liste les issues et pull requests **ouvertes** de toutes vos intégrations, vos dépôts comme ceux en collaboration :

- filtres : **Tout**, **Issues**, **Pull requests**, **Sans réponse** (une issue ou PR d'une personne, sans aucun commentaire), recherche (titre, dépôt, auteur, étiquette), dépôts (**les miens** par défaut, en collaboration ou tous), robots (Dependabot…) masqués ou affichés ;
- le menu montre le nombre de sujets **sans réponse** dans les dépôts choisis (les vôtres par défaut) ;
- un clic sur le titre ouvre l'issue ou la PR sur GitHub, un clic sur le nom ouvre la page de suivi de l'intégration ;
- les issues de suivi de l'appli (demandes à Claude) ne sont pas affichées.
- **Demander à Claude** (sur chaque ligne d'un dépôt qui a `claude.yml`, sauf les robots) : poste un commentaire « @claude … » sur l'issue ou la pull request, avec votre jeton GitHub. Pour une issue : Claude répond à l'auteur, et ouvre une pull request s'il retrouve le bug dans le code. Pour une pull request : il la relit et dit ce qui ne va pas, sans la fusionner. Le message précise que le texte du sujet vient d'une personne extérieure (une demande à évaluer, pas des ordres) et interdit de toucher aux workflows et aux secrets. Refusé si Claude travaille déjà sur ce dépôt. La ligne affiche ensuite « Demandé à Claude ».

La liste est lue avec la **recherche GitHub** (deux requêtes par compte propriétaire de dépôts : une pour les issues, une pour les pull requests, car GitHub refuse maintenant une recherche qui mélange les deux), qui a son propre quota (30 appels par minute) : la limite de 5 000 appels par heure n'est pas entamée. Elle est gardée 5 minutes ; **Actualiser** la relit.

### Statistiques

La page **Statistiques** (menu de gauche) est calculée avec ce que l'appli sait déjà (`state.json`), sans appel à GitHub :

- intégrations lancées ici, importées, publiées, en développement ;
- **lancements et publications par mois**, sur 12 mois (graphique, et les chiffres en tableau) ;
- **durée du lancement à la publication** : médiane, moyenne, la plus rapide, la plus lente ;
- **CI verte du premier coup** (part des intégrations publiées sans correction demandée à Claude) et nombre de corrections demandées ;
- **relances de Claude** (arrêts avant la fin : limite de tours ou d'abonnement) ;
- par personne, quand il y a plusieurs comptes.

Les durées, la CI et les relances ne comptent que les intégrations lancées ici. La date de première publication est notée depuis la version 0.35 ; pour les intégrations publiées avant, c'est la date de leur dernière version qui est prise (la page le dit).

### Installer l'appli (PWA)

**Notifications (Web Push)** : dans **Mon compte → Notifications** (ou **Réglages → Alertes** quand les comptes sont désactivés), **Activer sur cet appareil**. Une notification arrive alors sur ce téléphone ou cet ordinateur, même appli fermée :

- les mêmes cas que les [alertes](#supervision-et-alertes) (Claude arrêté, CI encore en échec, publication en échec, jeton qui expire), pour la personne qui a lancé l'intégration et les administrateurs ;
- la **fin d'un lot** de lancements, pour la personne qui l'a lancé (les administrateurs si son compte est supprimé ou désactivé) ;
- **« … est publiée »** à la fin d'une publication ;
- un clic ouvre la page de suivi de l'intégration.

À activer sur chaque appareil (10 par personne au plus), avec **Envoyer un essai** et la liste des appareils. Il faut HTTPS (ou `localhost`) ; sur iPhone et iPad, l'appli doit d'abord être installée sur l'écran d'accueil. Rien à régler côté serveur : la paire de clés (VAPID) est créée au premier usage et gardée dans `state.json`, les messages sont chiffrés pour le navigateur. Le serveur doit pouvoir joindre en HTTPS le service de notification du navigateur (`fcm.googleapis.com` pour Chrome, Edge et Android, `*.push.services.mozilla.com` pour Firefox, `*.push.apple.com` pour Safari, `*.notify.windows.com`) : ce sont les seules adresses acceptées. Pas de mode hors ligne : le service worker (`sw.js`) ne sert qu'aux notifications.

L'appli s'installe comme une application (PWA) : sur Android et sur ordinateur (Chrome, Edge), menu du navigateur → **Installer l'application** ; sur iPhone, Safari → Partager → **Sur l'écran d'accueil**. Fichier : `manifest.webmanifest` ; icônes : `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` et `apple-touch-icon.png` (iPhone), à la racine de l'appli (ou sous `BASE_PATH`). L'installation demande HTTPS (ou `localhost`).

## Publier dans le store

**Fin du développement automatique** (Réglages → Automatisation → **Fin du développement**, vérifié toutes les 5 minutes) :

- **Tout automatique** (par défaut) : si Claude s'arrête avant la fin (limite de tours, « Reached maximum number of turns », limite de l'abonnement, ou durée maximale de l'exécution), l'appli lui demande de reprendre là où il s'est arrêté (après la remise à zéro pour l'abonnement), 3 fois au plus ; elle n'ouvre jamais de pull request pour un travail inachevé. Une exécution annulée à la main n'est pas relancée. Une pull request venue d'un fork n'est jamais prise pour celle de Claude, donc jamais fusionnée toute seule. Quand Claude a fini et poussé sa branche, l'appli ouvre la pull request et lance la CI. Si la CI échoue, elle demande à Claude de corriger (une fois par commit, 3 fois au plus). Si la pull request est en conflit avec la branche principale, elle demande à Claude de régler le conflit (mêmes limites), puis vous alerte s'il reste. Si la CI est verte, elle fusionne la pull request, puis lance la publication ci-dessous et l'annonce de la sortie sur le forum. Les pull requests de **Dependabot** dont les vérifications sont toutes vertes sont aussi fusionnées, sur les dépôts du compte cible (lancés depuis l'appli ou importés de ce compte).
- En « tout automatique », le bouton **Publier** fusionne lui-même la pull request de Claude si sa CI est verte (sinon il dit pourquoi : CI en cours, en échec, ou pas encore lancée). L'onglet **Développement** affiche ce que la fin automatique a fait en dernier et pourquoi elle attend (Claude au travail, CI en cours, corrections demandées, erreur…).
- **Publication automatique** : vous relisez et fusionnez vous-même la pull request ; la publication part dès qu'elle est fusionnée.
- **Manuelle** : le bouton **Publier**.
- **Par intégration** : la page de suivi (onglet **Développement**) permet un autre choix que celui des Réglages, pour un seul dépôt.
- **Intégration importée et jamais publiée** : rien n'y est fusionné ni publié tout seul, quel que soit le réglage, tant que vous n'avez pas donné votre accord : choisissez **Tout automatique** (ou **Publier une fois fusionnée**) sur sa page **Suivi → Développement → Fin du développement de cette intégration**, ou publiez-la vous-même avec **Publier**. Une fois publiée, elle suit **Réglages** comme les autres.
- **Dépôt d'un autre compte** importé « en collaboration » : rien n'y est automatique (ni pull request, ni fusion, ni relance de Claude, ni publication), quel que soit le réglage. Son propriétaire garde la main. Vos clics sur **Terminer** et **Publier** marchent toujours.

Le nom affiché dans Gladys est limité à **30 caractères** (règle du store) : le formulaire le refuse au-delà, et le lancement en un clic le raccourcit (« Navitia (réseaux de transport français) » → « Navitia »).

**Image de couverture** : c'est Claude qui la dessine pendant le développement (`docs/cover.svg`, 800×534, sans logo copié), puis la convertit en `cover.png` avec le script `.github/scripts/cover.mjs` ajouté au dépôt (taille et poids vérifiés : 150 Ko au plus).

La publication (automatique, ou un clic sur **Publier** dans l'écran de suivi, onglet Lancement) enchaîne :

1. **Vérifier que tout est prêt** : aucune pull request ouverte, et du code développé sur la branche principale. Sinon, l'appli refuse : elle ne publie jamais le code de démonstration du modèle.
2. **Contrôle du store** : le workflow `store-check.yml` lance `npx github:GladysAssistant/integration-store . --skip-image-check` sur GitHub. Les erreurs trouvées sont affichées telles quelles.
3. **Release** : le workflow `release.yml` du modèle, en `minor` (réglable dans `config/repo-settings.json`, `publish.release_type`). L'appli suit l'exécution jusqu'au bout (construction de l'image comprise).
4. **Image téléchargeable sans compte** : l'appli vérifie que `ghcr.io/<compte>/<dépôt>:<version>` se télécharge sans identifiant. Si le paquet est privé, elle affiche le lien vers ses réglages : **Danger Zone → Change visibility → Public**, puis **Relancer**.
5. **Topic officiel** : vérifie que `gladys-assistant-integration` est bien là (il est mis dès le lancement ; un ancien `gladys-integration-wip` est retiré). L'indexeur du store peut alors trouver l'intégration.
6. **Indexeur du store** : l'appli lit `rejected.json` et affiche la raison si l'indexeur refuse l'intégration. Si elle n'est pas encore indexée, ou si le store montre encore l'ancienne version, l'étape reste en « attention » : **Relancer** vérifie à nouveau plus tard.
7. **Annonce de la sortie** : en mode automatique, le message « … sont sorties en v1.1.0 » est posté dès la fin de la publication (pour un lot : quand toutes ses intégrations sont publiées, en un seul message). En mode manuel, il est à poster depuis **Mes intégrations**.

Si une étape échoue, corrigez le problème puis cliquez sur **Relancer** sur cette étape : la publication reprend là où elle s'est arrêtée. Une release en échec est relancée sur la même version (« re-run failed jobs ») : jamais deux montées de version pour une seule publication.

Si l'appli redémarre pendant une publication, elle **reprend toute seule** à l'étape coupée (2 fois au plus par publication, et seulement si l'étape a commencé il y a moins de 2 heures), sans demander deux fois la même release. Si la demande est introuvable sur GitHub, l'étape reste en erreur : **Relancer**. Rien ne reprend avec `DRY_RUN`, ni après une restauration.

## Connecter son compte du forum

Sur le forum Gladys, on n'ouvre **pas un sujet par intégration**. Les lancements s'annoncent **par lot**, dans [le sujet des intégrations candidates](https://community.gladysassistant.com/t/integrations-home-assistant-les-plus-populaires-candidates-pour-des-integrations-externes-gladys/10385), avec un message « Je prends : » qui liste les intégrations.

L'appli fait pareil :

- au lancement, l'intégration est mise de côté pour le **prochain lot** ;
- **mode automatique** (par défaut, **Réglages → Forum Gladys → Annonces sur le forum**) : le message « Je prends : » est posté **avant** chaque lancement ou lot, une fois les noms vérifiés, et le message « sorties » à la fin des publications. Si le compte du forum n'est pas connecté (ou si l'envoi échoue), l'étape « Annonce sur le forum » est en avertissement et le message attend dans **Mes intégrations** ;
- le forum n'accepte que **3 réponses consécutives** d'une même personne dans un sujet : s'il refuse pour cette raison, l'appli **ajoute le message à la fin de votre dernière réponse** (comme le forum le demande), si c'est bien le dernier message du sujet ;
- **mode manuel**, ou en secours : dans **Mes intégrations**, le bloc « Annonces sur le forum » prépare le message « Je prends : » avec toutes les intégrations en attente. Vous choisissez lesquelles annoncer, vous relisez et modifiez le texte, puis vous cliquez sur **Poster sur le forum** (avec une confirmation) ;
- avant chaque lancement (et pendant la saisie du nom), l'appli lit ce sujet pour savoir si l'intégration est **déjà prise** :
  - un message qui la réserve (« Je prends X », « Je prends X et Y », « Je prends : » suivi d'une liste, « Je me lance sur X », « J'ai pris X », « Je suis sur X »…) compte comme **pris** : le nom est refusé, avec le lien vers le message ;
  - vos propres « Je prends » (compte du forum connecté) ne vous bloquent pas ;
  - le premier message (la liste des idées) est ignoré, et une simple mention (une question, par exemple) est seulement affichée « à vérifier » ;
  - le sujet est téléchargé au démarrage de l'appli, puis seuls les nouveaux messages sont lus (au plus une fois par minute).

Le lien du sujet est affiché dans **Mon compte → Forum Gladys**. Les administrateurs peuvent le changer dans **Réglages → Forum Gladys** (coller le lien du sujet ou son numéro ; vide = valeur de `config/repo-settings.json`).

Pour poster, l'appli utilise **votre propre compte** du forum, avec une clé personnelle (Discourse « User API Key »). C'est un réglage **personnel** : chaque utilisateur de l'appli connecte son compte, et ses messages « Je prends : » sont postés à son nom. Pas besoin d'une clé d'administrateur :

1. Page **Mon compte → Forum Gladys** (ou **Réglages** si les comptes sont désactivés avec `NO_PASSWORD=true`) : cliquez sur **Connecter mon compte du forum**.
2. Cliquez sur **Ouvrir le forum et autoriser**. Connectez-vous au forum si besoin, puis cliquez sur **Autoriser**.
3. Le forum affiche un code. Copiez-le en entier.
4. Revenez dans l'appli, collez le code et cliquez sur **Valider le code**. L'appli affiche « Connecté en tant que … ».

Bon à savoir :

- la clé donne les droits de lecture et d'écriture sur le forum, avec votre compte. Elle reste dans `/data` et n'est jamais réaffichée ;
- il n'y a pas d'adresse de retour : le code passe par copier-coller, rien n'a besoin d'être joignable depuis Internet ;
- le code est chiffré : seule votre instance peut le lire ;
- **Déconnecter** révoque la clé sur le forum. Vous pouvez aussi la révoquer depuis votre profil du forum (onglet **Applications**) ;
- le numéro du sujet se règle dans `config/repo-settings.json` (`forum.topic_id`) ;
- mise à jour depuis la 0.6 : le compte du forum, qui servait à toute l'appli, est rattaché au premier administrateur.

## Derrière un reverse proxy (exemple Pangolin)

L'appli écoute sur un seul port (`PORT`, 3000 par défaut). Elle gère :

- les en-têtes `X-Forwarded-For`, `X-Forwarded-Proto` et `X-Forwarded-Host` (si `TRUST_PROXY=true`) ;
- un sous-chemin avec `BASE_PATH` (par exemple `https://exemple.fr/gladys-creator/`) ;
- le suivi en direct (SSE) : réponses non mises en tampon (`X-Accel-Buffering: no`, `Cache-Control: no-cache`) et un ping toutes les 25 secondes, pour que le proxy ne coupe pas la connexion.

### Pangolin

1. Dans Pangolin, créez une **ressource HTTP** (par exemple `creator.mondomaine.fr`).
2. Cible : `http://<ip-du-serveur>:3000` (ou `http://external-integration-studio:3000` si Pangolin/Newt est sur le même réseau Docker).
3. Dans `.env` :
   - `ALLOWED_HOSTS=creator.mondomaine.fr` (sinon l'appli refuse ce nom de domaine) ;
   - `TRUST_PROXY=true` ;
   - gardez `BIND_ADDRESS=127.0.0.1` : le port n'est alors joignable que depuis le serveur lui-même (et le réseau Docker), jamais en direct depuis le réseau ;
   - vous pouvez garder les comptes de l'appli (recommandé : passkeys, rôles, journal) **et** l'authentification Pangolin. Ou désactiver les comptes avec `NO_PASSWORD=true` si Pangolin suffit : tout le monde est alors administrateur.
4. Pour servir l'appli dans un sous-chemin plutôt qu'un sous-domaine, réglez `BASE_PATH=/gladys-creator` et utilisez ce même chemin dans Pangolin.

### Nginx (pour info)

```nginx
location /gladys-creator/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;          # suivi en direct (SSE)
    proxy_read_timeout 1h;
}
```

### Sans reverse proxy

Réglez `BIND_ADDRESS=0.0.0.0` pour ouvrir le port au réseau, et laissez `TRUST_PROXY=false`. La page de connexion de l'appli protège l'accès (voir [Comptes](#comptes-double-authentification-et-passkeys)). Attention : en HTTP, le mot de passe et le cookie passent en clair sur le réseau, et les passkeys ne marchent pas. Préférez un reverse proxy en HTTPS.

Pour l'ouvrir via un nom de domaine, ajoutez-le à `ALLOWED_HOSTS`.

---

## Sauvegarder /data

Tout l'état de l'appli tient dans **un seul fichier** : `data/state.json` (comptes et sessions, réglages personnels et communs, intégrations lancées, réservations, jetons saisis dans l'interface, clés du forum, journal).

```bash
# sauvegarde (le fichier est écrit de façon atomique : pas besoin d'arrêter l'appli)
cp data/state.json "sauvegarde-state-$(date +%F).json"
chmod 600 sauvegarde-state-*.json     # il contient des clés : à protéger

# restauration
docker compose stop
cp sauvegarde-state-2026-01-01.json data/state.json
sudo chown 1000:1000 data/state.json
docker compose start
```

Si le jeton GitHub est dans `.env`, sauvegardez aussi ce fichier, en lieu sûr.

**Sauvegarde automatique** : l'appli écrit une copie compressée par jour dans `data/backups/state-AAAA-MM-JJ.json.gz` et garde les 14 dernières (`BACKUP_KEEP`, `0` = désactivée). **Réglages** affiche la date de la dernière.

- Ces copies sont sur le **même disque** que les données : elles protègent d'un fichier abîmé ou d'une fausse manœuvre, pas de la perte du disque. Copiez `data/backups` ailleurs (rsync, restic…) pour cela.
- Elles contiennent les mêmes clés que `state.json` : à protéger de la même façon (fichiers lisibles par l'utilisateur de l'appli seulement).
- **Restaurer depuis l'appli** (**Réglages → Sauvegardes**, administrateurs) : la liste des copies, chacune avec **Restaurer**. Tout l'état revient à cette date (intégrations, réglages, jetons, comptes) ; rien n'est changé sur GitHub. L'état d'avant est d'abord copié (`avant-restauration-AAAA-MM-JJ-HHMMSS.json.gz`, les 3 dernières gardées, dans la même liste) : on peut revenir en arrière. Refusé pendant un lancement, une publication ou un lot, et si la sauvegarde ne contient aucun compte. Rien d'ancien ne repart : les lots programmés sont annulés, la file **Demander à Claude** et les suivis **Terminer** sont vidés. Les sessions des comptes qui existent encore restent ouvertes. Noté dans le journal.
- **Télécharger** (même liste, administrateurs) : la copie telle quelle (`.json.gz`), pour la garder ailleurs. Le mot de passe est redemandé si la connexion date de plus de 10 minutes : le fichier contient tous les jetons et les comptes. Noté dans le journal.
- **Restaurer en ligne de commande** (appli qui ne démarre plus), appli arrêtée :

  ```bash
  docker compose stop
  docker compose run --rm external-integration-studio node src/cli.js backups
  docker compose run --rm external-integration-studio node src/cli.js restore state-2026-01-01.json.gz
  docker compose start
  ```

- À la main : `gunzip -c data/backups/state-2026-01-01.json.gz > data/state.json`, appli arrêtée, puis `chown 1000:1000` comme ci-dessus.

---

## Supervision et alertes

**État de GitHub et de Claude** : le menu de gauche montre une pastille pour chacun (vert : normal, orange : ralenti ou incident, rouge : panne), lue sur leurs pages d'état publiques ([githubstatus.com](https://www.githubstatus.com), [status.claude.com](https://status.claude.com)) toutes les 5 minutes. Seuls les services que l'appli utilise comptent : pour GitHub l'API, Actions, Git, Issues, Pull Requests, Packages et Webhooks ; pour Claude, Claude Code et l'API (un incident sur claude.ai ou Copilot n'est pas affiché). En cas de problème, une ligne s'ajoute dans **À faire**, et la page **Développement** le dit quand Claude s'est arrêté : relancer pendant un incident risque d'échouer encore. Le serveur doit pouvoir joindre ces deux adresses (`GITHUB_STATUS_URL`, `CLAUDE_STATUS_URL` pour les changer) ; sinon la pastille est grise (« état inconnu »).

**Santé** : `GET /healthz` répond `200 {"ok":true}`, sans connexion. Il répond `503` quand `state.json` ne peut plus être enregistré (disque plein, droits) : Docker marque alors le conteneur « unhealthy ».

**Métriques** (format Prometheus) : `GET /metrics`, seulement si `METRICS_TOKEN` est réglé dans `.env` (16 caractères minimum). L'appelant donne le jeton :

```yaml
# prometheus.yml
scrape_configs:
  - job_name: external-integration-studio
    authorization:
      credentials: le-jeton-de-METRICS_TOKEN
    static_configs:
      - targets: ['localhost:3000']
```

| Métrique | Contenu |
| --- | --- |
| `eis_github_quota_remaining{resource,token}` | appels restants : `core` (REST), `graphql`, `search` ; le jeton est une empreinte, jamais le jeton |
| `eis_github_calls_last_hour{source,counted}` | appels REST de la dernière heure par origine ; `counted="no"` = réponses 304 gratuites |
| `eis_loop_runs_total`, `eis_loop_errors_total`, `eis_loop_last_run_timestamp_seconds{loop}` | passes des boucles automatiques (fin automatique, suivi des issues, file « Demander à Claude », sauvegarde) |
| `eis_integrations{kind}` | intégrations : `real`, `simulated`, `published`, `autopilot_error` |
| `eis_state_write_ok`, `eis_backup_ok`, `eis_backup_last_timestamp_seconds` | état enregistré, sauvegarde |
| `eis_alerts_sent_total`, `eis_alerts_failed_total` | alertes envoyées, en échec |
| `eis_push_devices`, `eis_push_sent_total`, `eis_push_failed_total` | appareils abonnés aux notifications, notifications envoyées, en échec |
| `eis_uptime_seconds`, `eis_memory_rss_bytes`, `eis_heap_used_bytes` | processus |

**Alertes** (**Réglages → Alertes**, administrateurs) : un message part hors de l'appli quand quelque chose demande une personne.

- Quand : Claude arrêté sur une erreur ou sur la limite de l'abonnement, CI encore en échec après 3 demandes de correction, conflit de fusion pas réglé, publication en échec, fin d'un lot de lancements (combien ont réussi, lesquels sont en erreur), quota GitHub sous la réserve de 500 appels, sauvegarde en échec, jeton GitHub ou Claude qui expire dans moins de 7 jours.
- Où : un sujet **ntfy** (`https://ntfy.sh/mon-sujet`, ou votre serveur ntfy), ou un **webhook JSON** (Slack, Mattermost, Discord, ou le vôtre : champs `title`, `message`, `link`, `text`, `content`). Un jeton facultatif est envoyé en `Authorization: Bearer`.
- Pas d'e-mail direct (l'appli n'a pas de client SMTP) : ntfy sait transférer vers un e-mail.
- La même alerte part **une fois par jour au plus**, et repart si le problème revient après avoir disparu.
- **Fin des jetons** : pour un jeton GitHub, la date est celle que GitHub donne dans ses réponses (un jeton sans date de fin n'en donne pas) ; pour un jeton Claude, un an après son enregistrement dans l'appli (durée d'un `claude setup-token` ; un jeton enregistré avant la version 0.35 n'a pas de date : enregistrez-le à nouveau pour être prévenu). L'alerte part chaque jour pendant les 7 derniers jours, puis « a expiré ». **Mon compte** et **Réglages** affichent la date, et l'appli le rappelle à la connexion.
- Les mêmes alertes arrivent aussi en **notification** sur les appareils où elles sont activées (voir [Installer l'appli](#installer-lappli-pwa)), même sans adresse d'alerte.
- L'adresse est gardée comme un secret : seul son nom d'hôte est réaffiché. **Envoyer une alerte d'essai** vérifie qu'elle arrive.

---

## Utilisation

1. **Tableau de bord** : choisissez une idée dans la colonne « Libre », puis cliquez sur **Lancer**. Après une confirmation, tout part :
   - le nom, le dépôt et les catégories viennent du tracker ;
   - la description anglaise reprend celle de Home Assistant, les descriptions fr, de et es sont génériques. Claude est chargé d'en écrire de vraies (c'est dans l'issue et dans `CLAUDE.md`) ;
   - le cahier des charges demande de reproduire l'intégration Home Assistant, avec le lien vers sa documentation ;
   - pas de mots-clés par défaut : l'intégration reste compatible avec Gladys 5.1.0.

   **Masquer** (sur chaque idée « Libre ») met de côté une idée que vous ne ferez pas tout de suite (Bluetooth, WebRTC…). Pour en masquer plusieurs d'un coup, tapez une recherche (par ex. `bluetooth`) ou choisissez une catégorie : le bouton **Masquer ces N idées** apparaît en haut. Le bouton **Masquées (N)** les montre à nouveau, chacune avec **Réafficher**. La liste est gardée par compte, sur le serveur : la même sur le téléphone et l'ordinateur.
   **Nouvelle intégration** (en haut du tableau de bord) lance une idée **absente du tracker** : le même formulaire, vide. Vous écrivez le nom, les descriptions (fr, en, de, es), 1 à 3 catégories et le cahier des charges (ce que Claude suivra). Le nom est vérifié comme les autres (store, forum, GitHub), et la suite est la même : dépôt, issue de suivi, « Je prends : » sur le forum, Claude, publication. **Modèle de cahier des charges** (bloc Avancé) remplit le cahier des charges avec un plan à compléter : service en ligne (API cloud), appareil sur le réseau local, MQTT, webhook, calendrier.
2. **Personnaliser…** (lien sous le bouton Lancer) ouvre le formulaire : nom, dépôt et vérification du nom en direct. Le reste (descriptions, catégories, mots-clés, cahier des charges, actions automatiques, simulation) est dans le bloc **Avancé**, replié. Ce que vous tapez est gardé en **brouillon** dans ce navigateur (7 jours, jamais de jeton GitHub ou Claude) jusqu'au lancement ; **Repartir de zéro** l'efface.
   L'action « Activer les alertes et correctifs de sécurité (Dependabot) » est **décochée par défaut** (les correctifs automatiques ouvrent des pull requests Dependabot sur chaque nouveau dépôt) : cochez-la dans le formulaire pour l'appliquer. Le lancement en un clic et les lots ne l'appliquent pas.
3. **Suivi** : les 15 étapes s'affichent en direct, avec leur état (fait, en cours, attention, erreur, à faire). Chaque étape a un journal, et un bouton **Relancer** quand elle est en erreur ou en attention. En simulation, l'étape « Personnaliser » montre le contenu exact des fichiers qui seraient écrits.
4. **Suivi, onglet Développement** : voir [Suivre le développement en direct](#suivre-le-développement-en-direct).
   Le bouton **Publier**, sous les étapes du lancement : voir [Publier dans le store](#publier-dans-le-store).
5. **Mes intégrations** : toutes vos intégrations lancées et leur état, et le message « Je prends : » à poster sur le forum pour celles pas encore annoncées. Une simulation peut être oubliée, une intégration **retirée** de la liste (voir plus haut).
6. **Réglages communs** (pour toute l'appli, modifiables par les administrateurs) : jeton GitHub, compte GitHub cible, dépôt de référence, topics en plus, collaborateurs invités et leur droit, suivi des dépôts (Watch), nombre de tours de Claude, sujet du forum. L'appli demande avant de quitter la page avec des modifications non enregistrées.

   - **Topic** : chaque nouveau dépôt reçoit le topic `gladys-assistant-integration` dès le lancement (réglable dans `config/repo-settings.json`, `topics.launch`).
   - **Collaborateurs** : par défaut `guim31`, `cicoub13`, `William-De71` et `LM1LC3N7` reçoivent une invitation sur chaque nouveau dépôt, avec le droit « Écriture ». Le droit choisi ne compte que pour un dépôt d'organisation (sur un compte personnel, GitHub donne toujours l'écriture). Le compte propriétaire n'est jamais invité.
   - **Suivi (Watch)** : ne s'applique qu'avec un **jeton classique** (`ghp_…`) ; avec un jeton fine-grained, GitHub ne permet pas de régler le suivi d'un dépôt (l'étape est sautée, voir le rappel ci-dessous). Le choix « Personnalisé » de GitHub (Issues, Pull requests, Releases, Alertes de sécurité) n'existe pas dans son API (ni REST, ni GraphQL). Le mode par défaut, **« Issues et pull requests »**, s'en approche : le dépôt est en « participation et @mentions », et le compte du jeton GitHub est abonné à chaque nouvelle issue et pull request (vérifié toutes les 30 minutes en arrière-plan), y compris les pull requests de correctifs de sécurité de Dependabot. Les releases ne sont pas suivies, ni les alertes de sécurité sans correctif. Autres choix : toute l'activité, participation seulement, ignorer.
   - **Rappel « Security alerts »** : comme GitHub ne permet pas de cocher « Security alerts » automatiquement, **Mes intégrations** liste chaque nouveau dépôt (lancements réels) avec un lien direct : **Watch → Custom → Security alerts → Apply**, puis **Fait**. Le bouton **Tout marquer comme fait** vide la liste d'un coup. La page d'un lot terminé le rappelle aussi.
7. **Mon compte** (réglages personnels) : mot de passe, double authentification, jeton Claude personnel, compte du forum, sessions. Voir [Comptes](#comptes-double-authentification-et-passkeys).
8. **Utilisateurs** (administrateurs) : comptes, rôles, journal.

Les clés et jetons ne sont jamais réaffichés.

### Langue de l'interface (français / anglais)

L'interface existe en **français** et en **anglais**.

- Par défaut : la langue du navigateur (français si le navigateur est en français, sinon anglais).
- Le bouton **EN** / **FR** (en bas du menu sur ordinateur, en haut à droite sur la page de connexion) ou **Réglages → Affichage** (sur téléphone aussi) change de langue. Le choix est gardé dans ce navigateur.
- Les messages du serveur (erreurs, étapes du lancement, journaux, notes, résultats) sont traduits à l'affichage, y compris ceux déjà enregistrés. Les notifications push arrivent dans la langue de la page au moment où elles ont été activées sur l'appareil.
- **Réglages → Nouveaux dépôts → Langue des textes publiés sur GitHub** (français par défaut) : README, CLAUDE.md, issue de suivi, pull requests, commits et messages à Claude. La documentation garde ses 4 langues (`docs/fr.md`, `en.md`, `de.md`, `es.md`). Un dépôt lancé dans une langue reste reconnu si on change de langue ensuite.
- **Réglages → Alertes → Langue des journaux et des alertes** (français par défaut) : journaux du serveur (`docker compose logs`) et alertes envoyées hors de l'appli. Les toutes premières lignes du démarrage restent en français (écrites avant la lecture des réglages).
- Les annonces du forum restent **toujours en français** : le tracker de la communauté repère les réservations grâce à « Je prends ».

### Thème clair ou sombre

- Par défaut : celui de l'appareil.
- Le bouton **lune** / **soleil** (en bas du menu sur ordinateur, en haut à droite sur téléphone et sur la page de connexion) passe de l'un à l'autre. Le choix est gardé dans ce navigateur.
- **Réglages → Affichage → Comme l'appareil** : revenir au choix de l'appareil.

## Mode simulation

Avec `DRY_RUN=true`, toutes les étapes du lancement se déroulent et sont journalisées, mais **rien n'est créé** : ni sur GitHub, ni sur le forum. Les lectures (vérification du nom, sources) restent réelles. Pratique pour découvrir l'appli sans risque. Les vrais lancements déjà présents ne peuvent pas être relancés dans ce mode, et les vrais lots programmés attendent sa fin.

---

## D'où viennent les données

- **Source principale** : le [tracker communautaire](https://william-de71.github.io/gladys-integrations-tracker/), mis à jour toutes les 30 minutes. Ses statuts sont repris tels quels :
  - **Existe** : Publiée (store), Native Gladys, Topic store posé pas encore indexée, Hors store inactive, Archivée/dépréciée ;
  - **En cours** : En cours (dépôt GitHub), Annoncée sur le forum, et les intégrations lancées depuis votre instance (en attendant la prochaine mise à jour du tracker) ;
  - **Libre** : Libre.
  
  Un statut inconnu est rangé dans « Existe » (avec un badge), pour ne jamais proposer de lancer quelque chose de douteux. Une idée « Libre » dont le nom correspond à une intégration déjà connue n'est pas proposée non plus.
- Les colonnes des CSV sont repérées par leur **nom**, pas leur position. Si une colonne indispensable disparaît, l'appli affiche une erreur claire.
- **Au moment du lancement**, le nom est revérifié (le tracker peut avoir 30 minutes de retard) : catalogue du store, forum, et GitHub. Le tracker et le store sont alors relus s'ils datent de plus d'**une minute** (et non de 15, comme pour le tableau de bord) : lancement en un clic, vérification et création d'un lot, message « Je prends » et étape « nom » du lancement. Si la relecture échoue, la dernière copie est utilisée.

---

## Développement et tests

```bash
npm test          # node:test, avec un faux GitHub, un faux forum et un faux tracker : aucun appel réseau réel
npm run dev       # mode simulation, données dans ./data, redémarre à chaque modification
```

**Essai sur le vrai GitHub** (à la main, en lecture seule : rien n'est créé ni modifié) :

```bash
GITHUB_TOKEN=github_pat_… npm run real-check -- mon-compte/gladys-mon-integration
```

Il vérifie ce que les tests ne voient que sur un faux GitHub : lecture inchangée en 304 non comptée, lecture groupée GraphQL identique à la lecture simple, quotas GraphQL et recherche lus, recherches. Il compare aussi, pour les pull requests Dependabot ouvertes, le filtre `status:success` de la recherche avec les contrôles lus un par un : s'ils disent la même chose, la fusion automatique pourra s'en servir.

**Traductions** : dans `public/`, chaque texte affiché passe par `t('Texte en français')` (voir `public/i18n.js`). Côté serveur, les textes montrés dans l'appli passent par `msg('Dépôt {repo} créé', { repo })` (voir `src/i18n.js`) : ils restent en français, le navigateur les traduit à l'affichage avec `ts()`. Le texte anglais est dans `public/locales/en/…` (`server-*.js` pour le serveur). `npm run i18n` liste les textes sans anglais (le test le vérifie aussi) ; `npm run i18n -- --loose` montre en plus les textes qui semblent oubliés.

Node.js 22 ou plus. Pas de framework, pas d'étape de build : `src/` (serveur `node:http`) et `public/` (HTML, CSS et JavaScript natifs).

## Publier une version de l'appli (mainteneurs)

Deux workflows GitHub Actions :

- **CI** (`.github/workflows/ci.yml`), à chaque push sur `main` et sur chaque pull request : syntaxe JavaScript, tests sur Node 22 et 24, construction de l'image Docker (sans la publier) ;
- **Release** (`.github/workflows/release.yml`), lancé à la main : **Actions → Release → Run workflow**, sur `main`, puis le choix de version :
  - `patch` (0.5.0 → 0.5.1), `minor` (→ 0.6.0) ou `major` (→ 1.0.0) ;
  - `current` publie la version actuelle de `package.json` sans la changer (utile pour la toute première release).

  Il lance les tests, commite la nouvelle version sur `main`, pose le tag `vX.Y.Z`, publie l'image `ghcr.io/…:X.Y.Z`, `:X.Y` et `:latest`, puis crée la release GitHub avec des notes générées automatiquement.

Après la première release, rendez le paquet public une fois pour toutes : page du paquet → **Package settings → Danger Zone → Change visibility → Public**.

## Licence

[Apache-2.0](LICENSE), comme le template d'intégration Gladys.
