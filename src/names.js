// -----------------------------------------------------------------------------
// Name helpers: comparison keys (lowercase, no accents, no punctuation) and
// repository slugs.
// -----------------------------------------------------------------------------

/** Lowercase, accent-free, alphanumeric-only key: "Météo-France" -> "meteofrance". */
export function normalizeName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

// Words that do not identify an integration ("gladys-airplay" == "AirPlay").
const NOISE_WORDS = new Set(['gladys', 'assistant', 'integration', 'integrations', 'plugin', 'service']);

function words(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Comparison keys of a name: the full key, plus the key without the noise
 * words (so "gladys-google-cast" matches "Google Cast").
 */
export function nameKeys(value) {
  const keys = new Set();
  const full = normalizeName(value);
  if (full) keys.add(full);
  const meaningful = words(value).filter((w) => !NOISE_WORDS.has(w)).join('');
  if (meaningful) keys.add(meaningful);
  return [...keys];
}

/** True when two names (or any of their keywords) designate the same thing. */
export function namesMatch(a, b) {
  const keysA = new Set(nameKeys(a));
  return nameKeys(b).some((key) => keysA.has(key));
}

// Words too common to tell two integrations apart (« DSMR Reader » and « DSMR Smart
// Meter » are close because of « dsmr », not « reader » or « meter »).
const GENERIC_WORDS = new Set([
  ...NOISE_WORDS,
  'the', 'and', 'for', 'with', 'des', 'les', 'pour', 'avec', 'une', 'par', 'sur', 'aux', 'via',
  'home', 'smart', 'api', 'cloud', 'local', 'app', 'web', 'online', 'connect', 'connected', 'hub', 'bridge', 'box',
  'device', 'devices', 'sensor', 'sensors', 'control', 'remote', 'system', 'systems', 'manager', 'monitor', 'reader',
  'meter', 'meters', 'server', 'network', 'data', 'info', 'energy', 'energie', 'electricity', 'electricite', 'power',
  'solar', 'france', 'french', 'nas', 'car', 'new', 'pro', 'plus', 'mini', 'lite', 'gas', 'gaz', 'water', 'eau',
  // Kinds of integration (many different services share them).
  'meteo', 'weather', 'transport', 'transports', 'bus', 'train', 'calendar', 'calendrier', 'alarm', 'alarme', 'camera',
  'cameras', 'light', 'lights', 'lumiere', 'thermostat', 'thermostats', 'vacuum', 'aspirateur', 'music', 'musique',
  'radio', 'garage', 'door', 'porte', 'lock', 'pool', 'piscine', 'garden', 'jardin', 'air', 'quality', 'qualite',
  'tracking', 'suivi', 'colis', 'parcel', 'notifications', 'notification', 'sms', 'mail', 'email', 'printer',
  'imprimante', 'inverter', 'onduleur', 'battery', 'batterie', 'charger', 'charging', 'recharge', 'bank', 'banque',
]);

/** Words that can tell an integration apart: brands, acronyms (3 letters or more, or with a digit). */
export function distinctiveWords(value) {
  return [...new Set(words(value).filter((w) => (w.length >= 3 || /\d/.test(w)) && !GENERIC_WORDS.has(w)))];
}

// Not a brand, even first in a name.
const NOT_BRAND = new Set(['world', 'green', 'open', 'my', 'universal', 'general', 'national', 'city', 'ville']);

/**
 * The brand of a name: its first word, when it can be one (3 letters or more, not a
 * generic word). « DSMR Reader » -> dsmr, « Smart Meter Texas » -> null, « 1-Wire » -> null.
 */
export function brandWord(value) {
  const first = String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .find((w) => !NOISE_WORDS.has(w));
  if (!first || first.length < 3 || !/[a-z]/.test(first) || GENERIC_WORDS.has(first) || NOT_BRAND.has(first)) return null;
  return first;
}

/** How many of `names` use each distinctive word (a word in many names tells nothing). */
export function wordCounts(names) {
  const counts = new Map();
  for (const name of names) for (const w of distinctiveWords(name)) counts.set(w, (counts.get(w) ?? 0) + 1);
  return counts;
}

/**
 * Integrations close to `name`: they share a distinctive word that few names use
 * (at most `maxShare` in `counts`). [{ ...candidate, word }]
 */
export function similarTo(name, candidates, counts, { maxShare = 4 } = {}) {
  const mine = distinctiveWords(name).filter((w) => (counts.get(w) ?? 0) <= maxShare);
  if (!mine.length) return [];
  const out = [];
  for (const candidate of candidates) {
    const theirs = new Set(distinctiveWords(candidate.name));
    const word = mine.find((w) => theirs.has(w));
    if (word) out.push({ ...candidate, word });
  }
  return out;
}

/** Repository slug: "Météo France (Vigilance)" -> "meteo-france-vigilance". */
export function slugify(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

/** Default repository name for an integration: "gladys-" + slug. */
export function defaultRepoName(displayName) {
  const slug = slugify(displayName).replace(/^gladys-/, '');
  return slug ? `gladys-${slug}` : 'gladys-';
}

/** True when a repository name can be the name of its Docker image (« gladys- », « gladys-a..b »: no). */
export function isImageName(name) {
  return /^[a-z0-9]+(?:(?:\.|__?|-+)[a-z0-9]+)*$/.test(String(name ?? '').toLowerCase());
}

/** GitHub repository name rules (simplified, conservative). */
export function isValidRepoName(name) {
  return (
    typeof name === 'string' &&
    name.length >= 1 &&
    name.length <= 100 &&
    /^[A-Za-z0-9._-]+$/.test(name) &&
    !/^\.+$/.test(name) &&
    !name.endsWith('.git')
  );
}
