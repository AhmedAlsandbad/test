/**
 * Product Explorer query service.
 *
 * Every filter, sort and page bound is validated here and applied in SQL
 * against `product_metric_snapshots`. Nothing is filtered or sorted in the
 * browser, and the orders table is never touched on the read path.
 */

import { sql } from '../db/client.ts';
import { loadConfig } from './config-store.ts';
import { buildPresets, type PresetKey, type SortKey } from '../core/presets.ts';
import type {
  CompetitionLevel,
  StockStatus,
  TrendLabel,
} from '../types/metrics.ts';

export const PERIOD_OPTIONS = [1, 7, 14, 30, 90] as const;
export type PeriodDays = (typeof PERIOD_OPTIONS)[number];

export const SORT_OPTIONS: SortKey[] = [
  'recommended',
  'product_score',
  'opportunity_score',
  'growth',
  'orders',
  'delivered',
  'delivery_rate',
  'cancellation_rate',
  'return_rate',
  'profit',
  'stock',
  'newest',
];

const STOCK_STATUSES: StockStatus[] = ['healthy', 'low', 'critical', 'out_of_stock'];
const COMPETITION_LEVELS: CompetitionLevel[] = [
  'low',
  'moderate',
  'competitive',
  'saturated',
  'unknown',
];
const TRENDS: TrendLabel[] = [
  'rapid_growth',
  'growing',
  'stable',
  'declining',
  'new',
  'unknown',
];
const AGE_BUCKETS = ['new', 'last_7_days', 'last_30_days', 'older'] as const;

export interface ExplorerFilters {
  search: string | null;
  periodDays: PeriodDays;
  categoryIds: number[];
  minBasePrice: number | null;
  maxBasePrice: number | null;
  minSellPrice: number | null;
  maxSellPrice: number | null;
  minProfit: number | null;
  minMarginRate: number | null;
  minOrders: number | null;
  minDelivered: number | null;
  minDeliveryRate: number | null;
  maxCancellationRate: number | null;
  maxReturnRate: number | null;
  minStock: number | null;
  stockStatuses: StockStatus[];
  minGrowth: number | null;
  minProductScore: number | null;
  minOpportunityScore: number | null;
  competitionLevels: CompetitionLevel[];
  trends: TrendLabel[];
  ageBucket: (typeof AGE_BUCKETS)[number] | null;
  /** Set by presets that express age in days rather than a UI bucket. */
  maxAgeDays: number | null;
  maxActiveMarketers: number | null;
  minDaysOfCover: number | null;
  requireScorable: boolean;
  preset: PresetKey | null;
  sort: SortKey;
  page: number;
  pageSize: number;
}

const MAX_PAGE_SIZE = 60;
const DEFAULT_PAGE_SIZE = 24;

/** Coerces to a finite number within bounds, or null. Rejects NaN and junk. */
function num(
  raw: string | null | undefined,
  { min = -Infinity, max = Infinity }: { min?: number; max?: number } = {},
): number | null {
  if (raw === null || raw === undefined || raw.trim() === '') return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  if (value < min || value > max) return null;
  return value;
}

function intList(raw: string | null, { max = 50 }: { max?: number } = {}): number[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((part) => Number(part.trim()))
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, max);
}

function enumList<T extends string>(raw: string | null, allowed: T[]): T[] {
  if (!raw) return [];
  const set = new Set(allowed);
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part): part is T => set.has(part as T));
}

/**
 * Parses and validates explorer filters from URL search params.
 *
 * Invalid values are dropped rather than rejected: a malformed shared link
 * should still return sensible results instead of an error page. Values that
 * would be dangerous or expensive (page size, id list length) are clamped.
 */
