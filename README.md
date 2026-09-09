# Makhazen Aljomla — Product Intelligence Platform

منصة ذكاء المنتجات لمخازن الجملة

A working product-discovery and intelligence platform for a Saudi dropshipping
operation: marketers search, filter and compare products by real operational
performance, then calculate their own profitability before committing ad spend.

Zero paid dependencies. Next.js + Postgres + Drizzle + Tailwind, all
open-source. No paid APIs, no external market-data services, no charting
library (charts are hand-rolled SVG).

---

## Important: this is a reference build on synthetic data

The original brief described extending an existing production platform. **That
codebase was not present** — this repository was empty at the start, on this
branch and on `origin`, and no dropshipping platform was reachable from the
session. On request, this was built greenfield instead.

Consequently the database is populated by `scripts/seed.ts`, which generates
**synthetic demo data**. It is not market data and must not be read as real
platform performance. What is real is everything above the data layer: the
schema, the aggregation job, the scoring engines, the API, the authorization
and the UI all work exactly as they would against production rows. Pointing
`DATABASE_URL` at a real database and skipping the seed is the whole migration.

No external market data (TikTok, Meta, Amazon, Noon, Google Trends) is
integrated or faked anywhere. See "External data" below.

---

## Running it

```bash
# 1. Postgres 16 (any instance; this is what the dev container used)
initdb -D "$PGDATA" -U postgres --auth=trust
pg_ctl -D "$PGDATA" -o '-c listen_addresses=127.0.0.1 -p 5432' start
createdb -h 127.0.0.1 -U postgres makhazen

# 2. Schema, demo data, analytics
export DATABASE_URL=postgres://postgres@127.0.0.1:5432/makhazen
npm install
npm run db:migrate
npm run db:seed              # ~150k synthetic orders across 240 products
npm run analytics:aggregate  # computes snapshots — the explorer reads these

# 3. App
npm run build && npm start   # http://localhost:3000
npm test                     # 123 unit tests (business logic + providers)

# 4. End-to-end (needs the app running, pointed at the local image stub)
OPENVERSE_API_BASE=http://127.0.0.1:4010/ npm start
npm run test:e2e             # 58 tests: API + browser
```

Demo logins (password `demo1234` for all):
`marketer1@makhazen.sa` … `marketer60@makhazen.sa`, and `admin@makhazen.sa`.

`npm run analytics:aggregate` is the scheduled job. Run it hourly for the 1/7/14
day periods and daily for 30/90 — it is idempotent and upserts by
`(product_id, period_days, snapshot_date)`.

---

## Ad Spy / Creative Explorer (`/tools/ad-spy`)

مستكشف الإعلانات — keyword search for competitor ads and creative references,
with saved creatives, collections, a competitor watchlist and search history.

**The defining rule is that no source is ever faked.** Each provider reports one
of four states, and the UI distinguishes *real retrieved results* from *a
prepared external search link* in plain language.

| Source | Status | Why |
|---|---|---|
| Meta Ads | `LINK_ONLY` | The official Ad Library API covers only political/issue ads plus EU DSA data — Gulf commercial ads are not exposed, and it needs an approved app. |
| TikTok Ads | `LINK_ONLY` | Creative Center has no public API; its web endpoints are signed and bot-protected. |
| TikTok Videos | `LINK_ONLY` | The Research API is limited to approved academics; the Display API only returns a consenting user's own videos. |
| Product Images | probed at runtime | Openverse offers a documented free API with no key. Reports `CONNECTED` where reachable, `INTEGRATION_REQUIRED` where egress is blocked. |

The three `LINK_ONLY` sources are not unfinished work. The only remaining routes
to structured data would require defeating bot protection or using private
endpoints, which is out of bounds — so each builds a correct, filter-aware deep
link into the official tool instead.

`OPENVERSE_API_BASE` overrides the image API endpoint (for a self-hosted
instance, or to exercise the retrieval path locally).

**Not stored:** external media binaries. Saved creatives keep metadata plus the
source URL, so every card leads back to the original. A Download action appears
only when the source itself publishes a downloadable asset — never for scraped
or hotlinked media.

---

## Price research (`/tools/price-check`)

أسعار السوق — what a product sells for in Saudi retailers, and how our
recommended price compares.

**No Saudi retailer publishes a free, lawful price feed.** Amazon.sa exposes
prices only through the Product Advertising API (approved affiliate account with
qualifying sales); Noon, Jarir, eXtra and the rest have no public API. Scraping
their search pages would breach their terms and defeat bot protection, so it is
not done. Three legitimate paths are provided instead:

1. **Retailer search links** — correct, market-scoped deep links for Amazon.sa,
   Noon, Jarir, eXtra, AlSaif Gallery, AliExpress, Google Shopping (`gl=sa`) and
   Salla storefronts. Prepared with the keyword, one click to the right page.
2. **Single-page price read** — the marketer pastes one public product URL and
   the server reads the schema.org `Offer` the page publishes for machines (the
   same markup Google Shopping consumes). One user-initiated request, honest
   user-agent, `robots.txt` respected, no crawling and no parsing of visible
   HTML. A refusal is reported, never worked around.
