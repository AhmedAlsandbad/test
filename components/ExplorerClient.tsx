'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { ExplorerProduct, ExplorerResult } from '../src/lib/explorer-query.ts';
import { ProductCard } from './ProductCard.tsx';
import { ProductTable } from './ProductTable.tsx';
import { FiltersPanel, EMPTY_FILTERS, type Category, type FilterValues } from './FiltersPanel.tsx';
import { ProductDetailDrawer } from './ProductDetailDrawer.tsx';
import { CompareTray } from './CompareTray.tsx';
import { SORT_LABELS, PERIOD_LABELS } from '../src/lib/format.ts';

const PRESETS: Array<{ key: string; icon: string; label: string }> = [
  { key: 'trending', icon: '🔥', label: 'الأكثر رواجاً' },
  { key: 'hidden_gems', icon: '💎', label: 'فرص مخفية' },
  { key: 'new_products', icon: '🆕', label: 'منتجات جديدة' },
  { key: 'high_stock', icon: '📦', label: 'مخزون وفير' },
  { key: 'high_delivery', icon: '✅', label: 'توصيل عالي' },
  { key: 'high_margin', icon: '💰', label: 'هامش مرتفع' },
  { key: 'fast_movers', icon: '⚡', label: 'الأسرع مبيعاً' },
  { key: 'good_for_testing', icon: '🧪', label: 'مناسب للتجربة' },
];

const PERIODS = [1, 7, 14, 30, 90];
const SORTS = [
  'recommended',
  'opportunity_score',
  'product_score',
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

/** Percent-style filters are entered as 0-100 but sent as 0-1 fractions. */
function pctToFraction(value: string): string {
  if (!value.trim()) return '';
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return String(num / 100);
}

function fractionToPct(value: string | null): string {
  if (!value) return '';
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return String(Math.round(num * 100));
}

function filtersToParams(
  filters: FilterValues,
  extras: {
    search: string;
    period: number;
    sort: string;
    preset: string | null;
    page: number;
    view: string;
  },
): URLSearchParams {
  const params = new URLSearchParams();
  const set = (key: string, value: string | number | boolean | null) => {
    if (value === null || value === '' || value === false) return;
    params.set(key, String(value));
  };

  set('q', extras.search);
  if (extras.period !== 30) set('period', extras.period);
  if (extras.sort !== 'recommended') set('sort', extras.sort);
  set('preset', extras.preset);
  if (extras.page > 1) set('page', extras.page);
  if (extras.view !== 'cards') set('view', extras.view);

  if (filters.categories.length) set('categories', filters.categories.join(','));
  set('minBase', filters.minBase);
  set('maxBase', filters.maxBase);
  set('minMargin', pctToFraction(filters.minMargin));
  set('minDelivery', pctToFraction(filters.minDelivery));
  set('maxCancel', pctToFraction(filters.maxCancel));
  set('maxReturn', pctToFraction(filters.maxReturn));
  set('minStock', filters.minStock);
  if (filters.stockStatus.length) set('stockStatus', filters.stockStatus.join(','));
  set('minGrowth', pctToFraction(filters.minGrowth));
  set('minScore', filters.minScore);
  set('minOpportunity', filters.minOpportunity);
  if (filters.competition.length) set('competition', filters.competition.join(','));
  if (filters.trend.length) set('trend', filters.trend.join(','));
  set('age', filters.age);
  set('maxMarketers', filters.maxMarketers);
  if (filters.scorable) set('scorable', '1');

  return params;
}

function paramsToFilters(params: URLSearchParams): FilterValues {
  return {
    categories: (params.get('categories') ?? '')
      .split(',')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0),
    minBase: params.get('minBase') ?? '',
    maxBase: params.get('maxBase') ?? '',
    minMargin: fractionToPct(params.get('minMargin')),
    minDelivery: fractionToPct(params.get('minDelivery')),
    maxCancel: fractionToPct(params.get('maxCancel')),
    maxReturn: fractionToPct(params.get('maxReturn')),
    minStock: params.get('minStock') ?? '',
    stockStatus: (params.get('stockStatus') ?? '').split(',').filter(Boolean),
    minGrowth: fractionToPct(params.get('minGrowth')),
    minScore: params.get('minScore') ?? '',
    minOpportunity: params.get('minOpportunity') ?? '',
    competition: (params.get('competition') ?? '').split(',').filter(Boolean),
    trend: (params.get('trend') ?? '').split(',').filter(Boolean),
    age: params.get('age') ?? '',
    maxMarketers: params.get('maxMarketers') ?? '',
    scorable: params.get('scorable') === '1',
  };
}

