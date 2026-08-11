# Product Intelligence Core

Stack-agnostic business logic for the Makhazen Aljomla (مخازن الجملة) product
explorer: scoring, saturation, confidence, stock coverage, profitability and
order-status normalization.

Zero runtime dependencies. Zero paid services. Runs on Node 22+ using native
TypeScript type stripping and the built-in test runner.

```bash
npm test
```

---

## Why this repository contains logic and not an application

**This repository was empty when the work started** — no commits, no branches,
no files, on this branch or on `origin`. The brief described extending an
existing production platform (auth, products, orders, inventory, marketers,
couriers, storefronts), but no such codebase is reachable from this session,
and none of the other repositories on the account is that platform.

The brief also forbids inventing data or presenting placeholders as real
metrics. Those two facts together rule out building the explorer UI or the
API layer here: every number they render would have to come from a database
that does not exist in this repository, i.e. from fabricated seed data.

What *is* safe to build without the platform is the part that does not depend
on the platform's stack: the pure business logic. Those formulas are fully
specified in the brief, are required to be centralized and tested, and are
pure functions over a documented input shape — so they port into a Laravel,
NestJS, Next.js or Django codebase with only an adapter to write.

That is what this repository is. **It is one layer of the requested system,
not the system.** See "Status" below for the honest breakdown.

---

## Architecture

```
src/
  types/metrics.ts            Data contract the host platform must satisfy
  config/analytics-config.ts  Every weight, threshold and benchmark (single source of truth)
  core/
    order-status.ts           Courier-independent status normalization
    metrics.ts                Rates, growth, sample-size confidence
    stock.ts                  Days of cover, stock health, low-stock warnings
    profit-calculator.ts      Marketer P&L, CPA, ROAS, ROI, break-even
    saturation.ts             Anonymized competition grading
    product-score.ts          Operational health, 0-100
    opportunity-score.ts      Attractiveness to test now, 0-100
    presets.ts                Explorer presets as declarative criteria
    compare.ts                Side-by-side comparison and derived insights
```

### Design rules the code enforces

**No business constant is hardcoded outside `analytics-config.ts`.** Weights,
benchmarks, thresholds and band cutoffs all live in one serializable object,
ready to move into an `analytics_config` table and become admin-editable.
`validateConfig()` rejects weights that do not sum to 1 and inverted
thresholds, since those values will eventually be edited by humans.

**Missing data is `null`, never `0`.** Every rate returns `null` when its
denominator is empty, so "no orders yet" can never render as "0% delivery".

**Insufficient samples are refused, not scored.** Below
`confidence.minimumSample` orders, both score engines return `score: null` and
band `not_enough_data`. This is the brief's requirement that 90% delivery from
10 orders must not read like 90% from 3,000.

**A factor with no data has its weight redistributed**, not scored as zero —
otherwise products would be punished for gaps in our own data collection.

**Unknown courier labels return `null` and set `unmapped: true`.** Silently
bucketing an unrecognised status would corrupt every downstream rate.

### Metric conventions

Denominators are chosen deliberately and are not interchangeable:

| Rate | Denominator | Why |
|---|---|---|
| Confirmation | all orders | measures the funnel's first step |
| Delivery | confirmed orders | an unconfirmed order was never the courier's to deliver |
| Cancellation | all orders | cancelling *is* the failure to confirm |
| Return | delivered orders | only a delivered order can come back |

Revenue is recognised **on delivery, not on order**: under cash-on-delivery an
undelivered order earns nothing while having already consumed ad spend.

### The two scores

They answer different questions and are meant to disagree.

- **Product Score** — "how healthy is this product operationally?" Backward
  looking. Delivery 30%, cancellation 15%, returns 15%, velocity 15%, stock
  10%, profitability 10%, growth 5%.
- **Opportunity Score** — "how attractive is this to test *right now*?"
  Forward looking, and penalises saturation. Product score 30%, growth 15%,
  margin 15%, competition 15%, stock 10%, freshness 7.5%, adoption momentum
  7.5%, then capped by delivery and return risk gates.

Observed on identical operating metrics, varying only market position:

