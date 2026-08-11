/**
 * Database schema.
 *
 * Two families of table:
 *  - Operational tables (users, products, orders, ...) — the platform's system
 *    of record.
 *  - Snapshot tables (product_metric_snapshots, ...) — precomputed analytics.
 *    The explorer reads only these, never raw orders, so filtering and sorting
 *    stay indexable at 10k products and 1M+ orders.
 */

import {
  pgTable,
  serial,
  text,
  integer,
  numeric,
  timestamp,
  boolean,
  date,
  index,
  uniqueIndex,
  jsonb,
  primaryKey,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    /** 'marketer' | 'admin' — authorization is enforced server-side on this. */
    role: text('role').notNull().default('marketer'),
    passwordHash: text('password_hash').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    lastActiveAt: timestamp('last_active_at'),
  },
  (t) => ({
    emailIdx: uniqueIndex('users_email_idx').on(t.email),
    roleIdx: index('users_role_idx').on(t.role),
  }),
);

export const categories = pgTable(
  'categories',
  {
    id: serial('id').primaryKey(),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    parentId: integer('parent_id'),
  },
  (t) => ({
    parentIdx: index('categories_parent_idx').on(t.parentId),
  }),
);

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    sku: text('sku').notNull(),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    brand: text('brand'),
    categoryId: integer('category_id').notNull(),
    imageUrl: text('image_url'),
    /** What the marketer pays the platform, SAR, VAT-exclusive. */
    basePrice: numeric('base_price', { precision: 10, scale: 2 }).notNull(),
    recommendedSellingPrice: numeric('recommended_selling_price', {
      precision: 10,
      scale: 2,
    }).notNull(),
    tags: text('tags').array(),
    active: boolean('active').notNull().default(true),
    /** Listing date, which drives product age and the freshness factor. */
    listedAt: timestamp('listed_at').notNull().defaultNow(),
  },
  (t) => ({
    skuIdx: uniqueIndex('products_sku_idx').on(t.sku),
    categoryIdx: index('products_category_idx').on(t.categoryId),
    listedAtIdx: index('products_listed_at_idx').on(t.listedAt),
    // Full-text search across both languages is added as a GIN index in the
    // migration, since Drizzle cannot express tsvector expressions here.
  }),
);

export const inventory = pgTable(
  'inventory',
  {
    productId: integer('product_id').primaryKey(),
    available: integer('available').notNull().default(0),
    reserved: integer('reserved').notNull().default(0),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => ({
    availableIdx: index('inventory_available_idx').on(t.available),
  }),
);

/** A marketer's decision to sell a product, with their own price. */
export const marketerProducts = pgTable(
  'marketer_products',
  {
    id: serial('id').primaryKey(),
    marketerId: integer('marketer_id').notNull(),
    productId: integer('product_id').notNull(),
    sellingPrice: numeric('selling_price', { precision: 10, scale: 2 }).notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => ({
    uniq: uniqueIndex('marketer_products_uniq').on(t.marketerId, t.productId),
    productIdx: index('marketer_products_product_idx').on(t.productId),
    marketerIdx: index('marketer_products_marketer_idx').on(t.marketerId),
  }),
);

export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id').notNull(),
    marketerId: integer('marketer_id').notNull(),
    quantity: integer('quantity').notNull().default(1),
    /** Price the customer paid, per unit, SAR. */
    sellingPrice: numeric('selling_price', { precision: 10, scale: 2 }).notNull(),
    basePrice: numeric('base_price', { precision: 10, scale: 2 }).notNull(),
    /** Raw label as received from the courier, kept for auditing. */
    rawStatus: text('raw_status'),
    carrier: text('carrier'),
    /** Normalized status — the only status analytics may read. */
    status: text('status').notNull(),
    city: text('city').notNull(),
    region: text('region').notNull(),
    createdAt: timestamp('created_at').notNull(),
    deliveredAt: timestamp('delivered_at'),
  },
  (t) => ({
    // The explorer's aggregation job scans by product and date, filtering on
    // status; this composite covers that access path.
    productCreatedIdx: index('orders_product_created_idx').on(
      t.productId,
      t.createdAt,
      t.status,
    ),
    marketerCreatedIdx: index('orders_marketer_created_idx').on(
      t.marketerId,
      t.createdAt,
    ),
    statusIdx: index('orders_status_idx').on(t.status),
    regionIdx: index('orders_region_idx').on(t.region, t.productId),
    createdAtIdx: index('orders_created_at_idx').on(t.createdAt),
  }),
);

/**
 * Precomputed per-product metrics for one period, written by the aggregation
 * job. The explorer filters and sorts exclusively against this table.
 */
