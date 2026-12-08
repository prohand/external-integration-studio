import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Cache } from '../src/cache.js';

test('cache keeps a value for its TTL and shares pending loads', async () => {
  let now = 0;
  let calls = 0;
  const cache = new Cache(1000, () => now);
  const loader = async () => ++calls;
  const [a, b] = await Promise.all([cache.get('k', loader), cache.get('k', loader)]);
  assert.equal(a.value, 1);
  assert.equal(b.value, 1);
  now = 500;
  assert.equal((await cache.get('k', loader)).value, 1);
  now = 1500;
  assert.equal((await cache.get('k', loader)).value, 2);
  assert.equal((await cache.get('k', loader, { force: true })).value, 3);
});

test('cache serves the last good value (stale) when a refresh fails', async () => {
  let now = 0;
  const cache = new Cache(1000, () => now);
  await cache.get('k', async () => 'good');
  now = 5000;
  const result = await cache.get('k', async () => {
    throw new Error('down');
  });
  assert.equal(result.value, 'good');
  assert.equal(result.stale, true);
  assert.equal(result.error.message, 'down');
  await assert.rejects(cache.get('other', async () => {
    throw new Error('down');
  }));
});

test('a load running when its entry is cleared does not bring the old value back', async () => {
  const { Cache } = await import('../src/cache.js');
  const cache = new Cache(60_000);
  let release;
  const slow = cache.get('k', () => new Promise((r) => (release = () => r('old'))));
  await new Promise((r) => setImmediate(r)); // the load has started
  cache.clear('k'); // the value changed meanwhile
  release();
  assert.equal((await slow).value, 'old', 'the caller of that load gets its answer');
  assert.equal((await cache.get('k', async () => 'new')).value, 'new', 'the next read loads again');
});

test('clearing one key does not block the loads of the others', async () => {
  const { Cache } = await import('../src/cache.js');
  const cache = new Cache(60_000);
  let calls = 0;
  const b = cache.get('b', async () => `b${++calls}`);
  cache.clear('a');
  assert.equal((await b).value, 'b1');
  assert.equal((await cache.get('b', async () => `b${++calls}`)).value, 'b1', 'stored: not loaded again');
  await assert.rejects(() => cache.get('c', () => { throw new Error('at once'); }), /at once/);
});

test('maxAgeMs loads again a value younger than the TTL but older than asked', async () => {
  let now = 0;
  let calls = 0;
  const cache = new Cache(15 * 60_000, () => now);
  const loader = async () => ++calls;
  await cache.get('k', loader);
  now = 30_000;
  assert.equal((await cache.get('k', loader, { maxAgeMs: 60_000 })).value, 1, 'younger than asked: kept');
  now = 120_000;
  assert.equal((await cache.get('k', loader)).value, 1, 'no maxAgeMs: the TTL decides');
  assert.equal((await cache.get('k', loader, { maxAgeMs: 60_000 })).value, 2, 'older than asked: loaded again');
});
