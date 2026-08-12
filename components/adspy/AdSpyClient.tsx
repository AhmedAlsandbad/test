'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type {
  CreativeResult,
  ProviderId,
  ProviderSearchResult,
} from '../../src/providers/types.ts';
import { SUPPORTED_COUNTRIES } from '../../src/providers/types.ts';
import { SourcePanel, StatusBadge } from './SourcePanel.tsx';
import { CreativeCard } from './CreativeCard.tsx';
import { SavedPanel, type SavedCreative, type Collection } from './SavedPanel.tsx';
import { CompetitorPanel } from './CompetitorPanel.tsx';

type Tab = 'all' | ProviderId | 'saved';

const TABS: Array<[Tab, string]> = [
  ['all', 'كل المصادر'],
  ['meta_ads', 'إعلانات Meta'],
  ['tiktok_ads', 'إعلانات TikTok'],
  ['tiktok_videos', 'فيديوهات TikTok'],
  ['product_images', 'صور المنتجات'],
  ['saved', 'المحفوظات'],
];

const PROVIDER_TABS: ProviderId[] = [
  'meta_ads',
  'tiktok_ads',
  'tiktok_videos',
  'product_images',
];

interface SearchResponse {
  query: string;
  sources: ProviderSearchResult[];
  totalResults: number;
}