```
Established, crowded | Product 97/100 | Opportunity 66/100 | saturated
Newer, open market   | Product 97/100 | Opportunity 88/100 | low
```

Saturation is computed from **anonymized counts only** — active marketers, new
marketers, and the top marketer's order share. Marketer identities must never
be passed into that module. Concentration adjusts the grade: twenty marketers
where one holds most volume leaves more room than twenty splitting it evenly.

### Profit calculator scope

Models the **marketer's** economics only. Warehousing, packing, staffing and
other platform-side costs are deliberately excluded — the marketer does not
pay them, so including them would understate their real profit. Costs the
marketer *does* bear (`shippingCostPerDeliveredOrder`, `fixedCosts`) are
supported.

Verified against the brief's worked example: base 70, sell 120, 10 delivered,
300 ad spend → gross margin 500 SAR, net 200 SAR.

---

## Integrating with the platform

Implement one adapter that turns platform tables into `ProductMetricInput`
(see `src/types/metrics.ts`). Everything else is a pure function call.

```ts
import {
  DEFAULT_ANALYTICS_CONFIG,
  computeProductScore,
  computeOpportunityScore,
} from './src/index.ts';

const input = await buildProductMetricInput(productId, dateRange); // you write this
const product = computeProductScore(input, DEFAULT_ANALYTICS_CONFIG);
const opportunity = computeOpportunityScore(input, DEFAULT_ANALYTICS_CONFIG, product.score);
```

The adapter needs, per product per period: order counters for the current and
previous period, a stock snapshot, pricing, and anonymized adoption counts.

**Scores must be persisted, not computed per request.** At 10k products and
1M+ orders, the explorer cannot score on read. Compute these in a scheduled
job into a `product_metric_snapshots` table and have the explorer filter and
sort against stored columns — the criteria in `presets.ts` are shaped to
translate directly into SQL predicates over such a table.

Suggested indexes follow the query patterns the presets imply:
`(product_id, snapshot_date)`, `(snapshot_date, opportunity_score)`,
`(snapshot_date, product_score)`, `(snapshot_date, growth)`, and on the orders
side `(product_id, created_at, normalized_status)`.

---

## Status

Against the brief's own definition of done (database + business logic +
analytics + backend + API + frontend + authorization + error handling +
mobile + RTL + testing):

**Complete — business logic and analytics layer**
- Central configuration with validation
- Order status normalization (adapter layer, EN + AR labels, carrier overrides)
- Rates, growth, trend classification, product age bucketing
- Sample-size confidence engine
- Stock coverage, health classification, low-stock warning rule
- Product Score, Opportunity Score, saturation, factor-level explanations
- Profit calculator (CPA, ROAS, ROI, break-even CPA/ROAS/orders, VAT helpers)
- Preset definitions as declarative criteria
- Comparison with derived insights
- 88 unit tests covering all of the above

**Not built — everything requiring the platform**
- Database schema and migrations
- Aggregation/snapshot jobs
- Explorer API (search, filters, sorting, pagination)
- Explorer UI, product detail, compare UI, watchlist, creative library
- Marketer dashboard, admin intelligence, winning products
- Authorization, RTL, mobile layouts, integration and E2E tests

These are blocked on the host platform, not on effort or scope. They cannot be
written against an unknown framework, ORM, auth system and schema without
guessing — and guessed integration code is worse than none.

**External market data:** no free, legal, reliable source of TikTok/Meta/
Amazon/Noon sales data exists. Per the brief, provider interfaces should
default to `Not Connected` and the UI should show
"External Market Data — Integration Required". No such data is faked here.

---

## Next phase

1. Point this at the real platform repository.
2. Write the `ProductMetricInput` adapter over the real order/inventory tables.
3. Confirm the courier status maps in `order-status.ts` against real carrier
   webhook payloads — the current maps are informed defaults, not verified
   against live traffic.
4. Recompute the platform benchmarks in `analytics-config.ts` from real
   aggregates; the current values are placeholders for tuning, and every score
   is relative to them.
5. Build the snapshot job, then the API, then the UI.