3. **Recorded observations** — prices are stored with their provenance
   (`structured_data` vs `manual`) and compared against our recommended price,
   using the median so one mispriced listing cannot skew a small sample.

**SSRF is blocked at the boundary:** a pasted URL is rejected unless it is
public http(s). Loopback, private ranges and cloud metadata addresses
(`169.254.169.254`) are refused — verified by test.

---

## Architecture

```
src/
  providers/                  Creative research providers (ad spy)
    types.ts                    Provider contract + four-state status model
    meta-ads.ts                 Meta Ad Library deep links
    tiktok.ts                   Creative Center + video search deep links
    product-images.ts           Openverse retrieval, runtime status probe
    registry.ts                 Parallel search with per-provider isolation
  types/metrics.ts            Data contract for the intelligence core
  config/analytics-config.ts  Every weight/threshold/benchmark, validated
  core/                       Pure business logic — no I/O, fully unit-tested
    order-status.ts             Courier-independent status normalization
    metrics.ts                  Rates, growth, sample-size confidence
    stock.ts                    Days of cover, health, low-stock warnings
    profit-calculator.ts        Marketer P&L, CPA/ROAS/ROI/break-even
    saturation.ts               Anonymized competition grading
    product-score.ts            Operational health (0-100)
    opportunity-score.ts        Attractiveness to test now (0-100)
    presets.ts                  Explorer presets as declarative criteria
    compare.ts                  Comparison + derived "best on X"
  db/                         Drizzle schema and pooled client
  lib/                        Server services: auth, explorer query,
                              product detail, dashboards, config store
scripts/
  seed.ts                     Synthetic demo data generator
  aggregate.ts                Analytics aggregation job
app/                          Next.js App Router pages + API routes
components/                   React UI (Arabic-first, RTL)
migrations/0001_init.sql      Schema, indexes, FTS + trigram search
migrations/0002_ad_spy.sql    Saved creatives, collections, competitors, history
migrations/0003_price_research.sql  Recorded competitor prices
```

**Read path:** the explorer never touches the `orders` table. The aggregation
job precomputes `product_metric_snapshots`, and all filtering, sorting and
pagination happen in SQL against that table. This is what keeps the explorer
indexable at 10k products and 1M+ orders — aggregation over 150k orders across
5 periods currently takes ~1.5s.

### Design rules the code enforces

**No business constant outside `analytics-config.ts`.** Weights, benchmarks and
thresholds live in one serializable object, persisted in `analytics_config` and
overridable by an admin without a deploy. `validateConfig()` rejects weights
that do not sum to 1 and inverted thresholds.

**Missing data is `null`, never `0`.** Every rate returns `null` on an empty
denominator, so "no orders yet" cannot render as "0% delivery". Grey is
reserved in the UI for missing data so an absent metric never reads as a bad one.

**Thin samples are refused, not scored.** Below 20 orders both engines return
`score: null` / `not_enough_data`, and the UI says so. Regional delivery rows
below 15 orders show "بيانات غير كافية" rather than a percentage.

**A factor with no data has its weight redistributed**, not scored as zero —
products are not punished for gaps in our own data collection.

**Unknown courier labels return `null` and flag `unmapped`.** Silently bucketing
an unrecognised status would corrupt every downstream rate.

### Metric conventions

| Rate | Denominator | Why |
|---|---|---|
| Confirmation | all orders | the funnel's first step |
| Delivery | confirmed orders | an unconfirmed order was never the courier's to deliver |
| Cancellation | all orders | cancelling *is* the failure to confirm |
| Return | delivered orders | only a delivered order can come back |

`failed_delivery` counts as **confirmed**. The customer accepted and the order
entered fulfilment; it simply never arrived. Excluding it would drop every
failed attempt out of the delivery denominator — during development that bug
overstated platform delivery by 17 points (93% vs the true 76%).

Revenue is recognised **on delivery, not on order**: under COD an undelivered
order earns nothing while having already consumed ad spend.

Growth is refused when a product has not existed for two full comparison
windows. A 20-day-old product has no real "previous 30 days", and comparing
against it manufactures growth figures in the thousands of percent.

### The two scores

They answer different questions and are meant to disagree.

- **Product Score** — operational health, backward-looking. Delivery 30%,
  cancellation 15%, returns 15%, velocity 15%, stock 10%, profitability 10%,
  growth 5%.
- **Opportunity Score** — attractiveness to test *now*, and penalises
  saturation. Product score 30%, growth 15%, margin 15%, competition 15%,
  stock 10%, freshness 7.5%, adoption momentum 7.5%, then capped by delivery
  and return risk gates.

Measured on the seeded data, the divergence emerges from the data rather than
being assigned:

| Competition | Avg Product Score | Avg Opportunity |
|---|---|---|
| saturated | 95.3 | 66.2 |
| low | 89.0 | 80.0 |

Saturation uses **anonymized counts only** — active marketers, new marketers,
and the top marketer's order share. Marketer identity never enters that module.

