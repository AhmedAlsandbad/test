/**
 * Ad Spy — API end-to-end tests.
 *
 * Runs against a live server and a real Postgres, so it covers what unit tests
 * cannot: session handling, SQL scoping, and the authorization boundaries
 * between two real accounts.
 *
 *   npm run test:e2e:api
 *
 * Requires the app on BASE_URL (default http://localhost:3000) with a migrated,
 * seeded database. The suite creates and cleans up only its own rows.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const PASSWORD = 'demo1234';
const USER_A = process.env.E2E_USER_A ?? 'marketer1@makhazen.sa';
const USER_B = process.env.E2E_USER_B ?? 'marketer2@makhazen.sa';
const ADMIN = process.env.E2E_ADMIN ?? 'admin@makhazen.sa';

/** Marks rows this suite created so cleanup never touches real data. */
const TAG = `e2e-${Date.now()}`;

async function login(email) {
  const response = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const setCookie = response.headers.get('set-cookie');
  assert.ok(response.ok, `login failed for ${email}`);
  assert.ok(setCookie, 'login did not set a session cookie');
  return setCookie.split(';')[0];
}

/** Thin fetch wrapper that carries a session cookie and parses the envelope. */
function client(cookie) {
  return async (path, init = {}) => {
    const response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
        ...(init.headers ?? {}),
      },
    });
    let body = null;
    try {
      body = await response.json();
    } catch {
      // Some responses (redirects, empty deletes) legitimately have no body.
    }
    return { status: response.status, ok: response.ok, body };
  };
}

let asA;
let asB;
let asAdmin;
let anon;
const createdSavedIds = [];
const createdCollectionIds = [];
const createdCompetitorIds = [];

before(async () => {
  asA = client(await login(USER_A));
  asB = client(await login(USER_B));
  asAdmin = client(await login(ADMIN));
  anon = client(null);
});

after(async () => {
  // Remove only what this run created, so the suite is safe to re-run and
  // leaves the demo data untouched.
  for (const id of createdSavedIds) await asA(`/api/ad-spy/saved?id=${id}`, { method: 'DELETE' });
  for (const id of createdCollectionIds) {
    await asA(`/api/ad-spy/collections?id=${id}`, { method: 'DELETE' });
  }
  for (const id of createdCompetitorIds) {
    await asA(`/api/ad-spy/competitors?id=${id}`, { method: 'DELETE' });
  }
});

describe('authentication boundary', () => {
  const endpoints = [
    '/api/ad-spy/search?q=test',
    '/api/ad-spy/saved',
    '/api/ad-spy/collections',
    '/api/ad-spy/competitors',
    '/api/ad-spy/history',
    '/api/ad-spy/status',
  ];

  for (const path of endpoints) {
    test(`${path} requires a session`, async () => {
      const { status } = await anon(path);
      assert.equal(status, 401);
    });
  }

  test('a wrong password is rejected without revealing whether the account exists', async () => {
    const wrongPassword = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: USER_A, password: 'not-the-password' }),
    });
    const unknownAccount = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@makhazen.sa', password: PASSWORD }),
    });

    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownAccount.status, 401);
    // Identical messages, so the endpoint cannot be used to enumerate accounts.
    assert.deepEqual(await wrongPassword.json(), await unknownAccount.json());
  });
});

