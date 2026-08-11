/**
 * Demo data generator.
 *
 * IMPORTANT: everything this writes is synthetic. It exists so the analytics
 * pipeline can be exercised end-to-end in this reference build. It is NOT
 * market data and must never be presented as real platform performance. When
 * this app is pointed at the production database, this script is not run.
 *
 * The generator is deterministic (seeded PRNG) so runs are reproducible, and
 * deliberately produces a spread of product archetypes — winners, saturated
 * products, thin-sample products, stock-starved products — so every branch of
 * the scoring and confidence logic is reachable.
 */

import { sql } from '../src/db/client.ts';
import { normalizeOrderStatus } from '../src/core/order-status.ts';
import { hashPassword } from '../src/lib/password.ts';

/** Mulberry32: small, fast, deterministic. */
function makeRng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = makeRng(20260811);

const randInt = (min: number, max: number) =>
  Math.floor(rng() * (max - min + 1)) + min;
const pick = <T,>(items: readonly T[]): T => items[Math.floor(rng() * items.length)];
const chance = (p: number) => rng() < p;

const CATEGORIES: Array<{ ar: string; en: string; subs: Array<[string, string]> }> = [
  {
    ar: 'إلكترونيات',
    en: 'Electronics',
    subs: [
      ['سماعات', 'Audio'],
      ['إكسسوارات الجوال', 'Phone Accessories'],
      ['أجهزة منزلية ذكية', 'Smart Home'],
    ],
  },
  {
    ar: 'الجمال والعناية',
    en: 'Beauty & Care',
    subs: [
      ['العناية بالبشرة', 'Skincare'],
      ['العناية بالشعر', 'Hair Care'],
      ['أدوات التجميل', 'Beauty Tools'],
    ],
  },
  {
    ar: 'المنزل والمطبخ',
    en: 'Home & Kitchen',
    subs: [
      ['أدوات المطبخ', 'Kitchen Tools'],
      ['تنظيم المنزل', 'Home Organization'],
    ],
  },
  {
    ar: 'الرياضة واللياقة',
    en: 'Sports & Fitness',
    subs: [
      ['معدات رياضية', 'Equipment'],
      ['ملابس رياضية', 'Activewear'],
    ],
  },
  {
    ar: 'الأطفال',
    en: 'Kids',
    subs: [
      ['ألعاب', 'Toys'],
      ['مستلزمات الأطفال', 'Baby Essentials'],
    ],
  },
];

const PRODUCT_NOUNS: Array<[string, string]> = [
  ['سماعات بلوتوث', 'Bluetooth Earbuds'],
  ['ساعة ذكية', 'Smart Watch'],
  ['شاحن لاسلكي', 'Wireless Charger'],
  ['مكبر صوت محمول', 'Portable Speaker'],
  ['حامل جوال للسيارة', 'Car Phone Mount'],
  ['سيروم فيتامين سي', 'Vitamin C Serum'],
  ['مجفف شعر', 'Hair Dryer'],
  ['فرشاة تنظيف الوجه', 'Facial Cleansing Brush'],
  ['زيت الأرغان', 'Argan Oil'],
  ['قلاية هوائية', 'Air Fryer'],
  ['منظم أدراج', 'Drawer Organizer'],
  ['خلاط كهربائي', 'Electric Blender'],
  ['حصيرة يوغا', 'Yoga Mat'],
  ['أحزمة مقاومة', 'Resistance Bands'],
  ['زجاجة ماء رياضية', 'Sports Water Bottle'],
  ['لعبة تعليمية', 'Educational Toy'],
  ['حقيبة أطفال', 'Kids Backpack'],
  ['مصباح ليلي', 'Night Light'],
  ['منقي هواء', 'Air Purifier'],
  ['كاميرا مراقبة', 'Security Camera'],
];

const MODIFIERS: Array<[string, string]> = [
  ['برو', 'Pro'],
  ['ماكس', 'Max'],
  ['لايت', 'Lite'],
  ['بلس', 'Plus'],
  ['الجيل الثاني', 'Gen 2'],
  ['النسخة المطورة', 'Upgraded'],
  ['اللاسلكية', 'Wireless'],
  ['المحمولة', 'Portable'],
];

const BRANDS = ['Aura', 'Nexo', 'Mira', 'Volt', 'Kaya', 'Zen', 'Orbit', null];

