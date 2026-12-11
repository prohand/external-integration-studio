// Claims (« Je prends X ») read in the community topic of the forum.
// The HTML samples are shaped like real posts of the topic.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimMatches, claimNames, claimsFor, extractClaims, fetchTopicPosts, parseTopicId, postText } from '../src/sources/forum-topic.js';
import { startFakeForum } from './fakes/forum-store.js';

const POSTS = [
  { postNumber: 1, username: 'pierre-gilles', cooked: '<p>Je prends les idées suivantes :</p><ul><li>Philips Hue</li><li>Plex</li></ul>' },
  { postNumber: 39, username: 'lmilcent', cooked: '<p>Je prends Lutron Caséta aussi et je ferais les tests à la reception de mon matériel.</p>' },
  {
    postNumber: 42,
    username: 'guim31',
    cooked:
      '<p>Allez, je me lance aussi ! Je prends :</p><ul><li><strong>Ring</strong> : sonnettes, caméras (à l’aveugle)</li>' +
      '<li><strong>Wake on LAN + Ping (ICMP)</strong> : allumer le PC</li><li>MET Norway (Met.no) : la météo</li>' +
      '<li>tado° (P1 n° 32) : thermostats</li></ul>',
  },
  { postNumber: 58, username: 'prohand', cooked: '<p>Je prends wemo</p>' },
  { postNumber: 62, username: 'Will_71', cooked: '<p>Je prends sonoff, ewelink en local</p>' },
  { postNumber: 95, username: 'prohand', cooked: '<p>Je prends Verisure et Xbox</p>' },
  {
    postNumber: 24,
    username: 'prohand',
    cooked: '<aside class="quote no-group"><div class="title">pierre-gilles:</div><blockquote><p>Forecast.Solar</p></blockquote></aside><p>Je me lance sur celle-ci</p>',
  },
  { postNumber: 227, username: 'prohand', cooked: '<p>J’ai pris accuweather et je suis en train d’en faire une pour FFHandball</p>' },
  {
    postNumber: 224,
    username: 'lmilcent',
    cooked: '<p>Je prends :</p><ul><li>Philips Hue Sync Box (P2 n° 255)<ul><li>Températures, boutons, prises</li></ul></li></ul>',
  },
  { postNumber: 300, username: 'bob', cooked: '<p>Quelqu’un a testé Plex ? Ça m’intéresse.</p>' },
];

const claims = extractClaims(POSTS, { forumUrl: 'https://forum', topicId: 10385 });
const takenBy = (name, repo) => claimsFor(claims, [name, repo ?? `gladys-${name.toLowerCase()}`]).map((c) => c.postNumber);

test('the ways contributors reserve an integration are recognized', () => {
  assert.deepEqual(takenBy('Wemo'), [58]);
  assert.deepEqual(takenBy('Belkin WeMo', 'gladys-belkin-wemo'), [58], 'the claim names part of it');
  assert.deepEqual(takenBy('Verisure'), [95]);
  assert.deepEqual(takenBy('Xbox'), [95]);
  assert.deepEqual(takenBy('eWeLink'), [62]);
  assert.deepEqual(takenBy('Sonoff'), [62]);
  assert.deepEqual(takenBy('Lutron Caséta', 'gladys-lutron-caseta'), [39]);
  assert.deepEqual(takenBy('Ring'), [42]);
  assert.deepEqual(takenBy('Ping'), [42]);
  assert.deepEqual(takenBy('Met.no', 'gladys-met-no'), [42]);
  assert.deepEqual(takenBy('MET Norway', 'gladys-met-norway'), [42]);
  assert.deepEqual(takenBy('tado'), [42]);
  assert.deepEqual(takenBy('Forecast.Solar', 'gladys-forecast-solar'), [24], '« celle-ci » under a quote');
  assert.deepEqual(takenBy('AccuWeather'), [227]);
  assert.deepEqual(takenBy('FFHandball'), [227], 'two claims in one sentence');
});

