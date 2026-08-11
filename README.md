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
npm test                     # 94 unit tests on the business logic
```

Demo logins (password `demo1234` for all):
`marketer1@makhazen.sa` … `marketer60@makhazen.sa`, and `admin@makhazen.sa`.

`npm run analytics:aggregate` is the scheduled job. Run it hourly for the 1/7/14
day periods and daily for 30/90 — it is idempotent and upserts by
`(product_id, period_days, snapshot_date)`.

---

## Architecture

```
src/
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

## Verified behaviour

- **94 unit tests** on the business logic, including the brief's worked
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
  throughout, no console errors.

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
- **No E2E test suite is committed.** Verification above was performed with
  Playwright against the running app; those checks were not retained as a
  regression suite.