export function parseFilters(params: URLSearchParams): ExplorerFilters {
  const rawPeriod = Number(params.get('period'));
  const periodDays = (PERIOD_OPTIONS as readonly number[]).includes(rawPeriod)
    ? (rawPeriod as PeriodDays)
    : 30;

  const rawSort = params.get('sort');
  const sort = SORT_OPTIONS.includes(rawSort as SortKey)
    ? (rawSort as SortKey)
    : 'recommended';

  const rawPreset = params.get('preset');
  const presetKeys: PresetKey[] = [
    'trending',
    'hidden_gems',
    'new_products',
    'high_stock',
    'high_delivery',
    'high_margin',
    'fast_movers',
    'good_for_testing',
  ];
  const preset = presetKeys.includes(rawPreset as PresetKey)
    ? (rawPreset as PresetKey)
    : null;

  const search = (params.get('q') ?? '').trim().slice(0, 100) || null;

  const rawAge = params.get('age');
  const ageBucket = (AGE_BUCKETS as readonly string[]).includes(rawAge ?? '')
    ? (rawAge as (typeof AGE_BUCKETS)[number])
    : null;

  return {
    search,
    periodDays,
    categoryIds: intList(params.get('categories')),
    minBasePrice: num(params.get('minBase'), { min: 0, max: 1_000_000 }),
    maxBasePrice: num(params.get('maxBase'), { min: 0, max: 1_000_000 }),
    minSellPrice: num(params.get('minSell'), { min: 0, max: 1_000_000 }),
    maxSellPrice: num(params.get('maxSell'), { min: 0, max: 1_000_000 }),
    minProfit: num(params.get('minProfit'), { min: 0, max: 1_000_000 }),
    minMarginRate: num(params.get('minMargin'), { min: 0, max: 1 }),
    minOrders: num(params.get('minOrders'), { min: 0, max: 1_000_000 }),
    minDelivered: num(params.get('minDelivered'), { min: 0, max: 1_000_000 }),
    minDeliveryRate: num(params.get('minDelivery'), { min: 0, max: 1 }),
    maxCancellationRate: num(params.get('maxCancel'), { min: 0, max: 1 }),
    maxReturnRate: num(params.get('maxReturn'), { min: 0, max: 1 }),
    minStock: num(params.get('minStock'), { min: 0, max: 10_000_000 }),
    stockStatuses: enumList(params.get('stockStatus'), STOCK_STATUSES),
    minGrowth: num(params.get('minGrowth'), { min: -1, max: 100 }),
    minProductScore: num(params.get('minScore'), { min: 0, max: 100 }),
    minOpportunityScore: num(params.get('minOpportunity'), { min: 0, max: 100 }),
    competitionLevels: enumList(params.get('competition'), COMPETITION_LEVELS),
    trends: enumList(params.get('trend'), TRENDS),
    ageBucket,
    maxAgeDays: num(params.get('maxAgeDays'), { min: 0, max: 3650 }),
    maxActiveMarketers: num(params.get('maxMarketers'), { min: 0, max: 100_000 }),
    minDaysOfCover: num(params.get('minCover'), { min: 0, max: 3650 }),
    requireScorable: params.get('scorable') === '1',
    preset,
    sort,
    page: Math.max(1, Math.floor(num(params.get('page'), { min: 1, max: 10_000 }) ?? 1)),
    pageSize: Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Math.floor(num(params.get('pageSize'), { min: 1, max: MAX_PAGE_SIZE }) ?? DEFAULT_PAGE_SIZE)),
    ),
  };
}

export interface ExplorerProduct {
  id: number;
  sku: string;
  nameAr: string;
  nameEn: string;
  brand: string | null;
  categoryNameAr: string;
  categoryNameEn: string;
  imageUrl: string | null;
  basePrice: number;
  recommendedSellingPrice: number;
  marginPerUnit: number;
  marginRate: number | null;
  orders: number;
  delivered: number;
  deliveryRate: number | null;
  cancellationRate: number | null;
  returnRate: number | null;
  growth: number | null;
  trend: TrendLabel;
  availableStock: number;
  daysOfCover: number | null;
  stockStatus: StockStatus;
  productScore: number | null;
  opportunityScore: number | null;
  scoreBand: string;
  confidence: string;
  scorable: boolean;
  competition: CompetitionLevel;
  activeMarketers: number;
  listedAt: string;
  watched: boolean;
}

