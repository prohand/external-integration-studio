// -----------------------------------------------------------------------------
// Texts written into the new repository (docs, README, CHANGELOG, CLAUDE.md,
// workflows) and posted on GitHub / the forum. Markdown and YAML stay
// Prettier-clean: the template CI runs `prettier --check` on them.
//
// What goes on GitHub follows Réglages → « Langue des textes publiés sur GitHub »
// (`lang`: 'fr' by default, or 'en'): short texts through inLang(), long Markdown
// blocks as an English template next to the French one. The forum messages stay
// in French whatever the setting (the community tracker reads « Je prends »).
// -----------------------------------------------------------------------------

import { inLang } from '../i18n.js';

/** One-line user text made safe for a Markdown paragraph. */
export function mdInline(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([\`*_[\]<>|])/g, '\\$1')
    .replace(/^([#>+-])(?=\s|$)/, '\\$1')
    .replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2');
}

/** Free text in a fenced block: kept verbatim, whatever it contains. */
export function mdFenced(value, info = 'text') {
  const text = String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/^\n+|\n+$/g, '');
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${info}\n${text}\n${fence}`;
}

const FORUM = 'https://community.gladysassistant.com';

// The official SDK of Gladys external integrations: every integration is built on it.
export const SDK_PACKAGE = '@gladysassistant/integration-sdk';
export const SDK_URL = 'https://github.com/GladysAssistant/integration-sdk-js';
const SDK_README = `node_modules/${SDK_PACKAGE}/README.md`;

/** SDK version range in a package.json text ("^0.16.1"), or null. */
export function sdkVersion(packageJsonText) {
  try {
    const pkg = JSON.parse(packageJsonText ?? '');
    const range = pkg?.dependencies?.[SDK_PACKAGE];
    return typeof range === 'string' && /^[\w.^~<>=| -]{1,40}$/.test(range) ? range : null;
  } catch {
    return null;
  }
}

// --- user documentation (docs/<lang>.md, 300 characters minimum each) --------

const DOCS = {
  fr: (n, d, repo) => `# ${n}

${d}

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **${n}** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

## Configuration

Ouvrez l'onglet **Configuration** de l'intégration et remplissez les champs demandés. Chaque champ est expliqué directement à l'écran. Enregistrez : l'intégration se connecte et affiche son état.

## Utilisation

Les appareils trouvés par l'intégration apparaissent dans Gladys. Vous pouvez les ajouter à vos tableaux de bord et les utiliser dans vos scènes.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](${FORUM}) ou ouvrez une issue sur le [dépôt GitHub](${repo}/issues).
`,
  en: (n, d, repo) => `# ${n}

${d}

## Installation

1. In Gladys, open **Integrations**, then the external integrations store.
2. Search for **${n}** and click **Install**.
3. Wait for the container to start: the integration shows up in the list.

## Configuration

Open the **Configuration** tab of the integration and fill in the requested fields. Each field is explained on the screen. Save: the integration connects and shows its status.

## Usage

The devices found by the integration show up in Gladys. You can add them to your dashboards and use them in your scenes.

## Help

A question or a problem? Ask on the [Gladys community forum](${FORUM}) or open an issue on the [GitHub repository](${repo}/issues).
`,
  de: (n, d, repo) => `# ${n}

${d}

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store für externe Integrationen.
2. Suchen Sie **${n}** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container gestartet ist: Die Integration erscheint in der Liste.

## Konfiguration

Öffnen Sie den Reiter **Konfiguration** der Integration und füllen Sie die angeforderten Felder aus. Jedes Feld wird direkt auf dem Bildschirm erklärt. Speichern Sie: Die Integration verbindet sich und zeigt ihren Status an.

## Verwendung

Die von der Integration gefundenen Geräte erscheinen in Gladys. Sie können sie zu Ihren Dashboards hinzufügen und in Ihren Szenen verwenden.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Forum der Gladys-Community](${FORUM}) oder eröffnen Sie ein Issue im [GitHub-Repository](${repo}/issues).
`,
  es: (n, d, repo) => `# ${n}

${d}

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **${n}** y haga clic en **Instalar**.
3. Espere a que el contenedor arranque: la integración aparece en la lista.

## Configuración

Abra la pestaña **Configuración** de la integración y rellene los campos solicitados. Cada campo se explica directamente en la pantalla. Guarde: la integración se conecta y muestra su estado.

## Uso

Los dispositivos encontrados por la integración aparecen en Gladys. Puede añadirlos a sus paneles y usarlos en sus escenas.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](${FORUM}) o abra un issue en el [repositorio de GitHub](${repo}/issues).
`,
};

export const DOC_LANGS = ['fr', 'en', 'de', 'es'];

export function docText(lang, { displayName, description, repoUrl }) {
  return DOCS[lang](mdInline(displayName), mdInline(description[lang]), repoUrl);
}

// --- README / CHANGELOG / CLAUDE.md ------------------------------------------

export function readmeText({ displayName, description, repoUrl, image, owner, repo, sdk, lang = 'fr' }) {
  const n = mdInline(displayName);
  // GitHub texts in French (Réglages): the French description under the English one.
  const french = lang === 'en' ? '' : `_${mdInline(description.fr)}_\n\n`;
  return `# ${n}

${mdInline(description.en)}

${french}An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [\`${SDK_PACKAGE}\`](${SDK_URL})${sdk ? ` (\`${sdk}\`)` : ''}, from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Status: in development. Follow the progress in the [issues](${repoUrl}/issues).

## Install

From Gladys: **Integrations** → external integrations store → **${n}** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

\`\`\`bash
npm install
npm test
npm run lint
npm run format:check
\`\`\`

Edit in the browser: https://github.dev/${owner}/${repo} · Open in a codespace: https://codespaces.new/${owner}/${repo}

The Docker image is published by the **Release** workflow as \`${image}\`. SDK reference: [SDK README](${SDK_URL}#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
`;
}

/** SECURITY.md of the new repository: private reporting through its Security tab. */
export function securityText({ displayName, repoUrl }) {
  const n = mdInline(displayName);
  return `# Security policy

## Supported versions

Only the latest release of the ${n} integration receives security fixes. Update
the integration from Gladys before reporting a problem.

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub: open the [Security tab](${repoUrl}/security)
of this repository, then **Report a vulnerability**.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is published
once users can update.

## Scope

In scope: the code of this repository and the Docker image it publishes.

Out of scope: Gladys Assistant itself (report to
[GladysAssistant/Gladys](https://github.com/GladysAssistant/Gladys/security)) and
the third-party services and APIs this integration talks to.
`;
}

/** Keeps the template intro, starts a fresh `## [Unreleased]` section. */
export function changelogText(templateChangelog, { displayName, repoUrl, branch }) {
  const intro = String(templateChangelog ?? '').split(/^## /m)[0].trim() || '# Changelog';
  return `${intro}

## [Unreleased]

### Added

- First version of the ${mdInline(displayName)} integration, created from the Gladys JavaScript template.

[Unreleased]: ${repoUrl}/commits/${branch}
`;
}

// Manifest sections that make an integration usable in scenes and dashboards.
export const FEATURE_SECTIONS = {
  scene_triggers: 'déclencheurs de scène',
  scene_actions: 'actions de scène',
  widgets: 'widgets',
};

// The same in English (messages to Claude written in English).
const FEATURE_SECTIONS_EN = {
  scene_triggers: 'scene triggers',
  scene_actions: 'scene actions',
  widgets: 'widgets',
};

/**
 * Scene triggers, scene actions and widgets: the template only has demo ones,
 * Claude must write the integration's own (not just delete the demo ones).
 */
// Calendar and AI integrations: Gladys offers no scene triggers, scene actions or widgets for them.
const NO_FEATURES_RULE =
  "- Sauf pour une intégration de type `calendar` ou `ai` (champ `type` du manifeste) : Gladys n'a ni déclencheurs, ni actions de scène, ni widgets pour ces types. Ne pas en écrire, retirer les exemples du modèle (entrées du manifeste, code, tests, documentation) et ignorer le reste de cette section.";

// Other types than device (communication, weather, provider, tts…): optional (store schema).
const OPTIONAL_FEATURES_RULE =
  "- Pour les autres types que `device` (`communication`, `weather`, `provider`, `tts`…) : ces entrées sont facultatives. En écrire seulement si elles sont vraiment utiles (un `provider` doit en déclarer au moins une) ; sinon retirer les exemples du modèle (entrées du manifeste, code, tests, documentation).";

const NO_FEATURES_RULE_EN =
  '- Except for an integration of type `calendar` or `ai` (`type` field of the manifest): Gladys has no scene triggers, scene actions or widgets for these types. Do not write any, remove the template examples (manifest entries, code, tests, documentation) and ignore the rest of this section.';

const OPTIONAL_FEATURES_RULE_EN =
  '- For types other than `device` (`communication`, `weather`, `provider`, `tts`…): these entries are optional. Write them only if they are really useful (a `provider` must declare at least one); otherwise remove the template examples (manifest entries, code, tests, documentation).';

export function featuresRules(lang = 'fr') {
  if (lang === 'en') {
    return `Scene triggers, scene actions and widgets (required):

${NO_FEATURES_RULE_EN}
${OPTIONAL_FEATURES_RULE_EN}
- The template only has examples of them (\`motion_detected\`, \`identify_device\`, \`demo_status\`): **replace** them with this integration's own, never delete them without putting anything in their place.
- \`scene_triggers\`: at least one trigger for each useful event of the service or the devices (alert, state change, new data, device offline…), with \`fields\` to filter and \`variables\` for the scene.
- \`scene_actions\`: one action for each useful command of the service (refresh, send, turn on…), with its \`fields\` and \`outputs\`.
- \`widgets\`: at least one dashboard widget that shows the essentials of the integration (status, latest values, shortcuts).
- Code each entry with the SDK functions meant for it (see its README): a trigger must really be emitted, an action really run, a widget really filled.
- Test them with the SDK's fake Gladys, and describe them in the 4 \`docs/*.md\` files ("Scenes and dashboards" section, in the language of each file).
- Only exception: the service really has no event, no command or nothing to show. Then explain it in your final report.
`;
  }
  return `Déclencheurs, actions de scène et widgets (obligatoire) :

${NO_FEATURES_RULE}
${OPTIONAL_FEATURES_RULE}
- Le modèle n'en a que des exemples (\`motion_detected\`, \`identify_device\`, \`demo_status\`) : les **remplacer** par ceux de cette intégration, jamais les supprimer sans rien mettre à la place.
- \`scene_triggers\` : au moins un déclencheur pour chaque événement utile du service ou des appareils (alerte, changement d'état, nouvelle donnée, appareil hors ligne…), avec des \`fields\` pour filtrer et des \`variables\` pour la scène.
- \`scene_actions\` : une action pour chaque commande utile du service (rafraîchir, envoyer, activer…), avec ses \`fields\` et \`outputs\`.
- \`widgets\` : au moins un widget de tableau de bord qui montre l'essentiel de l'intégration (état, dernières valeurs, raccourcis).
- Coder chaque entrée avec les fonctions du SDK prévues pour ça (voir son README) : un déclencheur doit vraiment être émis, une action vraiment exécutée, un widget vraiment rempli.
- Les tester avec le faux Gladys du SDK, et les décrire dans les 4 fichiers \`docs/*.md\` (section « Scènes et tableaux de bord »).
- Seule exception : le service n'a vraiment aucun événement, aucune commande ou rien à afficher. L'expliquer alors dans ton compte rendu final.
`;
}

/** Transports, countries, languages and SECURITY.md: what the store and Gladys read. */
export function manifestRules(lang = 'fr') {
  if (lang === 'en') {
    return `Manifest: transports, countries and languages (required):

- \`transports\`: \`["local"]\`, \`["cloud"]\` or both, depending on what the integration really uses (local = home network, cloud = online service). Never keep the template value without checking it. With both, Gladys shows the "prefer the local connection" choice (key \`GLADYS_PREFER_LOCAL\`): the code must read it.
- \`countries\`: 2-letter ISO country codes (\`["FR", "BE"]\`) when the service only works in some countries (energy supplier, carrier, national service…). Otherwise no field (= worldwide), and say so in your final report. With \`countries\`, \`gladys_version\` must be at least \`>=5.3.0\`.
- Languages: every multilingual text of the manifest (\`description\`, \`label\`, \`placeholder\`, options, sections, triggers, actions, widgets…) in \`en\`, \`fr\`, \`de\` and \`es\`. The same for the texts shown by the code (widget content, messages), when the SDK allows it.
- \`SECURITY.md\`: keep it specific to this integration (name, link to the Security tab of the repository).
`;
  }
  return `Manifeste : transports, pays et langues (obligatoire) :

- \`transports\` : \`["local"]\`, \`["cloud"]\` ou les deux, selon ce que l'intégration utilise vraiment (local = réseau de la maison, cloud = service en ligne). Ne jamais garder la valeur du modèle sans vérifier. Avec les deux, Gladys affiche le choix « préférer la connexion locale » (clé \`GLADYS_PREFER_LOCAL\`) : le code doit le lire.
- \`countries\` : codes pays ISO à 2 lettres (\`["FR", "BE"]\`) quand le service ne marche que dans certains pays (fournisseur d'énergie, opérateur, service national…). Sinon pas de champ (= monde entier) et le dire dans ton compte rendu final. Avec \`countries\`, \`gladys_version\` doit valoir au moins \`>=5.3.0\`.
- Langues : chaque texte multilingue du manifeste (\`description\`, \`label\`, \`placeholder\`, options, sections, déclencheurs, actions, widgets…) en \`en\`, \`fr\`, \`de\` et \`es\`. Pareil pour les textes montrés par le code (contenu des widgets, messages), quand le SDK le permet.
- \`SECURITY.md\` : le garder juste pour cette intégration (nom, lien vers l'onglet Security du dépôt).
`;
}

const MANIFEST_MARK = 'Manifeste : transports, pays et langues (obligatoire)';
const FEATURES_MARK = 'Déclencheurs, actions de scène et widgets (obligatoire)';
const MANIFEST_MARK_EN = 'Manifest: transports, countries and languages (required)';
const FEATURES_MARK_EN = 'Scene triggers, scene actions and widgets (required)';

// The rules of CLAUDE.md in both languages: a repository keeps working when the
// setting changes (its CLAUDE.md may be French while new texts are English).
const MARKS = [
  { features: FEATURES_MARK, manifest: MANIFEST_MARK, colon: ' :', none: NO_FEATURES_RULE, optional: OPTIONAL_FEATURES_RULE },
  { features: FEATURES_MARK_EN, manifest: MANIFEST_MARK_EN, colon: ':', none: NO_FEATURES_RULE_EN, optional: OPTIONAL_FEATURES_RULE_EN },
];

// Rule of the repositories launched before 0.13: Claude removed the demo scenes
// and widgets and wrote none.
const OLD_DEMO_RULE = /, scènes et widgets d'exemple\)(, avec ses entrées du manifeste, ses tests et sa documentation\.)\n/;

/**
 * CLAUDE.md of a repository already launched, with the rules about scene
 * triggers, scene actions and widgets. Null when it already has them (in
 * French or in English). Missing rules are added in `lang`.
 */
export function claudeMdWithFeatures(text, lang = 'fr') {
  let current = String(text ?? '');
  const before = current;
  for (const mark of MARKS) {
    if (current.includes(mark.features) && !current.includes(mark.none)) {
      // Rules written before the calendar and AI exception.
      current = current.replace(`${mark.features}${mark.colon}\n\n`, `${mark.features}${mark.colon}\n\n${mark.none}\n`);
    }
    if (current.includes(mark.none) && !current.includes(mark.optional)) {
      // Rules written before the other types were made optional.
      current = current.replace(`${mark.none}\n`, `${mark.none}\n${mark.optional}\n`);
    }
  }
  const featuresMark = () => MARKS.map((m) => m.features).find((m) => current.includes(m));
  if (!featuresMark()) {
    const rules = featuresRules(lang).trimEnd();
    current = OLD_DEMO_RULE.test(current)
      ? current.replace(OLD_DEMO_RULE, `)$1\n\n${rules}\n`)
      : `${current.trimEnd()}\n\n${rules}\n`;
  }
  if (!MARKS.some((m) => current.includes(m.manifest))) {
    const rules = manifestRules(lang).trimEnd();
    const at = current.indexOf(featuresMark());
    const end = current.indexOf('\n\n', current.indexOf('\n- ', at));
    current =
      end === -1
        ? `${current.trimEnd()}\n\n${rules}\n`
        : `${current.slice(0, end)}\n\n${rules}${current.slice(end)}`;
  }
  return current === before ? null : current;
}

/** @claude message: add what the manifest lacks (keys of FEATURE_SECTIONS, or 'translations'). */
export function featuresRequestText(missing, lang = 'fr') {
  const body = (rules) => rules(lang).split('\n').slice(2).join('\n').trimEnd();
  if (lang === 'en') {
    const names = missing
      .map((key) => FEATURE_SECTIONS_EN[key] ?? (key === 'translations' ? 'German (de) and Spanish (es) translations' : null))
      .filter(Boolean);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    return `@claude This integration is missing: ${list}. Add them so that it can really be used in Gladys scenes and dashboards, in every language.

Start from the up-to-date main branch, on a new branch. Rules to follow (also in \`CLAUDE.md\`; they replace the old rule that asked to remove the example scenes and widgets):

${body(featuresRules)}

Also check the manifest:

${body(manifestRules)}

Update at the same time \`gladys-assistant-integration.json\`, the code, the tests, the 4 \`docs/*.md\` files and the \`## [Unreleased]\` section of \`CHANGELOG.md\`. Run \`npm run format\`, \`npm run lint\` and \`npm test\`, then push your branch. Do not open a pull request: External Integration Studio opens it.
`;
  }
  const names = missing.map((key) => FEATURE_SECTIONS[key] ?? (key === 'translations' ? 'traductions allemand (de) et espagnol (es)' : null)).filter(Boolean);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names.at(-1)}` : names[0];
  return `@claude Il manque à cette intégration : ${list}. Ajoute-les pour qu'elle soit vraiment utilisable dans les scènes et les tableaux de bord de Gladys, dans toutes les langues.

Pars de la branche principale à jour, sur une nouvelle branche. Règles à suivre (aussi dans \`CLAUDE.md\`, elles remplacent l'ancienne règle qui demandait de retirer les scènes et widgets d'exemple) :

${body(featuresRules)}

Vérifie aussi le manifeste :

${body(manifestRules)}

Mets à jour en même temps \`gladys-assistant-integration.json\`, le code, les tests, les 4 fichiers \`docs/*.md\` et la section \`## [Unreleased]\` de \`CHANGELOG.md\`. Lance \`npm run format\`, \`npm run lint\` et \`npm test\`, puis pousse ta branche. N'ouvre pas de pull request : External Integration Studio l'ouvre.
`;
}

/** Rules about the Gladys SDK, in the "## Objectif" section of CLAUDE.md. */
export function sdkRules(sdk, lang = 'fr') {
  if (lang === 'en') {
    return `Gladys external integrations SDK (required):

- Everything goes through the official SDK [\`${SDK_PACKAGE}\`](${SDK_URL})${sdk ? ` (template version: \`${sdk}\`)` : ''}: never call the Gladys REST API or WebSocket by hand.
- Before coding, upgrade the SDK to its latest version (\`npm install ${SDK_PACKAGE}@latest\`), run \`npm test\` again and note the upgrade in \`CHANGELOG.md\`.
- The reference is the SDK README (\`${SDK_README}\`) and its types (\`index.d.ts\`): read them before using a function, and use nothing that is not in them.
- Device categories, types, units and frequencies: only the SDK constants (\`DEVICE_FEATURE_CATEGORIES\`, \`DEVICE_FEATURE_TYPES\`, \`DEVICE_FEATURE_UNITS\`, \`DEVICE_POLL_FREQUENCIES\`), never strings copied by hand.
- External ids: \`gladys.externalIds(type, platformId)\`.
- Tests: the SDK's fake Gladys (\`createFakeGladys()\` from \`${SDK_PACKAGE}/testing\`), without network.
- Remove the template example code that this integration does not need (demo devices, \`src/weather.js\`), with its manifest entries, its tests and its documentation.

${featuresRules(lang).trimEnd()}

${manifestRules(lang).trimEnd()}

Cover image (required, do not keep the template's):

- Draw \`docs/cover.svg\` for this integration: 800×534 (\`viewBox="0 0 800 534"\`), the name of the integration in large letters, a simple pictogram of what it does, colors close to the product's. Do not copy a logo or an image from a website: everything is drawn in the SVG.
- Convert it: \`npm install --no-save @resvg/resvg-js\`, then \`node .github/scripts/cover.mjs\`, which writes \`cover.png\` and checks its size (800×534) and weight (150 KB at most).
- Commit \`docs/cover.svg\` and \`cover.png\`.
`;
  }
  return `SDK des intégrations externes Gladys (obligatoire) :

- Tout passe par le SDK officiel [\`${SDK_PACKAGE}\`](${SDK_URL})${sdk ? ` (version du modèle : \`${sdk}\`)` : ''} : ne jamais appeler l'API REST ou la WebSocket de Gladys à la main.
- Avant de coder, passer le SDK à sa dernière version (\`npm install ${SDK_PACKAGE}@latest\`), relancer \`npm test\` et noter la montée de version dans \`CHANGELOG.md\`.
- La référence est le README du SDK (\`${SDK_README}\`) et ses types (\`index.d.ts\`) : les lire avant d'utiliser une fonction, et ne rien utiliser qui n'y figure pas.
- Catégories, types, unités et fréquences des appareils : uniquement les constantes du SDK (\`DEVICE_FEATURE_CATEGORIES\`, \`DEVICE_FEATURE_TYPES\`, \`DEVICE_FEATURE_UNITS\`, \`DEVICE_POLL_FREQUENCIES\`), jamais de chaînes recopiées à la main.
- Identifiants externes : \`gladys.externalIds(type, platformId)\`.
- Tests : le faux Gladys du SDK (\`createFakeGladys()\` de \`${SDK_PACKAGE}/testing\`), sans réseau.
- Retirer le code d'exemple du modèle qui ne sert pas à cette intégration (appareils de démonstration, \`src/weather.js\`), avec ses entrées du manifeste, ses tests et sa documentation.

${featuresRules().trimEnd()}

${manifestRules().trimEnd()}

Image de couverture (obligatoire, ne pas garder celle du modèle) :

- Dessiner \`docs/cover.svg\` pour cette intégration : 800×534 (\`viewBox="0 0 800 534"\`), le nom de l'intégration en grand, un pictogramme simple qui évoque ce qu'elle fait, des couleurs proches de celles du produit. Ne pas copier de logo ou d'image d'un site : tout est dessiné dans le SVG.
- La convertir : \`npm install --no-save @resvg/resvg-js\`, puis \`node .github/scripts/cover.mjs\`, qui écrit \`cover.png\` et vérifie la taille (800×534) et le poids (150 Ko au plus).
- Commiter \`docs/cover.svg\` et \`cover.png\`.
`;
}

export function claudeObjectiveSection({ displayName, description, spec, sdk, lang = 'fr' }) {
  if (lang === 'en') {
    const specBlock = String(spec ?? '').trim() ? mdFenced(spec) : '_No detailed specification: start from the description._';
    return `## Objective

This integration is called **${mdInline(displayName)}**. ${mdInline(description.en)}

Specification written when the project was launched:

${specBlock}

${sdkRules(sdk, lang)}
Rules for this project:

- Keep the structure of the template: \`index.js\`, \`src/\`, \`test/\`.
- Update \`gladys-assistant-integration.json\` together with the code: \`test/manifest.test.js\` checks that both stay consistent.
- Do not change \`version\` or \`docker_image\`: the Release workflow takes care of them.
- Keep \`docs/fr.md\`, \`docs/en.md\`, \`docs/de.md\` and \`docs/es.md\` (300 characters minimum each) and the \`## [Unreleased]\` section of \`CHANGELOG.md\` up to date.
- Before each push: \`npm run format\`, \`npm run lint\` and \`npm test\`.
- Work on a branch and push it; never push to the main branch.
- Do not open a pull request: External Integration Studio opens it (opened by the workflow, its CI would wait for a maintainer's approval).
`;
  }
  const specBlock = String(spec ?? '').trim()
    ? mdFenced(spec)
    : '_Pas de cahier des charges détaillé : partir de la description._';
  return `## Objectif

Cette intégration s'appelle **${mdInline(displayName)}**. ${mdInline(description.fr)}

Cahier des charges écrit au lancement du projet :

${specBlock}

${sdkRules(sdk)}
Règles pour ce projet :

- Garder la structure du template : \`index.js\`, \`src/\`, \`test/\`.
- Mettre à jour \`gladys-assistant-integration.json\` en même temps que le code : \`test/manifest.test.js\` vérifie que les deux restent cohérents.
- Ne pas modifier \`version\` ni \`docker_image\` : le workflow Release s'en charge.
- Tenir à jour \`docs/fr.md\`, \`docs/en.md\`, \`docs/de.md\` et \`docs/es.md\` (300 caractères minimum chacune) et la section \`## [Unreleased]\` de \`CHANGELOG.md\`.
- Avant chaque push : \`npm run format\`, \`npm run lint\` et \`npm test\`.
- Travailler sur une branche et la pousser ; ne jamais pousser sur la branche principale.
- Ne pas ouvrir de pull request : External Integration Studio l'ouvre (ouverte par le workflow, sa CI attendrait l'approbation d'un mainteneur).
`;
}

/**
 * Appends (or replaces) the "## Objectif" section of CLAUDE.md (« ## Objective »
 * in English: either one is replaced, whatever the language of the new one).
 */
export function claudeMdText(templateClaudeMd, info) {
  const base = String(templateClaudeMd ?? '# CLAUDE.md\n').replace(/\n## Objecti(?:f|ve)\n[\s\S]*?(?=\n## |$)/, '\n');
  return `${base.trimEnd()}\n\n${claudeObjectiveSection(info)}`;
}

// --- cover image ----------------------------------------------------------------

/**
 * .github/scripts/cover.mjs, added to every new repository: Claude draws
 * docs/cover.svg for the integration, this script turns it into cover.png.
 */
export function coverScriptText() {
  return `// Builds cover.png (800×534, 150 KB at most: rules of the Gladys store) from
// docs/cover.svg, the cover drawn for this integration.
//
//   npm install --no-save @resvg/resvg-js
//   node .github/scripts/cover.mjs [docs/cover.svg] [cover.png]

import { readFileSync, writeFileSync } from 'node:fs';

const input = process.argv[2] ?? 'docs/cover.svg';
const output = process.argv[3] ?? 'cover.png';
const MAX_BYTES = 150 * 1024;

let Resvg;
try {
  ({ Resvg } = await import('@resvg/resvg-js'));
} catch {
  console.error('Install the converter first: npm install --no-save @resvg/resvg-js');
  process.exit(1);
}

const image = new Resvg(readFileSync(input, 'utf8'), {
  fitTo: { mode: 'width', value: 800 },
  font: { loadSystemFonts: true },
}).render();
if (image.width !== 800 || image.height !== 534) {
  console.error(\`The cover is \${image.width}×\${image.height}: draw the SVG at 800×534.\`);
  process.exit(1);
}
const png = image.asPng();
if (png.length > MAX_BYTES) {
  console.error(
    \`The cover weighs \${png.length} bytes (150 KB at most): use fewer gradients or images.\`,
  );
  process.exit(1);
}
writeFileSync(output, png);
console.log(\`\${output}: \${image.width}×\${image.height}, \${Math.round(png.length / 1024)} KB\`);
`;
}

// --- workflows -----------------------------------------------------------------

/**
 * claude.yml of a repository already launched, with other Claude options
 * (Réglages → « Appliquer aux dépôts déjà lancés »): --max-turns changed,
 * --model and --effort set or removed. Null when the file has no --max-turns line.
 */
export function updateClaudeArgs(yml, { maxTurns, model, effort }) {
  const text = String(yml ?? '');
  const line = /^([ \t]*)--max-turns \d+[ \t]*$/m.exec(text);
  if (!line) return null;
  const indent = line[1];
  const options = [`--max-turns ${maxTurns}`, model ? `--model ${model}` : null, effort ? `--effort ${effort}` : null]
    .filter(Boolean)
    .map((arg) => `${indent}${arg}`)
    .join('\n');
  return text
    .replace(/^[ \t]*--(model|effort) \S+[ \t]*\n/gm, '')
    .replace(/^[ \t]*--max-turns \d+[ \t]*$/m, options);
}

export function claudeWorkflow({ maxTurns, model, effort, checkout, setupNode }) {
  // Model and effort: Claude Code's defaults (those of the subscription) when not chosen.
  const extra = [model ? `--model ${model}` : null, effort ? `--effort ${effort}` : null]
    .filter(Boolean)
    .map((arg) => `\n            ${arg}`)
    .join('');
  return `# -----------------------------------------------------------------------------
# Claude Code answers "@claude" in issues, comments and pull request reviews.
#
# It runs on the Claude subscription (Pro, Max, Team or Enterprise) of the person who launched it:
# secret CLAUDE_CODE_OAUTH_TOKEN, created with \`claude setup-token\`. No API key.
# Only the owner, members and collaborators can start it. --max-turns limits
# each run, to spare the subscription limits.
# -----------------------------------------------------------------------------
name: Claude

on:
  issues:
    types: [opened]
  issue_comment:
    types: [created]
  pull_request_review_comment:
    types: [created]
  pull_request_review:
    types: [submitted]

concurrency:
  group: claude-\${{ github.event.issue.number || github.event.pull_request.number }}
  cancel-in-progress: false

jobs:
  claude:
    if: >-
      contains(fromJSON('["OWNER", "MEMBER", "COLLABORATOR"]'), github.event.comment.author_association || github.event.review.author_association || github.event.issue.author_association) &&
      contains(github.event.comment.body || github.event.review.body || github.event.issue.body, '@claude')
    runs-on: ubuntu-latest
    timeout-minutes: 60
    permissions:
      contents: write
      issues: write
      pull-requests: write
      actions: read
    steps:
      - name: Checkout
        uses: ${checkout}
        with:
          fetch-depth: 1

      - name: Set up Node.js
        uses: ${setupNode}
        with:
          node-version: 24
          cache: npm

      - name: Install dependencies
        run: npm ci

      - name: Claude Code
        uses: anthropics/claude-code-action@v1
        with:
          claude_code_oauth_token: \${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}
          github_token: \${{ secrets.GITHUB_TOKEN }}
          additional_permissions: |
            actions: read
          claude_args: >-
            --max-turns ${maxTurns}${extra}
            --allowedTools "Bash(npm ci),Bash(npm install *),Bash(npm test),Bash(npm run *),Bash(node --test *),Bash(node .github/scripts/cover.mjs*),Bash(npx --yes github:GladysAssistant/integration-store *)"
`;
}

export function storeCheckWorkflow({ checkout, setupNode }) {
  return `# -----------------------------------------------------------------------------
# Gladys store admission checks, started by External Integration Studio before a
# release (the image check is skipped: the image does not exist yet).
# -----------------------------------------------------------------------------
name: Store check

on:
  workflow_dispatch:

permissions:
  contents: read

jobs:
  store-check:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: ${checkout}
        with:
          persist-credentials: false

      - name: Set up Node.js
        uses: ${setupNode}
        with:
          node-version: 24

      - name: Store admission checks
        run: npx --yes github:GladysAssistant/integration-store . --skip-image-check
`;
}

/** Adds `workflow_dispatch:` to the template CI so the app can start it. */
export function ciWithDispatch(ciYaml) {
  const text = String(ciYaml ?? '');
  if (!text || /^\s+workflow_dispatch:/m.test(text)) return null;
  if (!/^on:\s*$/m.test(text)) return null;
  return text.replace(/^on:\s*\n/m, 'on:\n  workflow_dispatch:\n');
}

/** Action versions used by the template (kept in step with Dependabot there). */
export function actionVersions(ciYaml) {
  const find = (name, fallback) =>
    new RegExp(`uses:\\s*(${name}@[\\w.-]+)`).exec(String(ciYaml ?? ''))?.[1] ?? fallback;
  return {
    checkout: find('actions/checkout', 'actions/checkout@v4'),
    setupNode: find('actions/setup-node', 'actions/setup-node@v4'),
  };
}

// --- tracking issue / forum topic ----------------------------------------------

export const ISSUE_CHECKLIST = [
  'SDK `@gladysassistant/integration-sdk` à sa dernière version',
  'Code de l’intégration (appareils, configuration) basé sur le SDK',
  'Code d’exemple du modèle retiré',
  'Déclencheurs de scène (`scene_triggers`) propres à l’intégration, émis et testés (sauf type `calendar` ou `ai` ; facultatif hors type `device`)',
  'Actions de scène (`scene_actions`) propres à l’intégration, testées (sauf type `calendar` ou `ai` ; facultatif hors type `device`)',
  'Widget(s) de tableau de bord (`widgets`) propres à l’intégration, testés (sauf type `calendar` ou `ai` ; facultatif hors type `device`)',
  '`transports` (`local` et/ou `cloud`) vérifiés',
  '`countries` déclarés si le service est limité à certains pays (sinon expliqué dans le compte rendu de Claude)',
  'Tous les textes du manifeste en `en`, `fr`, `de` et `es`',
  '`SECURITY.md` propre à l’intégration',
  'Tests à jour (`npm test`)',
  '`npm run lint` et `npm run format:check` passent',
  'Documentation `docs/fr.md`, `docs/en.md`, `docs/de.md`, `docs/es.md`',
  'Image de couverture `cover.png` dessinée pour l’intégration (`docs/cover.svg`, puis `node .github/scripts/cover.mjs`)',
  '`CHANGELOG.md` à jour',
  'Pull request fusionnée',
  'Contrôle du store OK',
  'Release publiée et image ghcr publique',
  'Topic `gladys-assistant-integration` ajouté',
  'Intégration visible dans le store',
];

// The same check-list in English, item for item.
export const ISSUE_CHECKLIST_EN = [
  'SDK `@gladysassistant/integration-sdk` on its latest version',
  'Integration code (devices, configuration) built on the SDK',
  'Template example code removed',
  'Scene triggers (`scene_triggers`) specific to the integration, emitted and tested (except types `calendar` and `ai`; optional for types other than `device`)',
  'Scene actions (`scene_actions`) specific to the integration, tested (except types `calendar` and `ai`; optional for types other than `device`)',
  'Dashboard widget(s) (`widgets`) specific to the integration, tested (except types `calendar` and `ai`; optional for types other than `device`)',
  '`transports` (`local` and/or `cloud`) checked',
  '`countries` declared if the service is limited to some countries (otherwise explained in Claude’s report)',
  'Every text of the manifest in `en`, `fr`, `de` and `es`',
  '`SECURITY.md` specific to the integration',
  'Tests up to date (`npm test`)',
  '`npm run lint` and `npm run format:check` pass',
  'Documentation `docs/fr.md`, `docs/en.md`, `docs/de.md`, `docs/es.md`',
  'Cover image `cover.png` drawn for the integration (`docs/cover.svg`, then `node .github/scripts/cover.mjs`)',
  '`CHANGELOG.md` up to date',
  'Pull request merged',
  'Store check OK',
  'Release published and ghcr image public',
  '`gladys-assistant-integration` topic added',
  'Integration visible in the store',
];

/** The check-list of the tracking issue in `lang`. */
export const issueChecklist = (lang = 'fr') => (lang === 'en' ? ISSUE_CHECKLIST_EN : ISSUE_CHECKLIST);

export function issueTitle(displayName, lang = 'fr') {
  return lang === 'en' ? `${displayName} integration development` : `Développement de l'intégration ${displayName}`;
}

/** The tracking issue of the launch, whatever the language it was written in. */
export function isTrackingIssueTitle(title, displayName) {
  return ['fr', 'en'].some((lang) => title === issueTitle(displayName, lang));
}

export function issueBody({ displayName, description, spec, claude, autoFilled, lang = 'fr' }) {
  const checklist = autoFilled
    ? [inLang(lang, 'Descriptions fr, de et es rédigées dans le manifeste (10 à 100 caractères)'), ...issueChecklist(lang)]
    : issueChecklist(lang);
  if (lang === 'en') {
    const intro = claude
      ? '@claude Develop this Gladys integration with the official SDK `@gladysassistant/integration-sdk`, following the specification below and the rules of `CLAUDE.md` ("Gladys external integrations SDK" section). Work on a branch and push it when the tests pass (do not open a pull request: External Integration Studio opens it), and tick the checklist as you go.\n\n'
      : '';
    return `${intro}## Integration

**${mdInline(displayName)}**: ${mdInline(description.en)}

## Specification

${String(spec ?? '').trim() || '_No detailed specification._'}

## Checklist until publication

${checklist.map((item) => `- [ ] ${item}`).join('\n')}

---
_Issue created by External Integration Studio._
`;
  }
  const intro = claude
    ? "@claude Développe cette intégration Gladys avec le SDK officiel `@gladysassistant/integration-sdk`, en suivant le cahier des charges ci-dessous et les règles de `CLAUDE.md` (section « SDK des intégrations externes Gladys »). Travaille sur une branche et pousse-la quand les tests passent (n'ouvre pas de pull request : External Integration Studio l'ouvre), et coche la check-list au fur et à mesure.\n\n"
    : '';
  return `${intro}## Intégration

**${mdInline(displayName)}** : ${mdInline(description.fr)}

## Cahier des charges

${String(spec ?? '').trim() || '_Pas de cahier des charges détaillé._'}

## Check-list jusqu'à la publication

${checklist.map((item) => `- [ ] ${item}`).join('\n')}

---
_Issue créée par External Integration Studio._
`;
}

/**
 * "Je prends :" message, posted in batch in the community topic, like the
 * other contributors do. One line per integration.
 */
// Descriptions written at launch when nothing better was known: they say
// nothing ("Intégration X pour Gladys Assistant."), so they stay out of the messages.
const GENERIC_DESCRIPTION = /^(Intégration .+ pour Gladys Assistant|.+ integration for Gladys Assistant)\.?$/i;
const useful = (text) => {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length >= 10 && !GENERIC_DESCRIPTION.test(clean) ? clean : '';
};

/** What the integration does, in one line: Claude's French text, else the idea's, else nothing. */
export function forumDescription(integ) {
  return (
    useful(integ.release?.description?.fr) ||
    useful(integ.description?.fr) ||
    useful(integ.release?.description?.en) ||
    useful(integ.description?.en)
  );
}

/**
 * Home Assistant page of the idea, from the specification written at launch
 * (« Documentation Home Assistant : » in French, « Home Assistant documentation: » in English: see autoSpec()).
 */
const haDoc = (integ) =>
  /(?:Documentation Home Assistant :|Home Assistant documentation:) (https:\/\/\S+)/.exec(String(integ.spec ?? ''))?.[1] ?? null;
const nameOf = (integ) => mdInline(integ.release?.name || integ.displayName);
const repoLink = (integ) => `[dépôt GitHub](https://github.com/${integ.owner}/${integ.repoName})`;
/** In a list line: no final period before what follows. */
const inLine = (text) => mdInline(String(text).replace(/[.\s]+$/, ''));

/**
 * « Je prends : » message, posted before the launches: one line per
 * integration, its name in bold (read back by the claim detection), what it
 * does and the Home Assistant page it comes from.
 */
export function reserveBatchMessage(items) {
  const lines = items.map((i) => {
    const what = forumDescription(i);
    const doc = haDoc(i);
    return `- **${nameOf(i)}**${what ? ` : ${inLine(what)}` : ''}${doc ? ` ([équivalent Home Assistant](${doc}))` : ''}`;
  });
  const n = items.length;
  return `Je prends :\n\n${lines.join('\n')}\n\nDéveloppement en cours, je reviens ici quand ${n > 1 ? 'elles seront sorties' : 'elle sera sortie'}.\n`;
}

const MAX_NOTES = 8;

/**
 * Lines of the CHANGELOG.md section of `version` (« ## [1.3.0] - 2026-11-29 »,
 * « ## v1.3.0 »…), else of « ## [Unreleased] »: the bullet points, without
 * markdown links, at most 8. Empty when there is none.
 */
export function changelogNotes(text, version) {
  const lines = String(text ?? '').split('\n');
  const esc = String(version ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const find = (re) => lines.findIndex((l) => re.test(l));
  let start = version ? find(new RegExp(`^##\\s+\\[?v?${esc}\\]?(\\s|$)`)) : -1;
  if (start < 0) start = find(/^##\s+\[?unreleased\]?/i);
  if (start < 0) return [];
  // Whole bullets first: a long one goes on over the next (indented) lines.
  const bullets = [];
  let open = false;
  for (const line of lines.slice(start + 1)) {
    if (/^##\s/.test(line)) break;
    const bullet = /^\s{0,2}[-*]\s+(.+)$/.exec(line);
    if (bullet) bullets.push(bullet[1]);
    else if (open && /^\s{2,}\S/.test(line) && !/^\s*(?:[-*]|\d+\.)\s/.test(line)) bullets.push(`${bullets.pop()} ${line.trim()}`);
    else {
      open = false;
      continue;
    }
    open = true;
  }
  const out = [];
  for (const bullet of bullets) {
    const clean = bullet
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean) out.push(clean.length > 200 ? `${clean.slice(0, 199)}…` : clean);
    if (out.length >= MAX_NOTES) break;
  }
  return out;
}

/** Already announced in an older version: this release is an update. */
export const isUpdate = (integ) => Boolean(integ.forum?.released?.version) && integ.forum.released.version !== integ.release?.version;

const NEWS = {
  scene_triggers: 'déclencheurs de scène',
  scene_actions: 'actions de scène',
  widgets: 'widgets pour les tableaux de bord',
  translations: 'textes en allemand et en espagnol',
};

/** What an update brings: what « Demander à Claude » asked for since the last announcement. */
export function updateNews(integ) {
  const request = integ.featuresRequest;
  const since = integ.forum?.released?.at;
  if (!request?.missing?.length || (since && request.at < since)) return '';
  const names = request.missing.map((k) => NEWS[k]).filter(Boolean);
  if (!names.length) return '';
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names.at(-1)}` : names[0];
}

const notesLink = (integ) => (integ.links?.release ? `[notes de version](${integ.links.release})` : '');

/** Update announcement: new version, the previous one, what is new. */
function updatesMessage(items, { after = false } = {}) {
  const n = items.length;
  if (n === 1 && !after) {
    const [i] = items;
    const notes = i.release?.notes ?? [];
    const news = updateNews(i);
    const details = [notesLink(i), repoLink(i)].filter(Boolean).join(' · ');
    const newsBlock = notes.length
      ? `Nouveautés :\n\n${notes.map((n) => `- ${mdInline(n)}`).join('\n')}\n\n`
      : news
        ? `Nouveautés : ${news}.\n\n`
        : '';
    return (
      `**${nameOf(i)}** : mise à jour en v${i.release.version} (avant : v${i.forum.released.version}) 🔄\n\n` +
      newsBlock +
      `- Pour la mettre à jour : dans Gladys, **Intégrations** → **${nameOf(i)}**\n` +
      `- Détails : ${details}\n\n` +
      'Les retours sont les bienvenus !\n'
    );
  }
  const head = after
    ? `Et ${n > 1 ? `${n} mises à jour` : 'une mise à jour'} 🔄`
    : `Mises à jour de ${n} intégrations 🔄`;
  const lines = items.map((i) => {
    const notes = i.release?.notes ?? [];
    const news = notes.length ? notes.slice(0, 3).map((n) => inLine(n)).join(' ; ') + (notes.length > 3 ? '…' : '') : updateNews(i);
    const details = [notesLink(i), repoLink(i)].filter(Boolean).join(' · ');
    return `- **${nameOf(i)}** v${i.release.version} (avant : v${i.forum.released.version})${news ? ` : ${news}` : ''} — ${details}`;
  });
  return `${head}\n\n${lines.join('\n')}\n${after ? '' : `\nPour les mettre à jour : dans Gladys, **Intégrations** → l’intégration concernée.\n\nLes retours sont les bienvenus !\n`}`;
}

/**
 * « sorties » message, posted after the publications, like
 * "Les 10 réservées au n° 550 sont sorties en v1.0.0". Integrations already
 * announced in an older version are listed as updates (« mise à jour »).
 */
export function releaseBatchMessage(items) {
  const updates = items.filter(isUpdate);
  const fresh = items.filter((i) => !isUpdate(i));
  if (!updates.length) return newReleasesMessage(fresh);
  if (!fresh.length) return updatesMessage(updates);
  const first = newReleasesMessage(fresh).replace(/Les retours sont les bienvenus !\n$/, '').trimEnd();
  return `${first}\n\n${updatesMessage(updates, { after: true })}\nLes retours sont les bienvenus !\n`;
}

function newReleasesMessage(items) {
  const announced = items.map((i) => i.forum?.announced).filter((a) => a?.postNumber);
  const posts = [...new Map(announced.map((a) => [a.postNumber, a])).values()];
  const versions = [...new Set(items.map((i) => i.release?.version))];
  const n = items.length;
  const reserved =
    posts.length === 1 && announced.length === n
      ? ` (réservée${n > 1 ? 's' : ''} au [n° ${posts[0].postNumber}](${posts[0].url}))`
      : '';
  const install = `Pour ${n > 1 ? 'les ' : 'l’'}installer : dans Gladys, **Intégrations** → store des intégrations externes`;
  if (n === 1) {
    const [i] = items;
    const what = forumDescription(i);
    return (
      `**${nameOf(i)}** est sortie en v${versions[0]}${reserved} 🎉\n\n` +
      `${what ? `${mdInline(what)}\n\n` : ''}` +
      `- ${install} → **${nameOf(i)}**\n` +
      `- Code et documentation : ${repoLink(i)}\n\n` +
      'Les retours sont les bienvenus !\n'
    );
  }
  const head = `Les ${n} intégrations${reserved} sont sorties${versions.length === 1 ? ` en v${versions[0]}` : ''} 🎉`;
  const lines = items.map((i) => {
    const what = forumDescription(i);
    return `- **${nameOf(i)}**${versions.length > 1 ? ` v${i.release?.version}` : ''}${what ? ` : ${inLine(what)}` : ''} — ${repoLink(i)}`;
  });
  return `${head}\n\n${lines.join('\n')}\n\n${install}.\n\nLes retours sont les bienvenus !\n`;
}