export function ExplorerClient({ categories }: { categories: Category[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [filters, setFilters] = useState<FilterValues>(() =>
    paramsToFilters(new URLSearchParams(searchParams.toString())),
  );
  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [period, setPeriod] = useState(Number(searchParams.get('period')) || 30);
  const [sort, setSort] = useState(searchParams.get('sort') ?? 'recommended');
  const [preset, setPreset] = useState<string | null>(searchParams.get('preset'));
  const [page, setPage] = useState(Number(searchParams.get('page')) || 1);
  const [view, setView] = useState(searchParams.get('view') ?? 'cards');

  const [result, setResult] = useState<ExplorerResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [openProductId, setOpenProductId] = useState<number | null>(null);

  // A generation counter discards responses from superseded requests, so a
  // slow early query cannot overwrite the results of a later one.
  const generation = useRef(0);

  const queryString = useMemo(
    () =>
      filtersToParams(filters, { search, period, sort, preset, page, view }).toString(),
    [filters, search, period, sort, preset, page, view],
  );

  // Keep the URL in sync so refresh, back navigation and sharing all work.
  useEffect(() => {
    const current = searchParams.toString();
    if (current !== queryString) {
      router.replace(`/tools/product-explorer${queryString ? `?${queryString}` : ''}`, {
        scroll: false,
      });
    }
    // searchParams intentionally omitted: this effect pushes state outward,
    // and reacting to its own write would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryString, router]);

  const fetchResults = useCallback(
    async (qs: string) => {
      const id = ++generation.current;
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(`/api/explorer?${qs}`, {
          headers: { accept: 'application/json' },
        });
        const body = await response.json();

        if (id !== generation.current) return;

        if (!response.ok || !body.ok) {
          setError(body.error ?? 'تعذر تحميل النتائج.');
          setResult(null);
          return;
        }
        setResult(body.data as ExplorerResult);
      } catch {
        if (id !== generation.current) return;
        setError('تعذر الاتصال بالخادم. تحقق من اتصالك وحاول مجدداً.');
        setResult(null);
      } finally {
        if (id === generation.current) setLoading(false);
      }
    },
    [],
  );

  // Debounced so typing does not fire a request per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => fetchResults(queryString), 300);
    return () => clearTimeout(timer);
  }, [queryString, fetchResults]);

  // Any change to the result set returns to the first page, otherwise a
  // narrowed filter can strand the user on an empty page 7.
  const resetPage = () => setPage(1);

  const handleFilters = (next: FilterValues) => {
    setFilters(next);
    resetPage();
  };

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    setPreset(null);
    setSearch('');
    resetPage();
  };

  const togglePreset = (key: string) => {
    setPreset(preset === key ? null : key);
    resetPage();
  };

  const toggleSelect = (id: number) => {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((x) => x !== id)
        : current.length >= 4
          ? current
          : [...current, id],
    );
  };

  const toggleWatch = async (product: ExplorerProduct) => {
    const nextWatched = !product.watched;

    // Optimistic: the row flips immediately and is reverted if the write fails.
    setResult((current) =>
      current
        ? {
            ...current,
            products: current.products.map((p) =>
              p.id === product.id ? { ...p, watched: nextWatched } : p,
            ),
          }
        : current,
    );

    try {
      const response = nextWatched
        ? await fetch('/api/watchlist', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ productId: product.id }),
          })
        : await fetch(`/api/watchlist?productId=${product.id}`, { method: 'DELETE' });

      if (!response.ok) throw new Error('failed');
    } catch {
      setResult((current) =>
        current
          ? {
              ...current,
              products: current.products.map((p) =>
                p.id === product.id ? { ...p, watched: !nextWatched } : p,
              ),
            }
          : current,
      );
      setError('تعذر حفظ المنتج. حاول مرة أخرى.');
    }
  };

  const activeFilterCount =
    Object.entries(filters).filter(([, value]) =>
      Array.isArray(value) ? value.length > 0 : value !== '' && value !== false,
    ).length + (preset ? 1 : 0);

  return (
    <div className="flex flex-col gap-3">
      {/* Top bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-full sm:basis-64">
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                resetPage();
              }}
              placeholder="ابحث بالاسم أو الرمز أو العلامة..."
              aria-label="بحث عن منتج"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-[13px] focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-200"
            />
          </div>

          <select
            value={period}
            onChange={(e) => {
              setPeriod(Number(e.target.value));
              resetPage();
            }}
            aria-label="الفترة الزمنية"
            className="rounded-xl border border-slate-200 px-2.5 py-2 text-[13px] focus:border-brand-400 focus:outline-none"
          >
            {PERIODS.map((p) => (
              <option key={p} value={p}>
                {PERIOD_LABELS[p]}
              </option>
            ))}
          </select>

          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              resetPage();
            }}
            aria-label="ترتيب النتائج"
            className="rounded-xl border border-slate-200 px-2.5 py-2 text-[13px] focus:border-brand-400 focus:outline-none"
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {SORT_LABELS[s]}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            className="rounded-xl border border-slate-200 px-2.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50 lg:hidden"
          >
            الفلاتر
            {activeFilterCount > 0 && (
              <span className="ltr-num ms-1 rounded-full bg-brand-600 px-1.5 text-[11px] text-white">
                {activeFilterCount}
              </span>
            )}
          </button>

          <div className="flex overflow-hidden rounded-xl border border-slate-200">
            {(['cards', 'table'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setView(mode)}
                aria-pressed={view === mode}
                className={`px-2.5 py-2 text-[12px] ${
                  view === mode ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {mode === 'cards' ? 'بطاقات' : 'جدول'}
              </button>
            ))}
          </div>
        </div>

        {/* Presets */}
        <div className="scroll-x mt-2.5 flex gap-1.5 pb-1">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => togglePreset(p.key)}
              aria-pressed={preset === p.key}
              className={`shrink-0 rounded-full border px-2.5 py-1.5 text-[12px] transition ${
                preset === p.key
                  ? 'border-brand-500 bg-brand-600 font-medium text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span aria-hidden="true">{p.icon}</span> {p.label}
            </button>
          ))}
        </div>

        <div className="mt-2 flex items-center justify-between text-[12px] text-slate-500">
          <span>
            {loading
              ? 'جاري التحميل...'
              : result
                ? <>
                    <span className="ltr-num font-semibold text-slate-700">
                      {result.total.toLocaleString('en-US')}
                    </span>{' '}
                    منتج
                  </>
                : ''}
          </span>
          {result?.snapshotDate && (
            <span className="ltr-num text-[11px] text-slate-400">
              آخر تحديث: {result.snapshotDate}
            </span>
          )}
        </div>
      </div>

      <div className="flex gap-3">
        {/* Desktop sidebar */}
        <aside className="hidden w-64 shrink-0 self-start rounded-2xl border border-slate-200 bg-white p-3 lg:block">
          <FiltersPanel
            value={filters}
            onChange={handleFilters}
            onClear={clearFilters}
            categories={categories}
          />
        </aside>

        <div className="min-w-0 flex-1">
          {error && (
            <div
              role="alert"
              className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => fetchResults(queryString)}
                className="shrink-0 rounded-lg border border-red-300 px-2 py-1 text-[12px] hover:bg-red-100"
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {loading && !result && <SkeletonGrid />}

          {!loading && result && result.products.length === 0 && (
            <EmptyState onClear={clearFilters} />
          )}

          {result && result.products.length > 0 && (
            <>
              {view === 'cards' ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {result.products.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      selected={selected.includes(product.id)}
                      onToggleSelect={toggleSelect}
                      onToggleWatch={toggleWatch}
                      onOpen={setOpenProductId}
                    />
                  ))}
                </div>
              ) : (
                <ProductTable
                  products={result.products}
                  sort={sort}
                  onSort={(key) => {
                    setSort(key);
                    resetPage();
                  }}
                  onOpen={setOpenProductId}
                  selected={selected}
                  onToggleSelect={toggleSelect}
                />
              )}

              <Pagination
                page={result.page}
                totalPages={result.totalPages}
                onChange={(next) => {
                  setPage(next);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </>
          )}
        </div>
      </div>

      {/* Mobile filter sheet */}
      {filtersOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setFiltersOpen(false)}
            aria-hidden="true"
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-bold">الفلاتر</h2>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-[13px]"
              >
                تم
              </button>
            </div>
            <FiltersPanel
              value={filters}
              onChange={handleFilters}
              onClear={clearFilters}
              categories={categories}
              showHeading={false}
            />
          </div>
        </div>
      )}

      {selected.length > 0 && (
        <CompareTray
          ids={selected}
          period={period}
          onClear={() => setSelected([])}
          onRemove={(id) => setSelected((s) => s.filter((x) => x !== id))}
        />
      )}

      {openProductId !== null && (
        <ProductDetailDrawer
          productId={openProductId}
          period={period}
          onClose={() => setOpenProductId(null)}
        />
      )}
    </div>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white"
        />
      ))}
    </div>
  );
}

function EmptyState({ onClear }: { onClear: () => void }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
      <p className="text-sm font-medium text-slate-700">
        لا توجد منتجات مطابقة للفلاتر المحددة.
      </p>
      <p className="mt-1 text-[13px] text-slate-500">
        جرّب توسيع نطاق الفلاتر أو مسحها للحصول على نتائج أكثر.
      </p>
      <button
        type="button"
        onClick={onClear}
        className="mt-4 rounded-xl bg-brand-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-brand-700"
      >
        مسح الفلاتر
      </button>
    </div>
  );
}

function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;

  return (
    <nav
      className="mt-4 flex items-center justify-center gap-2"
      aria-label="تنقل بين الصفحات"
    >
      <button
        type="button"
        onClick={() => onChange(page - 1)}
        disabled={page <= 1}
        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] disabled:opacity-40"
      >
        السابق
      </button>
      <span className="ltr-num text-[13px] tabular-nums text-slate-600">
        {page} / {totalPages}
      </span>
      <button
        type="button"
        onClick={() => onChange(page + 1)}
        disabled={page >= totalPages}
        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] disabled:opacity-40"
      >
        التالي
      </button>
    </nav>
  );
}