### Profit calculator

Models the **marketer's** economics only. Warehousing, packing and platform
operations are deliberately excluded — the marketer does not pay them, so
including them would understate their real profit. Costs they do bear
(`shippingCostPerDeliveredOrder`, `fixedCosts`) are supported.

Verified against the brief's worked example, through the API: base 70, sell
120, 10 delivered, 300 ad spend → gross margin 500 SAR, net 200 SAR.

---

## Security

Authorization is enforced server-side on every request; hidden links are
presentation only. Verified by test:

| Request | Result |
|---|---|
| Any API without a session | 401 |
| Marketer → `/api/admin/intelligence` | 403 |
| Marketer → `/admin` page | 307 to explorer |
| Wrong password | 401, same message as unknown account |

Marketer-scoped data (dashboard, watchlist) always derives the marketer id from
the **session**, never from a request parameter, so one marketer cannot read or
modify another's data. Passwords use Node's built-in scrypt; session tokens are
stored only as SHA-256 hashes, so a database leak does not hand over live
sessions. The explorer returns platform-level anonymized intelligence only — no
marketer names, revenue or order details.

---

## Tests

| Command | Covers |
|---|---|
| `npm test` | 151 unit tests — scoring, metrics, profitability, provider URLs and contracts. No I/O. |
| `npm run test:e2e` | 58 tests against a live server and database: 38 API, 20 browser. |
| `npm run test:all` | Both. |

`test:e2e` starts a local stub of the image API (`test/e2e/image-source-stub.mjs`)
so runs never depend on outbound network, checks the app and database are
actually reachable before starting, and tears the stub down even on failure. If
the app is not pointed at the stub, the CONNECTED-path tests **skip and say so**
rather than passing vacuously.

The E2E suites create only tagged rows and clean up after themselves, so they
are safe to re-run against a seeded database.

---

## Verified behaviour

- **123 unit tests** across the business logic and the creative providers, including the brief's worked
  calculator example, the sample-size rule, and score divergence.
- **Filters** all narrow results server-side (delivery ≥85% → 216, competition
  low → 58, low/critical stock → 19, margin ≥45% → 20, declining → 24).
- **All 8 presets** map to distinct real criteria (hidden gems → 18 products,
  good-for-testing → 30).
- **All 12 sorts** verified ordered by the backend.
- **Search** works in Arabic (`سماعات` → 12), English (`Bluetooth` → 12), by SKU
  and by brand.
- **Malformed input** (negative pages, junk numbers, SQL-ish strings, absurd
  ranges) degrades to sensible defaults, never a 500.
- **Zero horizontal overflow** at 375, 390, 430, 768, 1024 and 1440 px, RTL
  throughout, no console errors — on both the product explorer and ad spy.
- **Ad spy**: every source URL shape asserted; the no-fabrication contract
  asserted per provider; provider failure isolation proven by making one throw;
  the image retrieval, mapping, save and copy-link paths verified end-to-end
  against a local stub of the image API.
- **Cross-user isolation**: a second account cannot read, add to, or delete the
  first account's saved creatives, collections, history or competitors.

---

## External data

No integration exists for TikTok, Meta, Amazon, Noon or Google Trends, and none
is faked. Any such feature should render "External Market Data — Integration
Required" behind provider interfaces defaulting to `Not Connected`. No scraping
of access-controlled sources is implemented or recommended.

---

## Known limitations

- **Data is synthetic.** Realistic in shape and internally consistent, but not
  real. All 60 seeded marketers currently classify as `growing`, so the other
  marketer-health states are exercised by unit logic rather than by demo rows.
- **Courier status maps are informed defaults.** `order-status.ts` must be
  confirmed against real carrier webhook payloads before production use;
  unmapped labels are reported rather than guessed, so gaps surface loudly.
- **Benchmarks are placeholders.** Every score is relative to
  `config.benchmarks`; these should be recomputed from real platform aggregates
  once real data exists.
- **Not built:** creative binary storage (metadata only), admin UI for editing
  `analytics_config` (the store and validation exist, the screen does not),
  winning-products page (the ranking is available via sort + presets),
  "sell this product" flow (the `marketer_products` table exists; the brief said
  to reuse the platform's existing flow, which does not exist here).
- **Ad spy is link-only for all three ad sources.** That is a property of what
  those platforms publish, not a gap to close later; treat any vendor promising
  otherwise as either paid or non-compliant.
- **The image provider was verified against a stub**, because this build
  environment blocks outbound HTTP. Point it at the real API on a host with
  egress and it reports `CONNECTED` on its own.
- **E2E covers ad spy, not yet the product explorer.** The explorer is checked
  by the suite only for auth and non-regression; its filters, sorts and presets
  still rely on unit tests plus the manual verification recorded above.
- **Price reads will often be refused.** Large retailers decline server-side
  requests, and many publish no structured price at all. The tool is built so
  that outcome is a plain message plus manual entry, not a guessed number.
- **~~No E2E test suite is committed.~~** Verification above was performed with
  Playwright against the running app; those checks were not retained as a
  regression suite.