export function AdSpyClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [submitted, setSubmitted] = useState(searchParams.get('q') ?? '');
  const [tab, setTab] = useState<Tab>((searchParams.get('tab') as Tab) ?? 'all');
  const [country, setCountry] = useState(searchParams.get('country') ?? 'SA');
  const [mediaType, setMediaType] = useState(searchParams.get('mediaType') ?? 'all');
  const [activeStatus, setActiveStatus] = useState(searchParams.get('activeStatus') ?? 'active');
  const [period, setPeriod] = useState(searchParams.get('period') ?? '30');
  const [advertiser, setAdvertiser] = useState(searchParams.get('advertiser') ?? '');

  const [data, setData] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [saved, setSaved] = useState<SavedCreative[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [history, setHistory] = useState<Array<{ id: number; query: string }>>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [advertiserFilter, setAdvertiserFilter] = useState<string | null>(null);
  const [copiedKeyword, setCopiedKeyword] = useState(false);

  const generation = useRef(0);

  const savedKeys = useMemo(
    () => new Set(saved.map((s) => `${s.provider}:${s.externalId}`)),
    [saved],
  );

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (submitted) params.set('q', submitted);
    if (tab !== 'all') params.set('tab', tab);
    if (country !== 'SA') params.set('country', country);
    if (mediaType !== 'all') params.set('mediaType', mediaType);
    if (activeStatus !== 'active') params.set('activeStatus', activeStatus);
    if (period !== '30') params.set('period', period);
    if (advertiser) params.set('advertiser', advertiser);
    return params.toString();
  }, [submitted, tab, country, mediaType, activeStatus, period, advertiser]);

  // Keep the URL shareable and refresh-safe.
  useEffect(() => {
    if (searchParams.toString() !== queryString) {
      router.replace(`/tools/ad-spy${queryString ? `?${queryString}` : ''}`, {
        scroll: false,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryString, router]);

  const loadSaved = useCallback(async () => {
    try {
      const [savedRes, colRes, histRes] = await Promise.all([
        fetch('/api/ad-spy/saved').then((r) => r.json()),
        fetch('/api/ad-spy/collections').then((r) => r.json()),
        fetch('/api/ad-spy/history').then((r) => r.json()),
      ]);
      if (savedRes.ok) setSaved(savedRes.data.items);
      if (colRes.ok) setCollections(colRes.data.collections);
      if (histRes.ok) setHistory(histRes.data.searches);
    } catch {
      // Sidebar data is non-critical; the search surface still works without it.
    }
  }, []);

  useEffect(() => {
    loadSaved();
  }, [loadSaved]);

  const runSearch = useCallback(
    async (term: string) => {
      if (!term.trim()) {
        setData(null);
        return;
      }

      const id = ++generation.current;
      setLoading(true);
      setError(null);

      const params = new URLSearchParams({
        q: term,
        country,
        mediaType,
        activeStatus,
        period,
      });
      if (advertiser) params.set('advertiser', advertiser);

      try {
        const response = await fetch(`/api/ad-spy/search?${params.toString()}`);
        const body = await response.json();
        if (id !== generation.current) return;

        if (!body.ok) {
          setError(body.error ?? 'تعذر تنفيذ البحث.');
          setData(null);
          return;
        }
        setData(body.data as SearchResponse);
        // A completed search updates the recent-searches list.
        fetch('/api/ad-spy/history')
          .then((r) => r.json())
          .then((b) => b.ok && setHistory(b.data.searches))
          .catch(() => {});
      } catch {
        if (id !== generation.current) return;
        setError('تعذر الاتصال بالخادم.');
        setData(null);
      } finally {
        if (id === generation.current) setLoading(false);
      }
    },
    [country, mediaType, activeStatus, period, advertiser],
  );

  // Re-run when the submitted term or any filter changes.
  useEffect(() => {
    if (submitted) runSearch(submitted);
  }, [submitted, runSearch]);

  const submit = (event?: React.FormEvent) => {
    event?.preventDefault();
    setSubmitted(query.trim());
  };

  const toggleSave = async (creative: CreativeResult) => {
    const key = `${creative.provider}:${creative.externalId}`;
    const existing = saved.find((s) => `${s.provider}:${s.externalId}` === key);

    try {
      if (existing) {
        const response = await fetch(`/api/ad-spy/saved?id=${existing.id}`, {
          method: 'DELETE',
        });
        if (!response.ok) throw new Error();
        setSaved((current) => current.filter((s) => s.id !== existing.id));
      } else {
        const response = await fetch('/api/ad-spy/saved', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            provider: creative.provider,
            externalId: creative.externalId,
            sourceUrl: creative.sourceUrl,
            title: creative.title,
            advertiser: creative.advertiser,
            caption: creative.caption,
            thumbnailUrl: creative.thumbnailUrl,
            mediaType: creative.mediaType,
            metrics: creative.metrics,
            license: creative.license,
          }),
        });
        const body = await response.json();
        if (!body.ok) throw new Error(body.error);
        setSaved((current) => [body.data.saved, ...current]);
      }
    } catch {
      setNotice('تعذر حفظ العنصر. حاول مرة أخرى.');
      setTimeout(() => setNotice(null), 3000);
    }
  };

  const visibleSources =
    data?.sources.filter((s) => tab === 'all' || s.provider === tab) ?? [];

  return (
    <div className="flex flex-col gap-4">
      {/* Search bar */}
      <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث عن منتج أو منافس"
            aria-label="بحث عن منتج أو منافس"
            className="min-h-[44px] w-full flex-1 rounded-xl border border-slate-200 px-3 text-[14px] focus:border-slate-400 focus:outline-none sm:w-auto"
          />
          <button
            type="submit"
            data-testid="adspy-search-submit"
            className="min-h-[44px] rounded-xl bg-slate-900 px-5 text-[13px] font-medium text-white hover:bg-slate-800"
          >
            بحث
          </button>
          {submitted && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(submitted);
                  setCopiedKeyword(true);
                  setTimeout(() => setCopiedKeyword(false), 1500);
                } catch {
                  // Clipboard may be blocked; a convenience action fails quietly.
                }
              }}
              className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-[13px] text-slate-700 hover:bg-slate-50"
            >
              {copiedKeyword ? 'تم النسخ' : 'نسخ الكلمة'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-[13px] text-slate-700 hover:bg-slate-50 lg:hidden"
          >
            الفلاتر
          </button>
        </div>

        {/* Desktop filter row */}
        <div className="mt-2 hidden flex-wrap items-center gap-2 lg:flex">
          <FilterControls
            country={country}
            setCountry={setCountry}
            mediaType={mediaType}
            setMediaType={setMediaType}
            activeStatus={activeStatus}
            setActiveStatus={setActiveStatus}
            period={period}
            setPeriod={setPeriod}
            advertiser={advertiser}
            setAdvertiser={setAdvertiser}
          />
        </div>

        {history.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400">عمليات بحث سابقة:</span>
            {history.slice(0, 8).map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => {
                  setQuery(h.query);
                  setSubmitted(h.query);
                }}
                title={h.query}
                className="min-h-[28px] max-w-[180px] truncate rounded-full border border-slate-200 px-2.5 text-[11px] text-slate-600 hover:bg-slate-50"
              >
                {h.query}
              </button>
            ))}
            <button
              type="button"
              onClick={async () => {
                await fetch('/api/ad-spy/history', { method: 'DELETE' });
                setHistory([]);
              }}
              className="min-h-[28px] px-1.5 text-[11px] text-slate-400 hover:text-red-600"
            >
              مسح
            </button>
          </div>
        )}
      </form>

      {/* Tabs */}
      <div className="scroll-x flex gap-1.5 border-b border-slate-200 pb-2">
        {TABS.map(([key, label]) => {
          const source = data?.sources.find((s) => s.provider === key);
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTab(key);
                if (key !== 'saved') setAdvertiserFilter(null);
              }}
              aria-pressed={tab === key}
              className={`flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13px] transition ${
                tab === key
                  ? 'bg-slate-900 font-medium text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {label}
              {key === 'saved' && saved.length > 0 && (
                <span className="ltr-num rounded-full bg-slate-200 px-1.5 text-[10px] text-slate-700">
                  {saved.length}
                </span>
              )}
              {source && tab !== key && <StatusBadge status={source.status} />}
            </button>
          );
        })}
      </div>

      {notice && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
          {notice}
        </div>
      )}

      {tab === 'saved' ? (
        <SavedPanel
          saved={saved}
          collections={collections}
          onChanged={loadSaved}
          onRemove={(id) => setSaved((c) => c.filter((s) => s.id !== id))}
          advertiserFilter={advertiserFilter}
          onClearAdvertiserFilter={() => setAdvertiserFilter(null)}
        />
      ) : (
        <div className="flex flex-col gap-4 lg:flex-row">
          <div className="min-w-0 flex-1">
            {!submitted && <EmptyPrompt />}

            {error && (
              <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => runSearch(submitted)}
                  className="shrink-0 rounded-lg border border-red-300 px-2 py-1 text-[12px]"
                >
                  إعادة المحاولة
                </button>
              </div>
            )}

            {loading && <SkeletonGrid />}

            {!loading &&
              submitted &&
              visibleSources.map((source) => (
                <SourcePanel
                  key={source.provider}
                  source={source}
                  savedKeys={savedKeys}
                  onSave={toggleSave}
                  onRetry={() => runSearch(submitted)}
                  showHeader={tab === 'all'}
                />
              ))}

            {!loading && submitted && tab !== 'all' && visibleSources.length === 0 && (
              <p className="py-10 text-center text-[13px] text-slate-500">
                لا توجد بيانات لهذا المصدر.
              </p>
            )}
          </div>

          <aside className="w-full shrink-0 lg:w-72">
            <CompetitorPanel
              country={country}
              onViewSaved={(name) => {
                setAdvertiserFilter(name);
                setTab('saved');
              }}
            />
          </aside>
        </div>
      )}

      {/* Mobile filter sheet */}
      {filtersOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setFiltersOpen(false)}
            aria-hidden="true"
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-2xl bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold">الفلاتر</h2>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-3 text-[13px]"
              >
                تم
              </button>
            </div>
            <div className="flex flex-col gap-3">
              <FilterControls
                stacked
                country={country}
                setCountry={setCountry}
                mediaType={mediaType}
                setMediaType={setMediaType}
                activeStatus={activeStatus}
                setActiveStatus={setActiveStatus}
                period={period}
                setPeriod={setPeriod}
                advertiser={advertiser}
                setAdvertiser={setAdvertiser}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FilterControls({
  stacked = false,
  country,
  setCountry,
  mediaType,
  setMediaType,
  activeStatus,
  setActiveStatus,
  period,
  setPeriod,
  advertiser,
  setAdvertiser,
}: {
  stacked?: boolean;
  country: string;
  setCountry: (v: string) => void;
  mediaType: string;
  setMediaType: (v: string) => void;
  activeStatus: string;
  setActiveStatus: (v: string) => void;
  period: string;
  setPeriod: (v: string) => void;
  advertiser: string;
  setAdvertiser: (v: string) => void;
}) {
  const cls = `min-h-[40px] rounded-xl border border-slate-200 px-2.5 text-[12px] focus:border-slate-400 focus:outline-none ${
    stacked ? 'w-full' : ''
  }`;

  return (
    <>
      <Labelled label="الدولة" stacked={stacked}>
        <select value={country} onChange={(e) => setCountry(e.target.value)} className={cls}>
          {SUPPORTED_COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.ar}
            </option>
          ))}
        </select>
      </Labelled>

      <Labelled label="نوع الوسيط" stacked={stacked}>
        <select value={mediaType} onChange={(e) => setMediaType(e.target.value)} className={cls}>
          <option value="all">الكل</option>
          <option value="image">صور</option>
          <option value="video">فيديو</option>
        </select>
      </Labelled>

      <Labelled label="حالة الإعلان" stacked={stacked}>
        <select
          value={activeStatus}
          onChange={(e) => setActiveStatus(e.target.value)}
          className={cls}
        >
          <option value="active">نشط</option>
          <option value="inactive">متوقف</option>
          <option value="all">الكل</option>
        </select>
      </Labelled>

      <Labelled label="الفترة" stacked={stacked}>
        <select value={period} onChange={(e) => setPeriod(e.target.value)} className={cls}>
          <option value="7">٧ أيام</option>
          <option value="30">٣٠ يوم</option>
          <option value="90">٩٠ يوم</option>
          <option value="180">١٨٠ يوم</option>
        </select>
      </Labelled>

      <Labelled label="معلن محدد" stacked={stacked}>
        <input
          type="text"
          value={advertiser}
          onChange={(e) => setAdvertiser(e.target.value)}
          placeholder="اسم الصفحة"
          className={cls}
        />
      </Labelled>
    </>
  );
}

function Labelled({
  label,
  stacked,
  children,
}: {
  label: string;
  stacked: boolean;
  children: React.ReactNode;
}) {
  if (!stacked) return <>{children}</>;
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function EmptyPrompt() {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
      <p className="text-sm font-medium text-slate-700">ابدأ بالبحث عن منتج أو منافس</p>
      <p className="mt-1 text-[13px] text-slate-500">
        مثال: <span className="ltr-num">wireless earbuds</span> أو «سماعات لاسلكية»
      </p>
    </div>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {Array.from({ length: 10 }).map((_, i) => (
        <div key={i} className="aspect-[4/5] animate-pulse rounded-xl bg-slate-200" />
      ))}
    </div>
  );
}
