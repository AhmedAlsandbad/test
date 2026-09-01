/**
 * Ad Spy — browser end-to-end tests.
 *
 *   npm run test:e2e:ui
 *
 * Requires the app on BASE_URL with its image provider pointed at the local
 * stub, which `npm run test:e2e` sets up:
 *
 *   OPENVERSE_API_BASE=http://127.0.0.1:4010/ npm start
 *
 * Without the stub the image source is unreachable, the CONNECTED path cannot
 * be exercised, and the result-card tests will skip rather than fail — this
 * suite reports what it actually verified instead of pretending.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const CHROMIUM = process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium';
const PASSWORD = 'demo1234';
const USER = process.env.E2E_USER_A ?? 'marketer1@makhazen.sa';
const TAG = `e2e-ui-${Date.now()}`;

/** Widths the brief requires the tool to stay usable at. */
const VIEWPORTS = [375, 390, 430, 768, 1024, 1440];

let browser;
let context;
let page;
const consoleErrors = [];

before(async () => {
  browser = await chromium.launch({ executablePath: CHROMIUM });
  context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  page = await context.newPage();
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // Third-party thumbnails and the favicon are expected to fail here: the
    // stub serves placeholder hosts, and the card already renders a fallback.
    // Those are not application errors, so they must not mask real ones.
    const isExternalResource =
      text.includes('Failed to load resource') &&
      (text.includes('ERR_TUNNEL_CONNECTION_FAILED') ||
        text.includes('ERR_NAME_NOT_RESOLVED') ||
        text.includes('404'));
    if (!isExternalResource) consoleErrors.push(`console: ${text}`);
  });

  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[type=email]', USER);
  await page.fill('input[type=password]', PASSWORD);
  // Scoped to the form: the nav's logout control is also a submit button.
  await page.click('form button[type=submit]');
  await page.waitForURL('**/tools/product-explorer');
});

after(async () => {
  // Remove rows this run created, through the same API the UI uses.
  await page
    .evaluate(async (tag) => {
      const saved = await (await fetch('/api/ad-spy/saved')).json();
      for (const item of saved.data.items) {
        if (item.externalId.startsWith('e2e-image-')) {
          await fetch(`/api/ad-spy/saved?id=${item.id}`, { method: 'DELETE' });
        }
      }
      const collections = await (await fetch('/api/ad-spy/collections')).json();
      for (const collection of collections.data.collections) {
        if (collection.name.startsWith(tag)) {
          await fetch(`/api/ad-spy/collections?id=${collection.id}`, { method: 'DELETE' });
        }
      }
      const competitors = await (await fetch('/api/ad-spy/competitors')).json();
      for (const competitor of competitors.data.competitors) {
        if (competitor.name.startsWith(tag)) {
          await fetch(`/api/ad-spy/competitors?id=${competitor.id}`, { method: 'DELETE' });
        }
      }
    }, TAG)
    .catch(() => {});
  await browser?.close();
});

async function search(term) {
  await page.goto(`${BASE_URL}/tools/ad-spy`, { waitUntil: 'networkidle' });
  await page.fill('input[type=search]', term);
  await page.click('[data-testid=adspy-search-submit]');
  await page.waitForTimeout(2500);
}

/** True when the image provider is serving real results (stub or live). */
async function imagesConnected() {
  const status = await page.evaluate(async () => {
    const body = await (await fetch('/api/ad-spy/status')).json();
    return body.data.providers.find((p) => p.provider === 'product_images')?.status;
  });
  return status === 'CONNECTED';
}

describe('page shell', () => {
  test('the tool renders in Arabic and RTL', async () => {
    await page.goto(`${BASE_URL}/tools/ad-spy`, { waitUntil: 'networkidle' });
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'ar');
    await page.waitForSelector('h1:has-text("مستكشف الإعلانات")');
  });

  test('all six source tabs are present', async () => {
    for (const label of [
      'كل المصادر',
      'إعلانات Meta',
      'إعلانات TikTok',
      'فيديوهات TikTok',
      'صور المنتجات',
      'المحفوظات',
    ]) {
      assert.ok(
        (await page.locator(`button:has-text("${label}")`).count()) > 0,
        `missing tab: ${label}`,
      );
    }
  });

  test('an empty state invites a search rather than showing nothing', async () => {
    await page.goto(`${BASE_URL}/tools/ad-spy`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    assert.ok((await page.locator('text=ابدأ بالبحث عن منتج أو منافس').count()) > 0);
  });
});

describe('search and source panels', () => {
  before(() => search('wireless earbuds'));

  test('the query is reflected in the URL so a search can be shared', async () => {
    assert.ok(page.url().includes('q=wireless+earbuds'));
  });

  test('link-only sources hand off to the official tool and say so', async () => {
    const button = page.locator('a:has-text("فتح مكتبة إعلانات Meta")').first();
    assert.equal(await button.count(), 1);

    const href = await button.getAttribute('href');
    const url = new URL(href);
    assert.equal(url.host, 'www.facebook.com');
    assert.equal(url.searchParams.get('q'), 'wireless earbuds');

    // Opens in a new tab, and does not leak the referrer or pass link equity.
    assert.equal(await button.getAttribute('target'), '_blank');
    const rel = await button.getAttribute('rel');
    for (const token of ['noopener', 'noreferrer', 'nofollow']) {
      assert.ok(rel.includes(token), `rel is missing ${token}`);
    }

    // The user is told this is a prepared external search, not our results.
    assert.ok(
      (await page.locator('text=ليس نتائج مسترجعة داخل المنصة').count()) > 0,
      'link-only panels must not be mistakable for retrieved results',
    );
  });

  test('a status badge is shown for every source', async () => {
    const badges = await page
      .locator('text=/^(متصل|محدود|رابط فقط|يتطلب ربط)$/')
      .count();
    assert.ok(badges >= 4, `expected a badge per source, saw ${badges}`);
  });

  test('the keyword can be copied', async () => {
    await page.locator('button:has-text("نسخ الكلمة")').click();
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'wireless earbuds');
  });

  test('a completed search appears in recent searches', async () => {
    assert.ok((await page.locator('text=عمليات بحث سابقة').count()) > 0);
  });
});

