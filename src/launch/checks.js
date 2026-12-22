// -----------------------------------------------------------------------------
// Re-checks, right before (and while) launching, that nobody took the name:
// the tracker can be 30 minutes late. Sources: tracker board, store catalog,
// forum topics "Intégration externe - X", the claims ("Je prends X") of the
// community topic, and GitHub (the repository must 404).
// -----------------------------------------------------------------------------

import { namesMatch, similarTo, wordCounts } from '../names.js';
import { claimsFor } from '../sources/forum-topic.js';
import { msg } from '../i18n.js';

const LABELS = {
  tracker: msg('Tracker communautaire'),
  store: msg('Store Gladys'),
  forum: msg('Forum'),
  github: msg('GitHub'),
  similar: msg('Intégrations proches'),
};

function result(source, ok, message, link) {
  return { source, label: LABELS[source], ok, message, link: link ?? null };
}

const repoPart = (fullName) => String(fullName ?? '').split('/').pop();

async function safely(source, fn) {
  try {
    return await fn();
  } catch (err) {
    return result(source, null, msg('Vérification impossible : {error}', { error: err.message }));
  }
}

/**
 * @param {object} target - { displayName, repoName, owner, ideaKey, ownRepo, forumUser }
 *   ownRepo: the repository was created by this launch (it may exist).
 *   forumUser: forum account of the person who launches (their own claims do not count).
 * @param {object} deps - { board(), storeIndex(), forumSearch(term), forumMentions(term), forumClaims(), github }
 */
