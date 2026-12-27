// -----------------------------------------------------------------------------
// User settings (stored in /data) and secrets. Secrets are write-only: the
// browser only ever learns whether each one is set.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { ApiError } from './web.js';
import { msg } from './i18n.js';
import { registerSecret, setLogLang } from './log.js';
import { parseReferenceRepo } from './launch/reference.js';
import { parseTopicId } from './sources/forum-topic.js';
import { claudeTokenHint, claudeTokenProblem } from './claude-setup.js';

export const REPO_SETTINGS_FILE = new URL('../config/repo-settings.json', import.meta.url);

export function loadRepoSettings(file = REPO_SETTINGS_FILE) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(msg('config/repo-settings.json illisible : {error}', { error: err.message }));
  }
}

// Secrets set from the settings form (the forum key comes from its own flow).
// alertUrl is kept as a secret: the address of a ntfy topic or of a webhook is enough to write to it.
export const SECRET_NAMES = ['githubToken', 'claudeToken', 'alertUrl', 'alertToken'];
export const ALERT_FORMATS = ['ntfy', 'json'];
export const LANGS = ['fr', 'en'];

// GitHub tokens: fine-grained (github_pat_…) or classic (ghp_…).
export const GITHUB_TOKEN = /^(github_pat_|ghp_)[A-Za-z0-9_]{20,250}$/;

/** "github_pat_…AbCd": enough to recognize a GitHub token, never enough to use it. */
export function githubTokenHint(token) {
  const text = String(token ?? '');
  if (!text) return null;
  const prefix = /^(github_pat_|ghp_)/.exec(text)?.[0] ?? '';
  return `${prefix}…${text.slice(-4)}`;
}

export const DEFAULT_SETTINGS = {
  owner: '',
  claudeMaxTurns: null, // null = config/repo-settings.json (claude.max_turns)
  claudeModel: '', // '' = default of the subscription; an alias (fable, opus, sonnet, haiku) or a full name
  claudeEffort: '', // '' = default; low | medium | high | xhigh | max
  extraTopics: '',
  referenceRepo: '', // "owner/repo": CI and repository options copied from it ('' = template + config file)
  forumTopic: '', // id of the community topic ('' = config/repo-settings.json, forum.topic_id)
  watch: 'custom', // notifications of the new repositories: custom | all | participating | ignore
  autoPublish: 'merge', // end of development: merge (merge Claude's PR when its CI is green, then publish) | publish (publish once merged) | off
  forumAnnounce: 'auto', // auto: « Je prends » before the launches, « sorties » after the publications; manual: from Mes intégrations
  collaborators: 'guim31, cicoub13, William-De71, LM1LC3N7', // invited on every new repository
  collaboratorPermission: 'push', // pull | triage | push | maintain | admin (organizations only)
  alertFormat: 'ntfy', // alerts sent outside the app: ntfy (address of a topic) | json (any webhook)
  githubLang: 'fr', // language of the texts written on GitHub (README, CLAUDE.md, issues, PR, commits, messages to Claude); the forum stays in French
  serverLang: 'fr', // language of the server logs and of the alerts sent outside the app
};

export const WATCH_MODES = ['custom', 'all', 'participating', 'ignore'];
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
// Claude Code `--model`: an alias for the latest model of a family, or a full model name.
const CLAUDE_MODEL = /^(?:fable|opus|sonnet|haiku|claude-[a-z0-9][a-z0-9.-]{2,60})$/;
export const COLLABORATOR_PERMISSIONS = ['pull', 'triage', 'push', 'maintain', 'admin'];
const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** "a, b c" -> ['a', 'b', 'c'] (GitHub logins, no duplicates). */
export function parseLogins(value) {
  const seen = new Set();
  return String(value ?? '')
    .split(/[,\s]+/)
    .map((l) => l.trim().replace(/^@/, ''))
    .filter((l) => l && !seen.has(l.toLowerCase()) && seen.add(l.toLowerCase()));
}