describe('result cards', () => {
  let connected = false;

  before(async () => {
    await search('wireless earbuds');
    connected = await imagesConnected();
    if (!connected) return;

    // Start from a known state: a card left saved by an earlier run would
    // render as "محفوظ" and the save test would never find its button.
    await page.evaluate(async () => {
      const body = await (await fetch('/api/ad-spy/saved')).json();
      for (const item of body.data.items) {
        if (item.externalId.startsWith('e2e-image-')) {
          await fetch(`/api/ad-spy/saved?id=${item.id}`, { method: 'DELETE' });
        }
      }
    });

    await page.reload({ waitUntil: 'networkidle' });
    await page.click('button:has-text("صور المنتجات")');
    await page.waitForTimeout(1800);
  });

  test('real results render as media cards', async (t) => {
    if (!connected) {
      t.skip('image source not reachable — start the stub to cover this path');
      return;
    }
    assert.ok((await page.locator('article').count()) > 0);
  });

  test('the usage-rights notice is shown with image results', async (t) => {
    if (!connected) {
      t.skip('image source not reachable');
      return;
    }
    assert.ok((await page.locator('text=تحقق من حقوق الاستخدام').count()) > 0);
  });

  test('a card links to the original source', async (t) => {
    if (!connected) {
      t.skip('image source not reachable');
      return;
    }
    const link = page.locator('article a:has-text("فتح المصدر")').first();
    const href = await link.getAttribute('href');
    assert.ok(href.startsWith('http'), href);
    assert.equal(await link.getAttribute('target'), '_blank');
  });

  test('the source link can be copied', async (t) => {
    if (!connected) {
      t.skip('image source not reachable');
      return;
    }
    await page.locator('article button:has-text("نسخ الرابط")').first().click();
    await page.waitForTimeout(500);
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(clipboard.startsWith('http'), clipboard);
  });

  test('no card exposes revenue, spend or ROAS', async (t) => {
    if (!connected) {
      t.skip('image source not reachable');
      return;
    }
    // This tool reports what a source publishes; it must never imply figures
    // the platform has no basis for.
    const text = await page.locator('article').first().innerText();
    for (const term of ['ROAS', 'الإيراد', 'الإنفاق', 'المبيعات']) {
      assert.ok(!text.includes(term), `result card must not show ${term}`);
    }
  });

  test('saving a result persists server-side', async (t) => {
    if (!connected) {
      t.skip('image source not reachable');
      return;
    }
    const before = await page.evaluate(async () => {
      const b = await (await fetch('/api/ad-spy/saved')).json();
      return b.data.items.length;
    });

    await page.locator('article button[title="حفظ"]').first().click();
    await page.waitForTimeout(1500);

    const after = await page.evaluate(async () => {
      const b = await (await fetch('/api/ad-spy/saved')).json();
      return b.data.items.length;
    });
    assert.equal(after, before + 1);
  });
});

describe('saved, collections and competitors', () => {
  test('a collection can be created from the UI', async () => {
    await page.goto(`${BASE_URL}/tools/ad-spy?tab=saved`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);

    await page.fill('input[placeholder="مجموعة جديدة"]', `${TAG} Ideas`);
    await page.click('button:has-text("إضافة")');
    await page.waitForTimeout(1800);

    assert.ok((await page.locator(`button:has-text("${TAG} Ideas")`).count()) > 0);
  });

  test('a competitor can be added and links to its Meta ads', async () => {
    await page.goto(`${BASE_URL}/tools/ad-spy`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);

    await page.locator('h2:has-text("المنافسون") ~ button, button:has-text("إضافة")').first().click();
    await page.fill('input[placeholder="اسم المنافس أو صفحته"]', `${TAG} Rival`);
    await page.click('form button:has-text("حفظ")');
    await page.waitForTimeout(1800);

    const link = page.locator('a:has-text("إعلانات Meta ↗")').first();
    assert.ok((await link.count()) > 0, 'competitor was not listed');
    assert.equal(new URL(await link.getAttribute('href')).host, 'www.facebook.com');
  });
});

describe('responsive and RTL', () => {
  test('no horizontal overflow at any target width', async () => {
    await search('wireless earbuds');

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(700);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.equal(overflow, 0, `horizontal overflow at ${width}px`);
      assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    }
  });

  test('the saved tab also fits the narrowest screen', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${BASE_URL}/tools/ad-spy?tab=saved`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.equal(overflow, 0);
  });

  test('filters open in a drawer on small screens', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${BASE_URL}/tools/ad-spy`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    await page.locator('button:has-text("الفلاتر")').click();
    await page.waitForTimeout(800);
    assert.ok((await page.locator('select').count()) > 0, 'filter drawer did not open');

    await page.locator('button:has-text("تم")').click();
    await page.waitForTimeout(500);
    await page.setViewportSize({ width: 1440, height: 1000 });
  });
});

describe('no runtime errors', () => {
  test('the session produced no application errors', () => {
    // Failures to load external media are filtered out at capture time; what
    // remains would be a genuine fault in our own code.
    assert.deepEqual(consoleErrors, []);
  });
});