export const productMetricSnapshots = pgTable(
  'product_metric_snapshots',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id').notNull(),
    /** Period length in days: 1, 7, 14, 30 or 90. */
    periodDays: integer('period_days').notNull(),
    snapshotDate: date('snapshot_date').notNull(),

    orders: integer('orders').notNull().default(0),
    confirmed: integer('confirmed').notNull().default(0),
    delivered: integer('delivered').notNull().default(0),
    cancelled: integer('cancelled').notNull().default(0),
    returned: integer('returned').notNull().default(0),
    failedDelivery: integer('failed_delivery').notNull().default(0),

    prevOrders: integer('prev_orders').notNull().default(0),
    prevConfirmed: integer('prev_confirmed').notNull().default(0),
    prevDelivered: integer('prev_delivered').notNull().default(0),

    deliveryRate: numeric('delivery_rate', { precision: 6, scale: 4 }),
    cancellationRate: numeric('cancellation_rate', { precision: 6, scale: 4 }),
    returnRate: numeric('return_rate', { precision: 6, scale: 4 }),
    confirmationRate: numeric('confirmation_rate', { precision: 6, scale: 4 }),

    growth: numeric('growth', { precision: 8, scale: 4 }),
    trend: text('trend').notNull().default('unknown'),

    availableStock: integer('available_stock').notNull().default(0),
    daysOfCover: numeric('days_of_cover', { precision: 8, scale: 2 }),
    stockStatus: text('stock_status').notNull().default('healthy'),

    marginRate: numeric('margin_rate', { precision: 6, scale: 4 }),
    marginPerUnit: numeric('margin_per_unit', { precision: 10, scale: 2 }),

    activeMarketers: integer('active_marketers').notNull().default(0),
    newMarketers: integer('new_marketers').notNull().default(0),
    competition: text('competition').notNull().default('unknown'),

    productScore: numeric('product_score', { precision: 5, scale: 2 }),
    opportunityScore: numeric('opportunity_score', { precision: 5, scale: 2 }),
    scoreBand: text('score_band').notNull().default('not_enough_data'),
    confidence: text('confidence').notNull().default('insufficient'),
    /** False when the sample was too thin to score; drives "Not Enough Data". */
    scorable: boolean('scorable').notNull().default(false),

    /** Per-factor breakdown, so the UI can explain a score without recomputing. */
    factors: jsonb('factors'),

    computedAt: timestamp('computed_at').notNull().defaultNow(),
  },
  (t) => ({
    uniq: uniqueIndex('pms_product_period_date_uniq').on(
      t.productId,
      t.periodDays,
      t.snapshotDate,
    ),
    // Every explorer query filters on (snapshotDate, periodDays) then sorts by
    // one score; these cover the default and the most common sorts.
    opportunityIdx: index('pms_opportunity_idx').on(
      t.snapshotDate,
      t.periodDays,
      t.opportunityScore,
    ),
    productScoreIdx: index('pms_product_score_idx').on(
      t.snapshotDate,
      t.periodDays,
      t.productScore,
    ),
    growthIdx: index('pms_growth_idx').on(t.snapshotDate, t.periodDays, t.growth),
    ordersIdx: index('pms_orders_idx').on(t.snapshotDate, t.periodDays, t.orders),
  }),
);

/** Per-product, per-region delivery performance. */
export const deliveryMetricSnapshots = pgTable(
  'delivery_metric_snapshots',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id').notNull(),
    periodDays: integer('period_days').notNull(),
    snapshotDate: date('snapshot_date').notNull(),
    region: text('region').notNull(),
    city: text('city'),
    orders: integer('orders').notNull().default(0),
    delivered: integer('delivered').notNull().default(0),
    deliveryRate: numeric('delivery_rate', { precision: 6, scale: 4 }),
    /** False when the region's sample is below the regional minimum. */
    scorable: boolean('scorable').notNull().default(false),
  },
  (t) => ({
    uniq: uniqueIndex('dms_uniq').on(
      t.productId,
      t.periodDays,
      t.snapshotDate,
      t.region,
    ),
    productIdx: index('dms_product_idx').on(t.productId, t.snapshotDate),
  }),
);

/** Daily order/delivery counts powering the trend chart. */
export const productDailyStats = pgTable(
  'product_daily_stats',
  {
    productId: integer('product_id').notNull(),
    day: date('day').notNull(),
    orders: integer('orders').notNull().default(0),
    delivered: integer('delivered').notNull().default(0),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.productId, t.day] }),
    dayIdx: index('pds_day_idx').on(t.day),
  }),
);

/** Server-persisted watchlist. Never localStorage. */
export const productWatchlists = pgTable(
  'product_watchlists',
  {
    id: serial('id').primaryKey(),
    marketerId: integer('marketer_id').notNull(),
    productId: integer('product_id').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    /** Metric values at save time, so changes since can be highlighted. */
    snapshotAtSave: jsonb('snapshot_at_save'),
  },
  (t) => ({
    uniq: uniqueIndex('watchlist_uniq').on(t.marketerId, t.productId),
    marketerIdx: index('watchlist_marketer_idx').on(t.marketerId),
  }),
);

export const creatives = pgTable(
  'creatives',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id').notNull(),
    /** 'image' | 'video' | 'ugc' | 'ad_copy' | 'hook' | 'description' */
    type: text('type').notNull(),
    /** 'meta' | 'tiktok' | 'snapchat' | 'generic' */
    platform: text('platform').notNull().default('generic'),
    /** 'vertical' | 'square' | 'story' | 'reel' | null for text assets */
    format: text('format'),
    url: text('url'),
    textContent: text('text_content'),
    downloads: integer('downloads').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => ({
    productIdx: index('creatives_product_idx').on(t.productId, t.type),
  }),
);

/** Admin-editable analytics weights/thresholds, overriding code defaults. */
export const analyticsConfig = pgTable('analytics_config', {
  id: serial('id').primaryKey(),
  config: jsonb('config').notNull(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  updatedBy: integer('updated_by'),
});

export const sessions = pgTable(
  'sessions',
  {
    token: text('token').primaryKey(),
    userId: integer('user_id').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
  },
  (t) => ({
    userIdx: index('sessions_user_idx').on(t.userId),
  }),
);