function alertHost(url) {
  try {
    return url ? new URL(url).host : null;
  } catch {
    return null;
  }
}

export function publicSettings(state) {
  const settings = { ...DEFAULT_SETTINGS, ...state.settings };
  const secrets = Object.fromEntries(
    SECRET_NAMES.map((name) => [`${name}Set`, Boolean(state.secrets?.[name])]),
  );
  const claude = state.secrets?.claudeToken;
  return {
    ...settings,
    ...secrets,
    claudeTokenHint: claudeTokenHint(claude),
    githubTokenHint: githubTokenHint(state.secrets?.githubToken),
    // Only the host: the rest of the address (topic, key of the webhook) is the secret.
    alertUrlHint: alertHost(state.secrets?.alertUrl),
    claudeTokenBadFormat: Boolean(claude) && Boolean(claudeTokenProblem(claude)),
  };
}

const TOPIC = /^[a-z0-9][a-z0-9-]{0,49}$/;

export function parseTopics(value) {
  return String(value ?? '')
    .split(/[,\s]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
}

export const AUTO_PUBLISH_MODES = ['merge', 'publish', 'off'];

/**
 * End of development of an integration: its own choice (« Fin du développement » of its page), else
 * the one of Réglages. Imported and never published: by hand until someone chooses, or publishes it
 * (its work is older than the import, nobody asked the app to put it out).
 */
export const autoPublishMode = (settings, integ) => {
  if (AUTO_PUBLISH_MODES.includes(integ?.autoPublish)) return integ.autoPublish;
  if (integ?.imported && !integ.release) return 'off';
  return settings?.autoPublish ?? DEFAULT_SETTINGS.autoPublish;
};

/** Validates a settings update. Secrets: string = set, null = clear, undefined = keep. */
export function validateSettingsUpdate(body) {
  const settings = {};
  const secrets = {};
  if (body.owner !== undefined) {
    const owner = String(body.owner ?? '').trim();
    if (owner && !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) {
      throw new ApiError(400, msg('Compte ou organisation GitHub invalide.'));
    }
    settings.owner = owner;
  }
  if (body.claudeMaxTurns !== undefined) {
    if (body.claudeMaxTurns === null || body.claudeMaxTurns === '') settings.claudeMaxTurns = null;
    else {
      const n = Number(body.claudeMaxTurns);
      if (!Number.isInteger(n) || n < 1 || n > 200) throw new ApiError(400, msg('Nombre de tours de Claude : de 1 à 200.'));
      settings.claudeMaxTurns = n;
    }
  }
  if (body.extraTopics !== undefined) {
    const topics = parseTopics(body.extraTopics);
    const bad = topics.find((t) => !TOPIC.test(t));
    if (bad) throw new ApiError(400, msg('Topic invalide : « {topic} » (minuscules, chiffres et tirets).', { topic: bad }));
    settings.extraTopics = topics.join(', ');
  }
  if (body.referenceRepo !== undefined) {
    const repo = parseReferenceRepo(body.referenceRepo);
    if (repo === null) throw new ApiError(400, msg('Dépôt de référence invalide : écrivez propriétaire/dépôt d’un dépôt gladys-… (ex. mon-compte/gladys-mon-integration).'));
    settings.referenceRepo = repo;
  }
  if (body.claudeModel !== undefined) {
    const model = String(body.claudeModel ?? '').trim().toLowerCase();
    if (model && !CLAUDE_MODEL.test(model)) {
      throw new ApiError(400, msg('Modèle Claude inconnu : fable, opus, sonnet, haiku, ou un nom complet (claude-…).'));
    }
    settings.claudeModel = model;
  }
  if (body.claudeEffort !== undefined) {
    const effort = String(body.claudeEffort ?? '');
    if (effort && !CLAUDE_EFFORTS.includes(effort)) throw new ApiError(400, msg('Effort de Claude inconnu.'));
    settings.claudeEffort = effort;
  }
  if (body.autoPublish !== undefined) {
    if (!AUTO_PUBLISH_MODES.includes(body.autoPublish)) throw new ApiError(400, msg('Fin du développement : valeur inconnue.'));
    settings.autoPublish = body.autoPublish;
  }
  if (body.forumAnnounce !== undefined) {
    if (!['auto', 'manual'].includes(body.forumAnnounce)) throw new ApiError(400, msg('Annonce sur le forum : valeur inconnue.'));
    settings.forumAnnounce = body.forumAnnounce;
  }
  if (body.watch !== undefined) {
    if (!WATCH_MODES.includes(body.watch)) throw new ApiError(400, msg('Suivi des dépôts : valeur inconnue.'));
    settings.watch = body.watch;
  }
  if (body.collaborators !== undefined) {
    const logins = parseLogins(body.collaborators);
    const bad = logins.find((l) => !GITHUB_LOGIN.test(l));
    if (bad) throw new ApiError(400, msg('Compte GitHub invalide : « {login} ».', { login: bad }));
    if (logins.length > 20) throw new ApiError(400, msg('20 collaborateurs au plus.'));
    settings.collaborators = logins.join(', ');
  }
  if (body.collaboratorPermission !== undefined) {
    if (!COLLABORATOR_PERMISSIONS.includes(body.collaboratorPermission)) throw new ApiError(400, msg('Droit des collaborateurs inconnu.'));
    settings.collaboratorPermission = body.collaboratorPermission;
  }
  if (body.alertFormat !== undefined) {
    if (!ALERT_FORMATS.includes(body.alertFormat)) throw new ApiError(400, msg('Format des alertes inconnu.'));
    settings.alertFormat = body.alertFormat;
  }
  for (const name of ['githubLang', 'serverLang']) {
    if (body[name] === undefined) continue;
    if (!LANGS.includes(body[name])) throw new ApiError(400, msg('Langue inconnue : fr ou en.'));
    settings[name] = body[name];
  }
  if (body.forumTopic !== undefined) {
    const id = parseTopicId(body.forumTopic);
    if (id === null) throw new ApiError(400, msg('Sujet du forum invalide : collez le lien du sujet (…/t/nom-du-sujet/10385) ou son numéro.'));
    settings.forumTopic = id;
  }
  for (const name of SECRET_NAMES) {
    const value = body[name];
    if (value === undefined) continue;
    if (value === null || value === '') secrets[name] = null;
    else {
      const secret = String(value).trim();
      if (secret.length < 8 || secret.length > 500 || /\s/.test(secret)) {
        throw new ApiError(400, msg('Clé invalide.'));
      }
      if (name === 'alertUrl') {
        let url = null;
        try {
          url = new URL(secret);
        } catch {
          // refused below
        }
        if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
          throw new ApiError(400, msg('Adresse des alertes invalide : une adresse https://… (ex. https://ntfy.sh/mon-sujet).'));
        }
      }
      if (name === 'claudeToken') {
        const problem = claudeTokenProblem(secret);
        if (problem) throw new ApiError(400, problem);
      }
      if (name === 'githubToken' && !GITHUB_TOKEN.test(secret)) {
        throw new ApiError(400, msg('Jeton GitHub invalide : il commence par github_pat_ (fine-grained) ou ghp_ (classique).'));
      }
      secrets[name] = secret;
    }
  }
  return { settings, secrets };
}

export async function saveSettings(db, body) {
  const { settings, secrets } = validateSettingsUpdate(body);
  await db.update((state) => {
    state.settings = { ...state.settings, ...settings };
    for (const [name, value] of Object.entries(secrets)) {
      if (value === null) delete state.secrets[name];
      else {
        state.secrets[name] = value;
        registerSecret(value);
      }
      // A « claude setup-token » lasts one year: its date says when to make a new one.
      if (name === 'claudeToken') {
        if (value === null) delete state.settings.claudeTokenAt;
        else state.settings.claudeTokenAt = new Date().toISOString();
      }
    }
  });
  setLogLang(db.state.settings?.serverLang);
  return publicSettings(db.state);
}