describe('provider status and search', () => {
  test('every provider reports one of the four honest states', async () => {
    const { body } = await asA('/api/ad-spy/status');
    const valid = ['CONNECTED', 'LIMITED', 'LINK_ONLY', 'INTEGRATION_REQUIRED'];
    assert.equal(body.data.providers.length, 4);
    for (const provider of body.data.providers) {
      assert.ok(valid.includes(provider.status), `${provider.provider}: ${provider.status}`);
      assert.ok(provider.labelAr.length > 0);
    }
  });

  test('a search returns one entry per provider with a usable source URL', async () => {
    const { body } = await asA('/api/ad-spy/search?q=wireless%20earbuds');
    assert.equal(body.data.sources.length, 4);

    for (const source of body.data.sources) {
      assert.ok(source.sourceUrl.startsWith('https://'), source.provider);
      // A source with no real results must explain itself.
      if (source.results.length === 0) assert.ok(source.message, source.provider);
    }
  });

  test('ad sources return deep links into the official tools and no fabricated ads', async () => {
    const { body } = await asA('/api/ad-spy/search?q=wireless%20earbuds&country=AE');
    const byId = Object.fromEntries(body.data.sources.map((s) => [s.provider, s]));

    const meta = new URL(byId.meta_ads.sourceUrl);
    assert.equal(meta.host, 'www.facebook.com');
    assert.equal(meta.searchParams.get('country'), 'AE');
    assert.equal(meta.searchParams.get('q'), 'wireless earbuds');
    assert.deepEqual(byId.meta_ads.results, []);

    assert.equal(new URL(byId.tiktok_ads.sourceUrl).host, 'ads.tiktok.com');
    assert.deepEqual(byId.tiktok_ads.results, []);

    assert.equal(new URL(byId.tiktok_videos.sourceUrl).host, 'www.tiktok.com');
    assert.deepEqual(byId.tiktok_videos.results, []);
  });

  test('an Arabic query survives the round trip', async () => {
    const { body } = await asA(
      `/api/ad-spy/search?q=${encodeURIComponent('سماعات لاسلكية')}`,
    );
    assert.equal(body.data.query, 'سماعات لاسلكية');
    const meta = body.data.sources.find((s) => s.provider === 'meta_ads');
    assert.equal(new URL(meta.sourceUrl).searchParams.get('q'), 'سماعات لاسلكية');
  });

  test('one source never blocks the others', async () => {
    // Whatever the image source is doing, the ad sources still answer.
    const { body } = await asA('/api/ad-spy/search?q=test');
    const adSources = body.data.sources.filter((s) => s.provider !== 'product_images');
    assert.equal(adSources.length, 3);
    for (const source of adSources) assert.equal(source.status, 'LINK_ONLY');
  });
});

describe('input validation', () => {
  const cases = [
    ['empty query', '/api/ad-spy/search?q='],
    ['very long query', `/api/ad-spy/search?q=${'a'.repeat(3000)}`],
    ['unsupported country', '/api/ad-spy/search?q=x&country=ZZ'],
    ['unknown provider filter', '/api/ad-spy/search?q=x&providers=%3Cscript%3E'],
    ['junk period', '/api/ad-spy/search?q=x&period=abc'],
  ];

  for (const [name, path] of cases) {
    test(`${name} degrades gracefully instead of erroring`, async () => {
      const { status } = await asA(path);
      assert.equal(status, 200);
    });
  }

  test('an unsupported country falls back to Saudi Arabia', async () => {
    const { body } = await asA('/api/ad-spy/search?q=x&country=ZZ');
    const meta = body.data.sources.find((s) => s.provider === 'meta_ads');
    assert.equal(new URL(meta.sourceUrl).searchParams.get('country'), 'SA');
  });

  test('a save with an unknown provider is rejected', async () => {
    const { status } = await asA('/api/ad-spy/saved', {
      method: 'POST',
      body: JSON.stringify({
        provider: 'kalodata',
        externalId: 'x',
        sourceUrl: 'https://example.test/',
      }),
    });
    assert.equal(status, 400);
  });

  test('a non-http source URL is rejected', async () => {
    for (const sourceUrl of ['javascript:alert(1)', 'data:text/html,x', 'not-a-url']) {
      const { status } = await asA('/api/ad-spy/saved', {
        method: 'POST',
        body: JSON.stringify({ provider: 'meta_ads', externalId: 'x', sourceUrl }),
      });
      assert.equal(status, 400, sourceUrl);
    }
  });

  test('malformed JSON is rejected', async () => {
    const { status } = await asA('/api/ad-spy/collections', {
      method: 'POST',
      body: '{not json',
    });
    assert.equal(status, 400);
  });

  test('an invalid id is rejected', async () => {
    const { status } = await asA('/api/ad-spy/saved?id=abc', { method: 'DELETE' });
    assert.equal(status, 400);
  });
});

