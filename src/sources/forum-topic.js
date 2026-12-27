// -----------------------------------------------------------------------------
// Community topic of the forum (the list of integration ideas): who took what.
//
// Contributors reserve an integration with a reply such as "Je prends wemo",
// "Je prends Verisure et Xbox" or "Je prends :" followed by a list (one item per
// integration, "Ring : sonnettes, caméras…"). This module downloads the replies
// (public, incremental: only the new ones), finds these claims, and tells if a
// name was taken. The first post (the list of ideas itself) is ignored.
// -----------------------------------------------------------------------------

import { fetchJson } from '../http.js';
import { distinctiveWords, namesMatch } from '../names.js';

// A reply that reserves something.
const CLAIM = new RegExp(
  [
    String.raw`\bje\s+(?:re)?prends\b`,
    String.raw`\bj['’]ai\s+pris\b`,
    String.raw`\bje\s+me\s+lance\s+sur\b`,
    String.raw`\bje\s+m['’]occupe\s+d[eu]\b`,
    String.raw`\bje\s+suis\s+(?:d[ée]j[àa]\s+)?sur\b`,
    String.raw`\bje\s+travaille\s+(?:actuellement\s+|d[ée]j[àa]\s+)?sur\b`,
    String.raw`\bje\s+suis\s+en\s+train\s+d['’]en\s+faire\s+une\s+pour\b`,
    String.raw`\bi(?:\s+will|['’]ll)\s+take\b`,
    String.raw`\bi\s+take\b`,
    String.raw`\bi['’]m\s+(?:taking|(?:already\s+)?working\s+on)\b`,
  ].join('|'),
  'i',
);
const CLAIM_ALL = new RegExp(CLAIM.source, 'gi');
// "Je me lance sur celle-ci" under a quote: the quote names it.
const THIS_ONE = /^(?:celle|celui|ça|cela|elle|this one|it)(?:-ci|-là)?\b/i;
const BATCH = 20; // post ids per request (Discourse limit)
const RECENT = 20; // last posts read again each time (edits)

/**
 * HTML of a post -> plain text. Items of a top-level list on their own lines
 * prefixed "• ", items of nested lists (descriptions) prefixed "◦ ".
 */
export function postText(cooked) {
  let depth = 0;
  return String(cooked ?? '')
    // Quotes of other posts: kept on lines prefixed "> "; link previews dropped.
    .replace(/<aside\b[^>]*class="[^"]*\bquote\b[^"]*"[^>]*>[\s\S]*?<blockquote>([\s\S]*?)<\/blockquote>[\s\S]*?<\/aside>/gi, (all, inner) =>
      `\n> ${inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}\n`,
    )
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, ' ')
    // List written with blank lines between its items: « <li>\n<p>Ring</p> ».
    .replace(/(<li\b[^>]*>)\s*<p\b[^>]*>/gi, '$1')
    .replace(/<(\/?)(ul|ol)\b[^>]*>|<li\b[^>]*>/gi, (tag, closing, list) => {
      if (list) {
        depth = Math.max(0, depth + (closing ? -1 : 1));
        return '\n';
      }
      return depth > 1 ? '\n◦ ' : '\n• ';
    })
    .replace(/<\/(p|li|div|h\d)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/[ \t]+/g, ' ');
}

/** Words of a text, for whole-word search: "Wake on LAN + Ping" -> " wake on lan ping ". */
export function wordKey(value) {
  const key = String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return key ? ` ${key} ` : '';
}

/**
 * Claims of one post: the text that names what is taken.
 *   - "Je prends X et Y" : the rest of the sentence;
 *   - "Je prends :" + list : the head of each item (before " : ", " — "…).
 * Returns [] for a post that reserves nothing.
 */
export function claimsOfPost(text) {
  if (!CLAIM.test(text.replace(/^> .*$/gm, ''))) return [];
  const out = [];
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  let quote = null;
  for (const line of lines) {
    if (line.startsWith('> ')) {
      quote = line.slice(2).trim();
      continue;
    }
    if (line.startsWith('• ')) {
      // "Ring : sonnettes…", "tado° (P1 n° 32) : thermostats…", "Kodi"
      const head = line.slice(2).split(/\s+[:—–]\s+|\s*:\s+|\s+-\s+/)[0];
      if (head && head.length <= 80) out.push(head);
      continue;
    }
    // Each "je prends …" of the line: what follows, up to the next one or the end of the sentence.
    const matches = [...line.matchAll(CLAIM_ALL)];
    matches.forEach((match, i) => {
      const end = matches[i + 1]?.index ?? line.length;
      // "Je prends : Oral-B" on one line: what follows the colon.
      let rest = line
        .slice(match.index + match[0].length, end)
        .replace(/^\s*:\s*/, '')
        .split(/[.!?;]\s|[.!?;]$/)[0];
      // "… sur une autre intégration : Busch & Jäger free@home - un système…"
      const intro = /^\s*une\s+(?:autre\s+|nouvelle\s+)?int[ée]gration\s*:\s*(.+)$/i.exec(rest);
      rest = intro ? intro[1].split(/\s+[-—–]\s+/)[0] : rest.split(/\s:\s*|:$/)[0];
      rest = rest.replace(/\s+(?:et|and)\s*$/i, '').trim();
      const named = THIS_ONE.test(rest) && quote ? quote : rest;
      if (named.length >= 2) out.push(named.slice(0, 200));
    });
  }
  return out;
}