test('no false alarm: the list of ideas, mentions, longer names, descriptions', () => {
  assert.deepEqual(takenBy('Plex'), [], 'first post and a simple question do not count');
  assert.deepEqual(takenBy('Philips Hue', 'gladys-philips-hue'), [], '« Philips Hue Sync Box » is another one');
  assert.deepEqual(takenBy('Températures', 'gladys-temperatures'), [], 'nested list = description');
  assert.equal(claimMatches('Philips Hue Sync Box', 'Philips Hue'), false);
  assert.equal(claimMatches('wemo', 'Belkin WeMo'), true);
  // « Je prends Legrand Home + Control » is cut on « + »: « Control » alone takes nothing.
  assert.deepEqual(claimNames('Legrand Home + Control'), ['Legrand Home', 'Control']);
  assert.equal(claimMatches('Control', 'Rinnai Control-R'), false);
  assert.equal(claimMatches('cloud', 'WD My Cloud'), false);
  assert.equal(claimMatches('énergie', 'Romande Energie'), false);
  assert.equal(claimMatches('Legrand Home', 'Legrand Home + Control'), true);
});

test('helpers: names of a claim, text of a post, topic link', () => {
  assert.deepEqual(claimNames('Verisure et Xbox'), ['Verisure', 'Xbox']);
  assert.deepEqual(claimNames('MET Norway (Met.no)'), ['MET Norway', 'Met.no']);
  assert.deepEqual(claimNames('tado° (P1 n° 32)'), ['tado°']);
  assert.deepEqual(claimNames('sonoff, ewelink en local'), ['sonoff', 'ewelink']);
  assert.match(postText('<ul><li>A<ul><li>b</li></ul></li></ul>'), /• A\s+◦ b/);
  assert.equal(parseTopicId('https://community.gladysassistant.com/t/integrations-ha/10385/12'), 10385);
  assert.equal(parseTopicId('https://community.gladysassistant.com/t/10385'), 10385);
  assert.equal(parseTopicId(' 10385 '), 10385);
  assert.equal(parseTopicId(''), '');
  assert.equal(parseTopicId('not a link'), null);
});

test('only the new posts of the topic are downloaded', async () => {
  const forum = await startFakeForum({
    posts: Array.from({ length: 45 }, (_, i) => ({ topic_id: 5, post_number: i + 1, raw: i === 30 ? 'Je prends Somfy' : 'Bonjour', username: 'u' })),
  });
  try {
    const config = { forumUrl: forum.url, httpTimeoutMs: 5000 };
    const known = new Map();
    let posts = await fetchTopicPosts(config, 5, known);
    assert.equal(posts.length, 45);
    assert.equal(forum.postsAsked, 43, 'the first page gives 2 posts, the rest in batches');
    assert.deepEqual(claimsFor(extractClaims(posts, { forumUrl: forum.url, topicId: 5 }), ['Somfy']).map((c) => c.postNumber), [31]);

    forum.posts.push({ topic_id: 5, post_number: 46, raw: 'Je prends Velux', username: 'v' });
    posts = await fetchTopicPosts(config, 5, known);
    assert.equal(posts.length, 46);
    assert.equal(forum.postsAsked, 43 + 20, 'the new post and the last ones again (edits), not the whole topic');
  } finally {
    await forum.close();
  }
});

test('the app’s own « Je prends » message is read back correctly', async () => {
  const { reserveBatchMessage } = await import('../src/launch/texts.js');
  const raw = reserveBatchMessage([
    { displayName: 'Navitia', description: { en: 'Next departures of French networks' }, spec: 'Documentation Home Assistant : https://www.home-assistant.io/integrations/navitia/' },
    { displayName: 'Oral-B', description: { fr: 'Intégration Oral-B pour Gladys Assistant.' } },
  ]);
  const cooked = raw
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2">$1</a>')
    .split('\n\n')
    .map((block) => (block.startsWith('- ') ? `<ul>${block.split('\n').map((l) => `<li>${l.slice(2)}</li>`).join('')}</ul>` : `<p>${block}</p>`))
    .join('');
  const claims = extractClaims([{ postNumber: 5, username: 'me', cooked }], { forumUrl: 'f', topicId: 1 });
  assert.deepEqual(claims.map((c) => c.names[0]).sort(), ['Navitia', 'Oral-B']);
  assert.deepEqual(claimsFor(claims, ['Home Assistant']), [], 'the Home Assistant link is not a claim');
});
