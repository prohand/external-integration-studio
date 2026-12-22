// -----------------------------------------------------------------------------
// Drafts of the launch form: what is typed is kept in this browser, per user and
// per idea, until the launch has started (7 days at most). Never a token.
// -----------------------------------------------------------------------------

import { readPref, writePref } from './shared.js';

export const DRAFT_DAYS = 7;
const MAX_AGE_MS = DRAFT_DAYS * 24 * 3600_000;
// A GitHub or Claude token pasted by mistake in a field.
const TOKENS = /(?:gh[pousr]_|github_pat_|sk-ant-)[\w-]*/g;

export const draftKey = (user, idea) => JSON.stringify([user ?? '', idea || 'new']);

/** The drafts still to keep: well formed, written in the last 7 days. */
export function freshDrafts(all, now = Date.now()) {
  return Object.fromEntries(Object.entries(all && typeof all === 'object' ? all : {})
    .filter(([, d]) => d?.form && typeof d.form === 'object' && Math.abs(now - d.at) < MAX_AGE_MS));
}

/** What is written in the browser: the form without the tokens it may hold. */
export const withoutTokens = (form) => JSON.parse(JSON.stringify(form).replace(TOKENS, '…'));

/** The form filled with the draft; a category, an action or a type no longer known is left out. */
export function applyDraft(form, draft, { categories, simulateLocked, claudeReady }) {
  const out = { ...form };
  for (const name of ['displayName', 'repoName', 'keywords', 'spec', 'referenceRepo']) if (typeof draft[name] === 'string') out[name] = draft[name];
  out.repoEdited = draft.repoEdited === true;
  out.description = { ...form.description };
  for (const [lang, text] of Object.entries(draft.description ?? {})) if (typeof text === 'string') out.description[lang] = text;
  if (Array.isArray(draft.categories)) out.categories = new Set(draft.categories.filter((c) => categories.includes(c)).slice(0, 3));
  out.actions = { ...form.actions };
  for (const key of Object.keys(form.actions)) if (typeof draft.actions?.[key] === 'boolean') out.actions[key] = draft.actions[key];
  if (!claudeReady && 'claude' in out.actions) out.actions.claude = false;
  if (!simulateLocked && typeof draft.simulate === 'boolean') out.simulate = draft.simulate;
  return out;
}

function readAll() {
  try {
    return freshDrafts(JSON.parse(readPref('drafts') ?? '{}'));
  } catch {
    return {};
  }
}

const writeAll = (all) => writePref('drafts', JSON.stringify(all));

/** { at, form } or null. */
export const readDraft = (key) => readAll()[key] ?? null;
export const saveDraft = (key, form) => writeAll({ ...readAll(), [key]: { at: Date.now(), form: withoutTokens(form) } });

export function dropDraft(key) {
  const { [key]: dropped, ...rest } = readAll();
  writeAll(rest);
}

/** At the start of the app: the drafts of more than 7 days leave the browser. */
export const purgeDrafts = () => readPref('drafts') && writeAll(readAll());