// Words around a name that say nothing about it ("ewelink en local", "Lutron aussi").
const FILLER = /\s+(?:aussi|également|egalement|en local|en cloud|en bêta|en beta|encore libres?|si possible|de mon côté|pour commencer|pour ma part|pour l['’]instant|pour le moment|du coup|donc|ce soir|ce week-?end|cette semaine|on my end|!+)$/i;
// … and before it (« la Freebox », « aussi l’intégration de Netatmo »).
const LEAD = /^(?:(?:aussi|également|egalement|donc|les?|la|une?|du|des?|the|int[ée]grations?|integrations?)\s+|[ld]['’]\s*)/i;
const NOISE = new Set(['gladys', 'integration', 'integrations', 'externe', 'external']);

/**
 * Names in a claim: "Verisure et Xbox" -> [Verisure, Xbox];
 * "MET Norway (Met.no)" -> [MET Norway, Met.no]; "tado° (P1 n° 32)" -> [tado°];
 * "la Freebox" -> [la Freebox, Freebox].
 */
export function claimNames(text) {
  const out = [];
  const aliases = [];
  const main = String(text ?? '').replace(/\(([^)]*)\)/g, (all, inner) => {
    if (!/aveugle|\bP\d|n°|%|\d{2,}|home assistant/i.test(inner)) aliases.push(inner);
    return ' ';
  });
  for (const part of [main, ...aliases].flatMap((t) => t.split(/\s*(?:,|\/|\+|&|\bet\b|\band\b)\s*/i))) {
    let name = part.trim();
    while (FILLER.test(name)) name = name.replace(FILLER, '');
    if (name.length >= 2 && name.length <= 60) out.push(name);
    let bare = name;
    while (LEAD.test(bare)) bare = bare.replace(LEAD, '');
    // Both are kept: « La Poste » is a name too.
    if (bare !== name && bare.length >= 2 && bare.length <= 60) out.push(bare);
  }
  return out;
}

const tokens = (value) => wordKey(value).trim().split(' ').filter((w) => w && !NOISE.has(w));

/**
 * True when a claimed name designates the integration: same name, or every
 * word of the claim is in the integration name ("wemo" for "Belkin WeMo").
 * Not the other way round: "Philips Hue Sync Box" does not take "Philips Hue".
 */
export function claimMatches(claimed, name) {
  if (namesMatch(claimed, name)) return true;
  const words = tokens(claimed);
  // One generic word left alone by the split (« Control » of « Legrand Home + Control »)
  // names nothing: it must not take « Rinnai Control-R ».
  if (words.length === 1 && !distinctiveWords(claimed).length) return false;
  const target = new Set(tokens(name));
  return words.length > 0 && words.some((w) => w.length >= 3) && words.every((w) => target.has(w));
}

/**
 * Claims that name one of `names` (display name, repository name).
 * @param {Array} claims - from extractClaims()
 */
export function claimsFor(claims, names) {
  const wanted = names.map((n) => String(n ?? '').replace(/^gladys[-_ ]/i, '')).filter((n) => n.trim().length >= 2);
  if (!wanted.length) return [];
  return claims.filter((c) => c.names.some((claimed) => wanted.some((n) => claimMatches(claimed, n))));
}

/** Every claim of the topic, newest first. */
export function extractClaims(posts, { forumUrl, topicId }) {
  const claims = [];
  for (const post of posts) {
    if (post.postNumber <= 1) continue;
    for (const text of claimsOfPost(postText(post.cooked))) {
      claims.push({
        text,
        names: claimNames(text),
        postNumber: post.postNumber,
        username: post.username,
        createdAt: post.createdAt,
        url: `${forumUrl}/t/${topicId}/${post.postNumber}`,
      });
    }
  }
  return claims.sort((a, b) => b.postNumber - a.postNumber);
}

const toPost = (p) => ({
  id: p.id,
  postNumber: p.post_number,
  username: p.username ?? '',
  createdAt: p.created_at ?? null,
  cooked: p.cooked ?? '',
});

/**
 * Downloads the posts of the topic. `known` (Map id -> post) keeps the posts
 * already downloaded: only the new ones are asked for.
 */
export async function fetchTopicPosts(config, topicId, known = new Map()) {
  const opts = { timeoutMs: config.httpTimeoutMs, headers: { 'accept-language': 'fr' } };
  const topic = await fetchJson(`${config.forumUrl}/t/${topicId}.json`, opts);
  for (const p of topic?.post_stream?.posts ?? []) known.set(p.id, toPost(p));
  const ids = topic?.post_stream?.stream ?? [];
  // New posts, plus the last ones again: a reply edited later (a « Je prends »
  // added to it, or our own announcement appended to our last reply) is read again.
  const recent = new Set(ids.slice(-RECENT));
  const missing = ids.filter((id) => !known.has(id) || recent.has(id));
  for (let i = 0; i < missing.length; i += BATCH) {
    const query = missing
      .slice(i, i + BATCH)
      .map((id) => `post_ids[]=${encodeURIComponent(id)}`)
      .join('&');
    const page = await fetchJson(`${config.forumUrl}/t/${topicId}/posts.json?${query}`, opts);
    for (const p of page?.post_stream?.posts ?? []) known.set(p.id, toPost(p));
  }
  const wanted = new Set(ids);
  return [...known.values()].filter((p) => wanted.has(p.id)).sort((a, b) => a.postNumber - b.postNumber);
}

/** "https://forum/t/slug/10385/12", "/t/10385", "10385" -> 10385; '' -> ''; null when invalid. */
export function parseTopicId(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  if (/^\d{1,9}$/.test(text)) return Number(text);
  const match = /^https?:\/\/[^/\s]+\/t\/(?:[^/\s]+\/)?(\d{1,9})(?:\/\d+)?\/?(?:[?#].*)?$/i.exec(text);
  return match ? Number(match[1]) : null;
}