/** Saudi regions with their cities, weighted by rough population share. */
const REGIONS: Array<{ region: string; cities: string[]; weight: number }> = [
  { region: 'الرياض', cities: ['الرياض', 'الخرج', 'الدرعية'], weight: 32 },
  { region: 'مكة المكرمة', cities: ['جدة', 'مكة المكرمة', 'الطائف'], weight: 28 },
  { region: 'المنطقة الشرقية', cities: ['الدمام', 'الخبر', 'الأحساء'], weight: 16 },
  { region: 'المدينة المنورة', cities: ['المدينة المنورة', 'ينبع'], weight: 8 },
  { region: 'عسير', cities: ['أبها', 'خميس مشيط'], weight: 6 },
  { region: 'القصيم', cities: ['بريدة', 'عنيزة'], weight: 5 },
  { region: 'تبوك', cities: ['تبوك'], weight: 3 },
  { region: 'جازان', cities: ['جازان'], weight: 2 },
];

const CARRIERS = ['smsa', 'aramex', 'naqel', 'splx'];

/** Raw courier labels, so the normalization layer is exercised on real input. */
const RAW_STATUS_LABELS: Record<string, string[]> = {
  pending: ['pending', 'new', 'قيد الانتظار'],
  confirmed: ['confirmed', 'accepted', 'مؤكد'],
  processing: ['processing', 'preparing', 'قيد التجهيز'],
  shipped: ['shipped', 'in transit', 'تم الشحن'],
  out_for_delivery: ['out for delivery', 'with courier', 'خارج للتوصيل'],
  delivered: ['delivered', 'completed', 'تم التوصيل'],
  cancelled: ['cancelled', 'canceled', 'ملغي'],
  returned: ['returned', 'rto', 'مرتجع'],
  failed_delivery: ['failed delivery', 'undelivered', 'فشل التوصيل'],
};

function weightedRegion() {
  const total = REGIONS.reduce((s, r) => s + r.weight, 0);
  let roll = rng() * total;
  for (const r of REGIONS) {
    roll -= r.weight;
    if (roll <= 0) return r;
  }
  return REGIONS[0];
}

/**
 * Product archetypes. Each defines the *underlying* behaviour; the scores are
 * then computed from the generated orders, never assigned.
 */
type Archetype =
  | 'winner'
  | 'saturated'
  | 'hidden_gem'
  | 'declining'
  | 'thin_data'
  | 'stock_starved'
  | 'high_return'
  | 'average';

const ARCHETYPE_MIX: Archetype[] = [
  ...Array(6).fill('winner'),
  ...Array(8).fill('saturated'),
  ...Array(10).fill('hidden_gem'),
  ...Array(8).fill('declining'),
  ...Array(14).fill('thin_data'),
  ...Array(6).fill('stock_starved'),
  ...Array(5).fill('high_return'),
  ...Array(23).fill('average'),
];

interface ArchetypeProfile {
  dailyOrders: [number, number];
  deliveryRate: number;
  cancellationRate: number;
  returnRate: number;
  growthFactor: number;
  marketers: [number, number];
  stockDays: number;
  marginRate: [number, number];
}

function profileFor(archetype: Archetype): ArchetypeProfile {
  switch (archetype) {
    case 'winner':
      return {
        dailyOrders: [14, 30],
        deliveryRate: 0.86,
        cancellationRate: 0.08,
        returnRate: 0.03,
        growthFactor: 1.22,
        marketers: [12, 25],
        stockDays: 45,
        marginRate: [0.4, 0.55],
      };
    case 'saturated':
      return {
        dailyOrders: [18, 40],
        deliveryRate: 0.82,
        cancellationRate: 0.1,
        returnRate: 0.04,
        growthFactor: 1.01,
        marketers: [45, 90],
        stockDays: 30,
        marginRate: [0.25, 0.35],
      };
    case 'hidden_gem':
      return {
        dailyOrders: [4, 10],
        deliveryRate: 0.88,
        cancellationRate: 0.07,
        returnRate: 0.02,
        growthFactor: 1.18,
        marketers: [2, 7],
        stockDays: 40,
        marginRate: [0.38, 0.5],
      };
    case 'declining':
      return {
        dailyOrders: [5, 14],
        deliveryRate: 0.72,
        cancellationRate: 0.16,
        returnRate: 0.07,
        growthFactor: 0.72,
        marketers: [8, 20],
        stockDays: 60,
        marginRate: [0.2, 0.32],
      };
    case 'thin_data':
      return {
        dailyOrders: [0, 1],
        deliveryRate: 0.8,
        cancellationRate: 0.1,
        returnRate: 0.04,
        growthFactor: 1.06,
        marketers: [1, 3],
        stockDays: 50,
        marginRate: [0.3, 0.45],
      };
    case 'stock_starved':
      return {
        dailyOrders: [10, 22],
        deliveryRate: 0.84,
        cancellationRate: 0.09,
        returnRate: 0.03,
        growthFactor: 1.2,
        marketers: [6, 14],
        stockDays: 3,
        marginRate: [0.33, 0.45],
      };
    case 'high_return':
      return {
        dailyOrders: [8, 18],
        deliveryRate: 0.78,
        cancellationRate: 0.13,
        returnRate: 0.18,
        growthFactor: 1.06,
        marketers: [5, 15],
        stockDays: 35,
        marginRate: [0.3, 0.42],
      };
    default:
      return {
        dailyOrders: [3, 9],
        deliveryRate: 0.79,
        cancellationRate: 0.11,
        returnRate: 0.05,
        growthFactor: 1.03,
        marketers: [4, 12],
        stockDays: 25,
        marginRate: [0.28, 0.4],
      };
  }
}