export async function checkName(target, deps) {
  const { displayName, repoName, owner, ideaKey } = target;
  const fullName = owner && repoName ? `${owner}/${repoName}` : null;
  const isOurs = (repo) => fullName && repo && repo.toLowerCase() === fullName.toLowerCase();
  const sameName = (name) => namesMatch(name, displayName) || namesMatch(name, repoName);

  const checks = await Promise.all([
    safely('tracker', async () => {
      const board = await deps.board();
      // « Annoncée sur le forum » by the person who launches: their own « Je prends » (posted
      // when the batch was planned, the tracker saw it before the launch). Not taken.
      const me = String(target.forumUser ?? '').toLowerCase();
      const ownClaim = (item) => Boolean(me && !item.repo && item.claim?.username.toLowerCase() === me);
      const matching = [...board.columns.exists, ...board.columns.progress].filter(
        (item) => !isOurs(item.repo) && (item.key === ideaKey || sameName(item.name) || sameName(item.gladysName) || (item.repo && sameName(repoPart(item.repo)))),
      );
      const taken = matching.filter((item) => !ownClaim(item));
      if (taken.length) {
        const t = taken[0];
        return result('tracker', false, msg('« {name} » : {status}', { name: t.name, status: t.status }), t.repo ? `https://github.com/${t.repo}` : t.docUrl);
      }
      const mine = matching.find(ownClaim);
      if (mine) return result('tracker', true, msg('Annoncée par vous sur le forum (n° {post})', { post: mine.claim.postNumber }));
      return result('tracker', true, msg('Libre dans le tracker'));
    }),

    safely('store', async () => {
      const index = await deps.storeIndex();
      const hit = index.find(
        (e) =>
          !isOurs(e.slug) &&
          (sameName(e.name) || sameName(repoPart(e.slug)) || e.keywords.some((k) => namesMatch(k, displayName))),
      );
      return hit
        ? result('store', false, msg('Déjà dans le store : « {name} » ({slug})', { name: hit.name, slug: hit.slug }), hit.repoUrl)
        : result('store', true, msg('Absente du store'));
    }),

    safely('forum', async () => {
      const [topics, mentions, claims] = await Promise.all([
        deps.forumSearch(displayName),
        deps.forumMentions ? deps.forumMentions(displayName) : [],
        deps.forumClaims ? deps.forumClaims() : [],
      ]);
      const hit = topics.find((t) => sameName(t.name));
      if (hit) return result('forum', false, msg('Sujet existant : « {title} »', { title: hit.title }), hit.url);

      // "Je prends X" in the community topic: taken, unless by the person who launches.
      const me = String(target.forumUser ?? '').toLowerCase();
      const taken = claimsFor(claims, [displayName, repoName]);
      const others = taken.filter((c) => !me || c.username.toLowerCase() !== me);
      const describe = (c) => {
        const vars = { text: c.text, user: c.username, post: c.postNumber, date: String(c.createdAt ?? '').slice(0, 10) };
        return c.createdAt ? msg('« {text} » par {user} au n° {post} ({date})', vars) : msg('« {text} » par {user} au n° {post}', vars);
      };
      if (others.length) {
        const check = result('forum', false, msg('Réservée dans le sujet du forum : {claim}', { claim: describe(others[0]) }), others[0].url);
        if (others.length > 1) check.notes = others.slice(1, 4).map((c) => ({ text: msg('Aussi : {other}', { other: describe(c) }), link: c.url }));
        return check;
      }
      const check = taken.length
        ? result('forum', true, msg('Réservée par vous dans le sujet du forum (n° {post})', { post: taken[0].postNumber }), taken[0].url)
        : result('forum', true, msg('Aucun sujet « Intégration externe » ni « Je prends » à ce nom'));
      // Other mentions in the community topic: to read.
      const claimed = new Set(taken.map((c) => c.postNumber));
      const unread = mentions.filter((m) => !claimed.has(m.postNumber));
      if (unread.length && !taken.length) {
        check.notes = unread.slice(0, 3).map((m) => {
          const vars = { post: m.postNumber, user: m.username, date: m.createdAt?.slice(0, 10), excerpt: m.excerpt };
          return {
            text: m.createdAt ? msg('Citée au n° {post} par {user} ({date}) : {excerpt}', vars) : msg('Citée au n° {post} par {user} : {excerpt}', vars),
            link: m.url,
          };
        });
        check.message = msg('Aucune réservation à ce nom, mais citée {count} fois dans le sujet des intégrations : à vérifier', { count: unread.length });
      }
      return check;
    }),

    // Same brand or acronym as an integration already made or in progress, under another
    // name (« DSMR Reader » / « DSMR Smart Meter »): not taken, but to check before launching.
    safely('similar', async () => {
      // Only a warning: a source out of reach does not make the name « unknown » (the other checks say it).
      const sources = await Promise.all([deps.board(), deps.storeIndex()]).catch(() => null);
      if (!sources) return result('similar', true, msg('Non vérifié (tracker ou store injoignable)'));
      const [board, index] = sources;
      const { exists, progress, free } = board.columns;
      const counts = wordCounts([...exists, ...progress, ...free].map((i) => i.name).concat(index.map((e) => e.name)));
      const seen = new Set();
      const candidates = [
        ...[...exists, ...progress]
          // An archived or deleted integration does not stop doing it again.
          .filter((i) => i.key !== ideaKey && !isOurs(i.repo) && !sameName(i.name) && !/archiv|d[ée]pr[ée]ci|supprim/i.test(String(i.status ?? '')))
          .map((i) => ({ name: i.name, where: msg('tracker : {status}', { status: i.status }), link: i.repo ? `https://github.com/${i.repo}` : i.docUrl })),
        ...index.filter((e) => !isOurs(e.slug) && !sameName(e.name)).map((e) => ({ name: e.name, where: 'store', link: e.repoUrl })),
      ].filter((c) => {
        const key = c.name.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const close = similarTo(displayName, candidates, counts);
      if (!close.length) return result('similar', true, msg('Aucune intégration au même sigle ou à la même marque'));
      const nearest = { name: close[0].name, where: close[0].where };
      const check = result('similar', true, msg('Proche de « {name} » ({where}) : vérifiez que ce n’est pas la même chose', nearest), close[0].link);
      check.warn = true;
      check.close = nearest; // for the launch step's message (« Nom libre, mais proche de … »)
      if (close.length > 1) check.notes = close.slice(1, 4).map((c) => ({ text: msg('Aussi : « {name} » ({where})', c), link: c.link }));
      return check;
    }),

    safely('github', async () => {
      if (!fullName) return result('github', null, msg('Compte GitHub cible non réglé (page Réglages)'));
      const exists = await deps.github.exists(`/repos/${fullName}`);
      if (!exists) return result('github', true, msg('{repo} est disponible', { repo: fullName }));
      if (target.ownRepo) return result('github', true, msg('{repo} a été créé par ce lancement', { repo: fullName }), `https://github.com/${fullName}`);
      return result('github', false, msg('Le dépôt {repo} existe déjà', { repo: fullName }), `https://github.com/${fullName}`);
    }),
  ]);

  return {
    checks,
    conflicts: checks.filter((c) => c.ok === false).length,
    unknown: checks.filter((c) => c.ok === null).length,
    mentions: checks.filter((c) => !c.warn).reduce((n, c) => n + (c.notes?.length ?? 0), 0),
    // Close to an integration already made or in progress (same brand or acronym).
    similar: checks.filter((c) => c.warn).length,
    free: checks.every((c) => c.ok === true),
  };
}
