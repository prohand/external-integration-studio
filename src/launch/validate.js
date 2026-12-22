// -----------------------------------------------------------------------------
// Validation of the launch form (same rules as the store validator).
// -----------------------------------------------------------------------------

import { STORE_CATEGORY_KEYS } from '../categories.js';
import { isImageName, isValidRepoName } from '../names.js';
import { isGladysRepoName } from '../github.js';
import { ApiError } from '../web.js';
import { OPTIONS } from './steps.js';
import { parseReferenceRepo } from './reference.js';
import { msg } from '../i18n.js';

export const LANGS = ['fr', 'en', 'de', 'es'];
export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 100;

export function parseKeywords(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(',');
  return [...new Set(list.map((k) => String(k).replace(/\s+/g, ' ').trim()).filter(Boolean))];
}

/** Returns a clean launch request, or throws ApiError(400) listing every problem. */
export function validateLaunch(body) {
  const errors = {};
  const displayName = String(body.displayName ?? '').replace(/\s+/g, ' ').trim();
  // The store refuses more than 30 characters (manifest.name).
  if (displayName.length < 2 || displayName.length > 30) errors.displayName = msg('De 2 à 30 caractères (règle du store Gladys).');

  const repoName = String(body.repoName ?? '').trim();
  if (!isValidRepoName(repoName)) {
    errors.repoName = msg('Lettres, chiffres, points, tirets et soulignés seulement (100 caractères au plus).');
  } else if (!isGladysRepoName(repoName)) {
    // Security rule of the app: it only works on gladys-… repositories.
    errors.repoName = msg('Le nom du dépôt doit commencer par gladys- (l’appli ne travaille que sur les dépôts gladys-…).');
  } else if (!isImageName(repoName)) {
    // Refused by the registry otherwise, but only at the release.
    errors.repoName = msg('Ce nom sert aussi à l’image Docker : il doit finir par une lettre ou un chiffre, sans point ni souligné à côté d’un autre signe.');
  }

  const description = {};
  for (const lang of LANGS) {
    const text = String(body.description?.[lang] ?? '').replace(/\s+/g, ' ').trim();
    description[lang] = text;
    if (text.length < DESCRIPTION_MIN || text.length > DESCRIPTION_MAX) {
      errors[`description.${lang}`] = msg('De {min} à {max} caractères (actuellement {length}).', { min: DESCRIPTION_MIN, max: DESCRIPTION_MAX, length: text.length });
    }
  }

  const categories = [...new Set(Array.isArray(body.categories) ? body.categories : [])];
  if (categories.length < 1 || categories.length > 3 || categories.some((c) => !STORE_CATEGORY_KEYS.includes(c))) {
    errors.categories = msg('Choisissez de 1 à 3 catégories.');
  }

  const keywords = parseKeywords(body.keywords);
  if (keywords.length > 10 || keywords.some((k) => k.length < 2 || k.length > 40)) {
    errors.keywords = msg('10 mots-clés au plus, de 2 à 40 caractères chacun.');
  }

  const spec = String(body.spec ?? '').replace(/\r\n?/g, '\n');
  if (spec.length > 20_000) errors.spec = msg('20 000 caractères au plus.');

  const actions = {};
  // Not given: the option's default (on, unless the option says default: false).
  for (const { key, default: on = true } of OPTIONS) {
    const value = body.actions?.[key];
    actions[key] = value === undefined ? on : value !== false;
  }

  const ideaKey = body.ideaKey ? String(body.ideaKey).slice(0, 120) : null;

  // undefined = the Réglages value; '' = none (template CI + config file).
  let referenceRepo;
  if (body.referenceRepo !== undefined && body.referenceRepo !== null) {
    referenceRepo = parseReferenceRepo(body.referenceRepo);
    if (referenceRepo === null) errors.referenceRepo = msg('Écrivez propriétaire/dépôt d’un dépôt gladys-… (ex. mon-compte/gladys-mon-integration).');
  }

  if (Object.keys(errors).length) {
    throw new ApiError(400, msg('Le formulaire contient des erreurs.'), errors);
  }
  return {
    ideaKey,
    displayName,
    repoName,
    description,
    categories,
    keywords,
    spec,
    actions,
    referenceRepo,
    simulate: body.simulate === true,
    autoFilled: body.autoFilled === true,
  };
}