const DAYS_OF_HISTORY = 120;
const PRODUCT_COUNT = 240;
const MARKETER_COUNT = 60;

async function main() {
  console.log('Seeding demo data (synthetic — not real market data)...');

  await sql`TRUNCATE TABLE
    product_watchlists, creatives, product_daily_stats,
    delivery_metric_snapshots, product_metric_snapshots,
    orders, marketer_products, inventory, products, categories,
    sessions, analytics_config, users RESTART IDENTITY CASCADE`;

  // --- Users -------------------------------------------------------------
  // Demo password for every seeded account. Hashed with the same scrypt
  // function the login route verifies against, so these accounts log in for
  // real rather than through a seed-only shortcut.
  const passwordHash = hashPassword('demo1234');

  const userRows: Array<{ email: string; name: string; role: string }> = [
    { email: 'admin@makhazen.sa', name: 'مدير المنصة', role: 'admin' },
  ];
  for (let i = 1; i <= MARKETER_COUNT; i++) {
    userRows.push({
      email: `marketer${i}@makhazen.sa`,
      name: `مسوق ${i}`,
      role: 'marketer',
    });
  }
  const users = await sql`
    INSERT INTO users ${sql(
      userRows.map((u) => ({ ...u, password_hash: passwordHash })),
      'email',
      'name',
      'role',
      'password_hash',
    )}
    RETURNING id, role`;
  const marketerIds = users.filter((u) => u.role === 'marketer').map((u) => u.id);
  console.log(`  users: ${users.length}`);

  // --- Categories --------------------------------------------------------
  const categoryIds: Array<{ id: number; parentId: number }> = [];
  for (const cat of CATEGORIES) {
    const [parent] = await sql`
      INSERT INTO categories (name_ar, name_en) VALUES (${cat.ar}, ${cat.en})
      RETURNING id`;
    for (const [subAr, subEn] of cat.subs) {
      const [sub] = await sql`
        INSERT INTO categories (name_ar, name_en, parent_id)
        VALUES (${subAr}, ${subEn}, ${parent.id}) RETURNING id`;
      categoryIds.push({ id: sub.id, parentId: parent.id });
    }
  }
  console.log(`  categories: ${CATEGORIES.length} main, ${categoryIds.length} sub`);

  // --- Products ----------------------------------------------------------
  const now = new Date();
  const products: Array<{
    id: number;
    archetype: Archetype;
    basePrice: number;
    listedAt: Date;
  }> = [];

  for (let i = 0; i < PRODUCT_COUNT; i++) {
    const archetype = pick(ARCHETYPE_MIX) as Archetype;
    const profile = profileFor(archetype);
    const [nounAr, nounEn] = pick(PRODUCT_NOUNS);
    const [modAr, modEn] = pick(MODIFIERS);
    const brand = pick(BRANDS);
    const category = pick(categoryIds);

    const basePrice = randInt(25, 320);
    const marginRate =
      profile.marginRate[0] + rng() * (profile.marginRate[1] - profile.marginRate[0]);
    const sellingPrice = Math.round(basePrice / (1 - marginRate));

    // Newer products exist so the freshness factor and "new" trend are reachable.
    const ageDays = chance(0.15) ? randInt(1, 13) : randInt(20, DAYS_OF_HISTORY);
    const listedAt = new Date(now.getTime() - ageDays * 86400_000);

    const [row] = await sql`
      INSERT INTO products (
        sku, name_ar, name_en, brand, category_id, image_url,
        base_price, recommended_selling_price, tags, listed_at
      ) VALUES (
        ${`MKZ-${String(i + 1).padStart(5, '0')}`},
        ${`${nounAr} ${modAr}`},
        ${`${brand ? brand + ' ' : ''}${nounEn} ${modEn}`},
        ${brand},
        ${category.id},
        ${null},
        ${basePrice},
        ${sellingPrice},
        ${[nounEn.toLowerCase().split(' ')[0], modEn.toLowerCase(), nounAr]},
        ${listedAt.toISOString()}
      ) RETURNING id`;

    products.push({ id: row.id, archetype, basePrice, listedAt });
  }
  console.log(`  products: ${products.length}`);

  // --- Inventory, marketer listings, orders ------------------------------
  let orderCount = 0;

  for (const product of products) {
    const profile = profileFor(product.archetype);
    const productAgeDays = Math.min(
      DAYS_OF_HISTORY,
      Math.round((now.getTime() - product.listedAt.getTime()) / 86400_000),
    );

    const marketerCount = Math.min(
      marketerIds.length,
      randInt(profile.marketers[0], profile.marketers[1]),
    );
    const sellers = [...marketerIds]
      .sort(() => rng() - 0.5)
      .slice(0, Math.max(1, marketerCount));

    const [{ recommended_selling_price: rsp }] = await sql`
      SELECT recommended_selling_price FROM products WHERE id = ${product.id}`;

    for (const marketerId of sellers) {
      // Marketers price around the recommendation, not exactly at it.
      const price = Math.round(Number(rsp) * (0.92 + rng() * 0.2));
      await sql`
        INSERT INTO marketer_products (marketer_id, product_id, selling_price)
        VALUES (${marketerId}, ${product.id}, ${price})
        ON CONFLICT DO NOTHING`;
    }

    const orderBatch: Array<Record<string, unknown>> = [];

    for (let dayOffset = productAgeDays; dayOffset >= 0; dayOffset--) {
      const dayDate = new Date(now.getTime() - dayOffset * 86400_000);
      // Ramp demand across the window so period-over-period growth is real,
      // not injected: recent days get the growth factor applied.
      const recencyRatio = 1 - dayOffset / Math.max(1, productAgeDays);
      const growthMultiplier =
        1 + (profile.growthFactor - 1) * recencyRatio;

      const baseDaily = randInt(profile.dailyOrders[0], profile.dailyOrders[1]);
      const dayOrders = Math.max(0, Math.round(baseDaily * growthMultiplier));

      for (let o = 0; o < dayOrders; o++) {
        const regionInfo = weightedRegion();
        const city = pick(regionInfo.cities);
        const marketerId = pick(sellers);

        // Regional delivery varies, so per-region intelligence has real spread.
        const regionalPenalty =
          regionInfo.weight >= 16 ? 0 : regionInfo.weight >= 5 ? 0.06 : 0.14;

        let status: string;
        if (chance(profile.cancellationRate)) {
          status = 'cancelled';
        } else {
          const effectiveDelivery = Math.max(
            0.2,
            profile.deliveryRate - regionalPenalty,
          );
          if (chance(effectiveDelivery)) {
            status = chance(profile.returnRate) ? 'returned' : 'delivered';
          } else if (chance(0.5)) {
            status = 'failed_delivery';
          } else {
            // Recent orders are legitimately still in flight.
            status = dayOffset <= 4 ? pick(['shipped', 'out_for_delivery', 'processing']) : 'failed_delivery';
          }
        }

        const carrier = pick(CARRIERS);
        const rawStatus = pick(RAW_STATUS_LABELS[status]);
        // Round-trip through the normalizer so seeded data cannot disagree
        // with what the production ingest path would produce.
        const normalized = normalizeOrderStatus(rawStatus, carrier);
        if (normalized.status === null) {
          throw new Error(`Seed produced an unmappable status: ${rawStatus}`);
        }

        const hour = randInt(9, 23);
        const createdAt = new Date(dayDate);
        createdAt.setHours(hour, randInt(0, 59), 0, 0);

        orderBatch.push({
          product_id: product.id,
          marketer_id: marketerId,
          quantity: 1,
          selling_price: Math.round(Number(rsp) * (0.92 + rng() * 0.2)),
          base_price: product.basePrice,
          raw_status: rawStatus,
          carrier,
          status: normalized.status,
          city,
          region: regionInfo.region,
          created_at: createdAt.toISOString(),
          delivered_at:
            normalized.status === 'delivered'
              ? new Date(createdAt.getTime() + randInt(1, 5) * 86400_000).toISOString()
              : null,
        });
      }
    }

    if (orderBatch.length > 0) {
      // Chunked to keep parameter counts within Postgres limits.
      for (let i = 0; i < orderBatch.length; i += 500) {
        const chunk = orderBatch.slice(i, i + 500);
        await sql`INSERT INTO orders ${sql(
          chunk,
          'product_id', 'marketer_id', 'quantity', 'selling_price', 'base_price',
          'raw_status', 'carrier', 'status', 'city', 'region',
          'created_at', 'delivered_at',
        )}`;
      }
      orderCount += orderBatch.length;
    }

    // Stock is derived from the archetype's intended days of cover and its
    // actual recent velocity, so stock status reflects real demand.
    const delivered30 = orderBatch.filter(
      (o) =>
        o.status === 'delivered' &&
        new Date(o.created_at as string).getTime() >
          now.getTime() - 30 * 86400_000,
    ).length;
    const dailyVelocity = delivered30 / 30;
    const available = Math.max(
      0,
      Math.round(dailyVelocity * profile.stockDays) + randInt(0, 40),
    );

    await sql`
      INSERT INTO inventory (product_id, available, reserved)
      VALUES (${product.id}, ${available}, ${randInt(0, Math.max(1, Math.round(available * 0.08)))})
      ON CONFLICT (product_id) DO UPDATE SET available = EXCLUDED.available`;
  }

  console.log(`  orders: ${orderCount}`);

  // --- Creatives ---------------------------------------------------------
  let creativeCount = 0;
  for (const product of products) {
    if (!chance(0.65)) continue;
    const [{ name_ar: nameAr, name_en: nameEn }] = await sql`
      SELECT name_ar, name_en FROM products WHERE id = ${product.id}`;

    const assets: Array<Record<string, unknown>> = [];
    for (let i = 0; i < randInt(1, 3); i++) {
      assets.push({
        product_id: product.id,
        type: 'image',
        platform: pick(['meta', 'tiktok', 'snapchat', 'generic']),
        format: pick(['vertical', 'square', 'story']),
        url: null,
        text_content: null,
        downloads: randInt(0, 120),
      });
    }
    if (chance(0.5)) {
      assets.push({
        product_id: product.id,
        type: 'video',
        platform: pick(['meta', 'tiktok', 'snapchat']),
        format: pick(['vertical', 'reel']),
        url: null,
        text_content: null,
        downloads: randInt(0, 90),
      });
    }
    assets.push({
      product_id: product.id,
      type: 'ad_copy',
      platform: 'generic',
      format: null,
      url: null,
      text_content: `${nameAr} — جودة عالية وتوصيل سريع لجميع مدن المملكة. الدفع عند الاستلام متاح.`,
      downloads: randInt(0, 60),
    });
    assets.push({
      product_id: product.id,
      type: 'hook',
      platform: pick(['meta', 'tiktok']),
      format: null,
      url: null,
      text_content: `جربت ${nameAr}؟ شوف الفرق من أول استخدام.`,
      downloads: randInt(0, 40),
    });
    assets.push({
      product_id: product.id,
      type: 'description',
      platform: 'generic',
      format: null,
      url: null,
      text_content: `${nameEn} — durable build, fast nationwide delivery, cash on delivery supported.`,
      downloads: randInt(0, 30),
    });

    await sql`INSERT INTO creatives ${sql(
      assets,
      'product_id', 'type', 'platform', 'format', 'url', 'text_content', 'downloads',
    )}`;
    creativeCount += assets.length;
  }
  console.log(`  creatives: ${creativeCount}`);

  // --- A few watchlist entries for the demo marketer ---------------------
  const demoMarketer = marketerIds[0];
  const watched = products.slice(0, 6);
  for (const p of watched) {
    await sql`
      INSERT INTO product_watchlists (marketer_id, product_id)
      VALUES (${demoMarketer}, ${p.id}) ON CONFLICT DO NOTHING`;
  }

  console.log('Seed complete.');
  await sql.end();
}

main().catch((error) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