export interface ExplorerResult {
  products: ExplorerProduct[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  snapshotDate: string | null;
}

/**
 * Merges a preset's criteria into explicit filters.
 *
 * Explicit user filters win: if someone picks a preset and then tightens a
 * filter, the tighter value is kept, so the UI never silently discards input.
 */
async function applyPreset(filters: ExplorerFilters): Promise<ExplorerFilters> {
  if (!filters.preset) return filters;

  const config = await loadConfig();
  const preset = buildPresets(config)[filters.preset];
  const c = preset.criteria;
  const tighter = (a: number | null, b: number | undefined) =>
    b === undefined ? a : a === null ? b : Math.max(a, b);
  const looser = (a: number | null, b: number | undefined) =>
    b === undefined ? a : a === null ? b : Math.min(a, b);

  return {
    ...filters,
    minProductScore: tighter(filters.minProductScore, c.minProductScore),
    minOpportunityScore: tighter(filters.minOpportunityScore, c.minOpportunityScore),
    minDeliveryRate: tighter(filters.minDeliveryRate, c.minDeliveryRate),
    maxCancellationRate: looser(filters.maxCancellationRate, c.maxCancellationRate),
    maxReturnRate: looser(filters.maxReturnRate, c.maxReturnRate),
    minGrowth: tighter(filters.minGrowth, c.minGrowth),
    minMarginRate: tighter(filters.minMarginRate, c.minMarginRate),
    minDaysOfCover: tighter(filters.minDaysOfCover, c.minStockDays),
    minStock: tighter(filters.minStock, c.minAvailableStock),
    maxActiveMarketers: looser(filters.maxActiveMarketers, c.maxActiveMarketers),
    minOrders: tighter(filters.minOrders, c.minOrders),
    stockStatuses:
      filters.stockStatuses.length > 0 ? filters.stockStatuses : (c.stockStatuses ?? []),
    competitionLevels:
      filters.competitionLevels.length > 0
        ? filters.competitionLevels
        : (c.competitionLevels ?? []),
    trends: filters.trends.length > 0 ? filters.trends : (c.trends ?? []),
    requireScorable: filters.requireScorable || c.requireScorable === true,
    ageBucket: filters.ageBucket,
    // Presets express age as an exact day count; coercing it into a UI bucket
    // would silently widen "new products" from 14 days to 30.
    maxAgeDays: looser(filters.maxAgeDays, c.maxAgeDays),
    // A preset's sort applies unless the user chose one explicitly.
    sort: filters.sort === 'recommended' ? preset.sort : filters.sort,
  };
}

const SORT_SQL: Record<SortKey, string> = {
  // "Recommended" balances opportunity against confidence, so a thin-sample
  // product cannot top the default view on a fluke rate.
  recommended:
    's.opportunity_score DESC NULLS LAST, s.scorable DESC, s.orders DESC',
  product_score: 's.product_score DESC NULLS LAST',
  opportunity_score: 's.opportunity_score DESC NULLS LAST',
  growth: 's.growth DESC NULLS LAST',
  orders: 's.orders DESC',
  delivered: 's.delivered DESC',
  delivery_rate: 's.delivery_rate DESC NULLS LAST',
  cancellation_rate: 's.cancellation_rate ASC NULLS LAST',
  return_rate: 's.return_rate ASC NULLS LAST',
  profit: 's.margin_per_unit DESC NULLS LAST',
  stock: 's.available_stock DESC',
  newest: 'p.listed_at DESC',
};

export async function queryExplorer(
  rawFilters: ExplorerFilters,
  viewerId: number | null,
): Promise<ExplorerResult> {
  const filters = await applyPreset(rawFilters);

  const [latest] = await sql`
    SELECT MAX(snapshot_date) AS snapshot_date
    FROM product_metric_snapshots WHERE period_days = ${filters.periodDays}`;
  const snapshotDate: string | null = latest?.snapshot_date ?? null;

  if (!snapshotDate) {
    return {
      products: [],
      total: 0,
      page: filters.page,
      pageSize: filters.pageSize,
      totalPages: 0,
      snapshotDate: null,
    };
  }

  const conditions = [
    sql`s.snapshot_date = ${snapshotDate}`,
    sql`s.period_days = ${filters.periodDays}`,
    sql`p.active = TRUE`,
  ];

  if (filters.search) {
    // Full-text for whole tokens, trigram/ILIKE for partial and Arabic
    // substrings, SKU matched directly.
    const like = `%${filters.search}%`;
    conditions.push(sql`(
      to_tsvector('simple',
        coalesce(p.name_ar,'') || ' ' || coalesce(p.name_en,'') || ' ' ||
        coalesce(p.sku,'') || ' ' || coalesce(p.brand,''))
        @@ plainto_tsquery('simple', ${filters.search})
      OR p.name_ar ILIKE ${like}
      OR p.name_en ILIKE ${like}
      OR p.sku ILIKE ${like}
      OR p.brand ILIKE ${like}
      OR p.tags && ARRAY[${filters.search}]::text[]
    )`);
  }

  if (filters.categoryIds.length > 0) {
    // Match the category itself or any of its children, so picking a main
    // category includes its subcategories.
    conditions.push(sql`(
      p.category_id = ANY(${filters.categoryIds})
      OR c.parent_id = ANY(${filters.categoryIds})
    )`);
  }

  const gte = (column: ReturnType<typeof sql>, value: number | null) =>
    value !== null ? conditions.push(sql`${column} >= ${value}`) : null;
  const lte = (column: ReturnType<typeof sql>, value: number | null) =>
    value !== null ? conditions.push(sql`${column} <= ${value}`) : null;

  gte(sql`p.base_price`, filters.minBasePrice);
  lte(sql`p.base_price`, filters.maxBasePrice);
  gte(sql`p.recommended_selling_price`, filters.minSellPrice);
  lte(sql`p.recommended_selling_price`, filters.maxSellPrice);
  gte(sql`s.margin_per_unit`, filters.minProfit);
  gte(sql`s.margin_rate`, filters.minMarginRate);
  gte(sql`s.orders`, filters.minOrders);
  gte(sql`s.delivered`, filters.minDelivered);
  gte(sql`s.delivery_rate`, filters.minDeliveryRate);
  lte(sql`s.cancellation_rate`, filters.maxCancellationRate);
  lte(sql`s.return_rate`, filters.maxReturnRate);
  gte(sql`s.available_stock`, filters.minStock);
  gte(sql`s.growth`, filters.minGrowth);
  gte(sql`s.product_score`, filters.minProductScore);
  gte(sql`s.opportunity_score`, filters.minOpportunityScore);
  gte(sql`s.days_of_cover`, filters.minDaysOfCover);
  lte(sql`s.active_marketers`, filters.maxActiveMarketers);

  if (filters.stockStatuses.length > 0) {
    conditions.push(sql`s.stock_status = ANY(${filters.stockStatuses})`);
  }
  if (filters.competitionLevels.length > 0) {
    conditions.push(sql`s.competition = ANY(${filters.competitionLevels})`);
  }
  if (filters.trends.length > 0) {
    conditions.push(sql`s.trend = ANY(${filters.trends})`);
  }
  if (filters.requireScorable) {
    conditions.push(sql`s.scorable = TRUE`);
  }

  if (filters.maxAgeDays !== null) {
    conditions.push(
      sql`p.listed_at >= NOW() - (${filters.maxAgeDays} * INTERVAL '1 day')`,
    );
  }

  if (filters.ageBucket) {
    const days =
      filters.ageBucket === 'new' ? 2 : filters.ageBucket === 'last_7_days' ? 7 : 30;
    conditions.push(
      filters.ageBucket === 'older'
        ? sql`p.listed_at < NOW() - INTERVAL '30 days'`
        : sql`p.listed_at >= NOW() - (${days} * INTERVAL '1 day')`,
    );
  }

  const where = conditions.reduce((acc, cond, i) =>
    i === 0 ? cond : sql`${acc} AND ${cond}`,
  );

  const offset = (filters.page - 1) * filters.pageSize;

  const [countRow] = await sql`
    SELECT COUNT(*)::int AS total
    FROM product_metric_snapshots s
    JOIN products p ON p.id = s.product_id
    JOIN categories c ON c.id = p.category_id
    WHERE ${where}`;
  const total = countRow?.total ?? 0;

  const rows = await sql`
    SELECT
      p.id, p.sku, p.name_ar, p.name_en, p.brand, p.image_url,
      p.base_price, p.recommended_selling_price, p.listed_at,
      c.name_ar AS category_name_ar, c.name_en AS category_name_en,
      s.orders, s.delivered, s.delivery_rate, s.cancellation_rate, s.return_rate,
      s.growth, s.trend, s.available_stock, s.days_of_cover, s.stock_status,
      s.margin_rate, s.margin_per_unit, s.product_score, s.opportunity_score,
      s.score_band, s.confidence, s.scorable, s.competition, s.active_marketers,
      ${viewerId === null ? sql`FALSE` : sql`(w.id IS NOT NULL)`} AS watched
    FROM product_metric_snapshots s
    JOIN products p ON p.id = s.product_id
    JOIN categories c ON c.id = p.category_id
    ${
      viewerId === null
        ? sql``
        : sql`LEFT JOIN product_watchlists w
             ON w.product_id = p.id AND w.marketer_id = ${viewerId}`
    }
    WHERE ${where}
    ORDER BY ${sql.unsafe(SORT_SQL[filters.sort])}, p.id ASC
    LIMIT ${filters.pageSize} OFFSET ${offset}`;

  return {
    products: rows.map(mapProductRow),
    total,
    page: filters.page,
    pageSize: filters.pageSize,
    totalPages: Math.ceil(total / filters.pageSize),
    snapshotDate,
  };
}

export function mapProductRow(row: Record<string, unknown>): ExplorerProduct {
  const nullableNumber = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    id: row.id as number,
    sku: row.sku as string,
    nameAr: row.name_ar as string,
    nameEn: row.name_en as string,
    brand: (row.brand as string) ?? null,
    categoryNameAr: (row.category_name_ar as string) ?? '',
    categoryNameEn: (row.category_name_en as string) ?? '',
    imageUrl: (row.image_url as string) ?? null,
    basePrice: Number(row.base_price),
    recommendedSellingPrice: Number(row.recommended_selling_price),
    marginPerUnit: Number(row.margin_per_unit ?? 0),
    marginRate: nullableNumber(row.margin_rate),
    orders: Number(row.orders ?? 0),
    delivered: Number(row.delivered ?? 0),
    deliveryRate: nullableNumber(row.delivery_rate),
    cancellationRate: nullableNumber(row.cancellation_rate),
    returnRate: nullableNumber(row.return_rate),
    growth: nullableNumber(row.growth),
    trend: (row.trend as TrendLabel) ?? 'unknown',
    availableStock: Number(row.available_stock ?? 0),
    daysOfCover: nullableNumber(row.days_of_cover),
    stockStatus: (row.stock_status as StockStatus) ?? 'healthy',
    productScore: nullableNumber(row.product_score),
    opportunityScore: nullableNumber(row.opportunity_score),
    scoreBand: (row.score_band as string) ?? 'not_enough_data',
    confidence: (row.confidence as string) ?? 'insufficient',
    scorable: Boolean(row.scorable),
    competition: (row.competition as CompetitionLevel) ?? 'unknown',
    activeMarketers: Number(row.active_marketers ?? 0),
    listedAt: new Date(row.listed_at as string).toISOString(),
    watched: Boolean(row.watched),
  };
}