describe('saving, collections and history persist', () => {
  test('a saved creative round-trips through the database', async () => {
    const externalId = `${TAG}-saved-1`;
    const created = await asA('/api/ad-spy/saved', {
      method: 'POST',
      body: JSON.stringify({
        provider: 'product_images',
        externalId,
        sourceUrl: 'https://images.example.test/photos/1',
        title: 'Wireless earbuds on a wooden desk',
        advertiser: `${TAG} Sara`,
        license: 'CC-BY 4.0',
        mediaType: 'image',
      }),
    });
    assert.equal(created.status, 200);
    createdSavedIds.push(created.body.data.saved.id);

    const listed = await asA('/api/ad-spy/saved');
    const found = listed.body.data.items.find((i) => i.externalId === externalId);
    assert.ok(found, 'saved creative was not returned by a fresh read');
    assert.equal(found.license, 'CC-BY 4.0');
    assert.equal(found.provider, 'product_images');
  });

  test('saving the same creative twice does not duplicate it', async () => {
    const externalId = `${TAG}-saved-dupe`;
    const payload = {
      provider: 'product_images',
      externalId,
      sourceUrl: 'https://images.example.test/photos/2',
    };

    const first = await asA('/api/ad-spy/saved', { method: 'POST', body: JSON.stringify(payload) });
    const second = await asA('/api/ad-spy/saved', { method: 'POST', body: JSON.stringify(payload) });
    createdSavedIds.push(first.body.data.saved.id);

    assert.equal(first.body.data.saved.id, second.body.data.saved.id);
    const listed = await asA('/api/ad-spy/saved');
    const matches = listed.body.data.items.filter((i) => i.externalId === externalId);
    assert.equal(matches.length, 1);
  });

  test('a collection is created, filled, and reports its count', async () => {
    const name = `${TAG} Testing Ideas`;
    const collection = await asA('/api/ad-spy/collections', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    assert.equal(collection.status, 200);
    const collectionId = collection.body.data.collection.id;
    createdCollectionIds.push(collectionId);

    const saved = await asA('/api/ad-spy/saved', {
      method: 'POST',
      body: JSON.stringify({
        provider: 'product_images',
        externalId: `${TAG}-in-collection`,
        sourceUrl: 'https://images.example.test/photos/3',
      }),
    });
    createdSavedIds.push(saved.body.data.saved.id);

    await asA('/api/ad-spy/collections', {
      method: 'PATCH',
      body: JSON.stringify({
        savedCreativeId: saved.body.data.saved.id,
        collectionId,
        action: 'add',
      }),
    });

    const listed = await asA('/api/ad-spy/collections');
    const mine = listed.body.data.collections.find((c) => c.id === collectionId);
    assert.equal(mine.itemCount, 1);

    const contents = await asA(`/api/ad-spy/saved?collectionId=${collectionId}`);
    assert.equal(contents.body.data.items.length, 1);
  });

  test('a duplicate collection name is rejected', async () => {
    const name = `${TAG} Duplicate`;
    const first = await asA('/api/ad-spy/collections', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    createdCollectionIds.push(first.body.data.collection.id);

    const second = await asA('/api/ad-spy/collections', {
      method: 'POST',
      body: JSON.stringify({ name: name.toLowerCase() }),
    });
    assert.equal(second.status, 400);
  });

  test('moving a creative empties the source collection and fills the target', async () => {
    const from = await asA('/api/ad-spy/collections', {
      method: 'POST',
      body: JSON.stringify({ name: `${TAG} From` }),
    });
    const to = await asA('/api/ad-spy/collections', {
      method: 'POST',
      body: JSON.stringify({ name: `${TAG} To` }),
    });
    createdCollectionIds.push(from.body.data.collection.id, to.body.data.collection.id);

    const saved = await asA('/api/ad-spy/saved', {
      method: 'POST',
      body: JSON.stringify({
        provider: 'product_images',
        externalId: `${TAG}-moving`,
        sourceUrl: 'https://images.example.test/photos/4',
        collectionId: from.body.data.collection.id,
      }),
    });
    createdSavedIds.push(saved.body.data.saved.id);

    await asA('/api/ad-spy/collections', {
      method: 'PATCH',
      body: JSON.stringify({
        savedCreativeId: saved.body.data.saved.id,
        fromCollectionId: from.body.data.collection.id,
        collectionId: to.body.data.collection.id,
        action: 'move',
      }),
    });

    const listed = await asA('/api/ad-spy/collections');
    const byId = Object.fromEntries(listed.body.data.collections.map((c) => [c.id, c]));
    assert.equal(byId[from.body.data.collection.id].itemCount, 0);
    assert.equal(byId[to.body.data.collection.id].itemCount, 1);
  });

  test('deleting a collection keeps the saved creatives themselves', async () => {
    const collection = await asA('/api/ad-spy/collections', {
      method: 'POST',
      body: JSON.stringify({ name: `${TAG} Disposable` }),
    });
    const saved = await asA('/api/ad-spy/saved', {
      method: 'POST',
      body: JSON.stringify({
        provider: 'product_images',
        externalId: `${TAG}-survives`,
        sourceUrl: 'https://images.example.test/photos/5',
        collectionId: collection.body.data.collection.id,
      }),
    });
    createdSavedIds.push(saved.body.data.saved.id);

    await asA(`/api/ad-spy/collections?id=${collection.body.data.collection.id}`, {
      method: 'DELETE',
    });

    const listed = await asA('/api/ad-spy/saved');
    assert.ok(
      listed.body.data.items.some((i) => i.externalId === `${TAG}-survives`),
      'deleting a collection must not destroy saved research',
    );
  });

  test('a search is recorded in history and repeats do not duplicate it', async () => {
    const query = `${TAG} history probe`;
    await asA(`/api/ad-spy/search?q=${encodeURIComponent(query)}`);
    await asA(`/api/ad-spy/search?q=${encodeURIComponent(query)}`);

    const { body } = await asA('/api/ad-spy/history');
    const matches = body.data.searches.filter((s) => s.query === query);
    assert.equal(matches.length, 1);
  });

  test('a competitor is stored with a correct Meta deep link', async () => {
    const name = `${TAG} Acme`;
    const created = await asA('/api/ad-spy/competitors', {
      method: 'POST',
      body: JSON.stringify({ name, tiktokProfile: '@acmestore' }),
    });
    assert.equal(created.status, 200);
    createdCompetitorIds.push(created.body.data.competitor.id);

    const competitor = created.body.data.competitor;
    const meta = new URL(competitor.metaUrl);
    assert.equal(meta.host, 'www.facebook.com');
    // A named competitor is a page search, not a keyword search.
    assert.equal(meta.searchParams.get('search_type'), 'page');
    assert.equal(meta.searchParams.get('q'), name);
    // A bare handle is normalised into a full profile URL.
    assert.equal(competitor.tiktokUrl, 'https://www.tiktok.com/@acmestore');
  });
});

describe('cross-user isolation', () => {
  let victimSavedId;
  let victimCollectionId;

  before(async () => {
    const saved = await asA('/api/ad-spy/saved', {
      method: 'POST',
      body: JSON.stringify({
        provider: 'product_images',
        externalId: `${TAG}-private`,
        sourceUrl: 'https://images.example.test/photos/private',
        title: 'Private to user A',
      }),
    });
    victimSavedId = saved.body.data.saved.id;
    createdSavedIds.push(victimSavedId);

    const collection = await asA('/api/ad-spy/collections', {
      method: 'POST',
      body: JSON.stringify({ name: `${TAG} Private` }),
    });
    victimCollectionId = collection.body.data.collection.id;
    createdCollectionIds.push(victimCollectionId);
  });

  test("user B cannot see user A's saved creatives", async () => {
    const { body } = await asB('/api/ad-spy/saved');
    assert.ok(!body.data.items.some((i) => i.externalId === `${TAG}-private`));
  });

  test("user B cannot read user A's collection contents", async () => {
    const { body } = await asB(`/api/ad-spy/saved?collectionId=${victimCollectionId}`);
    assert.deepEqual(body.data.items, []);
  });

  test("user B cannot add to user A's collection", async () => {
    const { status } = await asB('/api/ad-spy/collections', {
      method: 'PATCH',
      body: JSON.stringify({
        savedCreativeId: victimSavedId,
        collectionId: victimCollectionId,
        action: 'add',
      }),
    });
    assert.equal(status, 400);
  });

  test("user B cannot delete user A's saved creative", async () => {
    const attempt = await asB(`/api/ad-spy/saved?id=${victimSavedId}`, { method: 'DELETE' });
    // The response reports the true affected-row count rather than claiming a
    // deletion that did not happen.
    assert.equal(attempt.body.data.deleted, false);

    const stillThere = await asA('/api/ad-spy/saved');
    assert.ok(stillThere.body.data.items.some((i) => i.id === victimSavedId));
  });

  test("user B cannot delete user A's collection", async () => {
    const attempt = await asB(`/api/ad-spy/collections?id=${victimCollectionId}`, {
      method: 'DELETE',
    });
    assert.equal(attempt.body.data.deleted, false);

    const stillThere = await asA('/api/ad-spy/collections');
    assert.ok(stillThere.body.data.collections.some((c) => c.id === victimCollectionId));
  });

  test("user B's history is separate from user A's", async () => {
    const marker = `${TAG} only-b`;
    await asB(`/api/ad-spy/search?q=${encodeURIComponent(marker)}`);

    const a = await asA('/api/ad-spy/history');
    assert.ok(!a.body.data.searches.some((s) => s.query === marker));
  });
});

describe('existing product intelligence is unaffected', () => {
  // The ad spy phase must not have changed the explorer's behaviour.
  test('the explorer still returns products and enforces auth', async () => {
    assert.equal((await anon('/api/explorer')).status, 401);

    const { body } = await asA('/api/explorer?period=30');
    assert.ok(body.data.total > 0);
    assert.ok(body.data.products.length > 0);
  });

  test('admin intelligence is still admin-only', async () => {
    assert.equal((await asA('/api/admin/intelligence')).status, 403);
    assert.equal((await asAdmin('/api/admin/intelligence')).status, 200);
  });
});
