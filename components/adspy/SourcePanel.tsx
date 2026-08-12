'use client';

import type { ProviderSearchResult, ProviderStatus } from '../../src/providers/types.ts';
import { CreativeCard } from './CreativeCard.tsx';
import type { CreativeResult } from '../../src/providers/types.ts';

/**
 * One source's results, or an honest explanation of why there are none.
 *
 * The critical distinction this component draws is between **real retrieved
 * results** and **an external search link**. A LINK_ONLY source never renders
 * anything that could be mistaken for an ad we retrieved — it renders a clearly
 * labelled hand-off to the official tool.
 */

const STATUS_META: Record<
  ProviderStatus,
  { label: string; className: string; explains: string }
> = {
  CONNECTED: {
    label: 'متصل',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    explains: 'نتائج حقيقية مسترجعة من المصدر.',
  },
  LIMITED: {
    label: 'محدود',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
    explains: 'المصدر متاح لكن الاسترجاع مقيد حالياً.',
  },
  LINK_ONLY: {
    label: 'رابط فقط',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
    explains: 'لا توجد واجهة مجانية قانونية لهذا المصدر — يتم فتح الأداة الرسمية.',
  },
  INTEGRATION_REQUIRED: {
    label: 'يتطلب ربط',
    className: 'bg-slate-100 text-slate-500 border-slate-200',
    explains: 'المصدر غير قابل للوصول من هذا الخادم.',
  },
};

const PROVIDER_LABELS: Record<string, string> = {
  meta_ads: 'إعلانات Meta',
  tiktok_ads: 'إعلانات TikTok',
  tiktok_videos: 'فيديوهات TikTok',
  product_images: 'صور المنتجات',
};

export function StatusBadge({ status }: { status: ProviderStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.INTEGRATION_REQUIRED;
  return (
    <span
      title={meta.explains}
      className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

export function SourcePanel({
  source,
  savedKeys,
  onSave,
  onAddToCollection,
  onRetry,
  showHeader = true,
}: {
  source: ProviderSearchResult;
  savedKeys: Set<string>;
  onSave: (creative: CreativeResult) => void;
  onAddToCollection?: (creative: CreativeResult) => void;
  onRetry?: () => void;
  showHeader?: boolean;
}) {
  const meta = STATUS_META[source.status] ?? STATUS_META.INTEGRATION_REQUIRED;
  const hasResults = source.results.length > 0;

  return (
    <section className="mb-6">
      {showHeader && (
        <div className="mb-2.5 flex flex-wrap items-center gap-2">
          <h2 className="text-[14px] font-bold text-slate-900">
            {PROVIDER_LABELS[source.provider] ?? source.provider}
          </h2>
          <StatusBadge status={source.status} />
          {hasResults && (
            <span className="ltr-num text-[11px] text-slate-500">
              {source.results.length} نتيجة
            </span>
          )}
          <div className="flex-1" />
          <a
            href={source.sourceUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="flex min-h-[32px] items-center rounded-lg border border-slate-200 px-2.5 text-[11px] text-slate-700 hover:bg-slate-50"
          >
            فتح المصدر الرسمي ↗
          </a>
        </div>
      )}

      {/* Openly licensed is not the same as cleared for commercial use, and
          most licences still require attribution. Say so before the grid. */}
      {source.provider === 'product_images' && hasResults && (
        <p className="mb-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          تحقق من حقوق الاستخدام قبل الاستخدام التجاري — الترخيص معروض على كل صورة،
          وبعض التراخيص تشترط نسب العمل لصاحبه.
        </p>
      )}

      {hasResults ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {source.results.map((creative) => (
            <CreativeCard
              key={`${creative.provider}:${creative.externalId}`}
              creative={creative}
              saved={savedKeys.has(`${creative.provider}:${creative.externalId}`)}
              onSave={onSave}
              onAddToCollection={onAddToCollection}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-5">
          <div className="mx-auto max-w-md text-center">
            <p className="text-[13px] text-slate-700">{source.message ?? meta.explains}</p>
            <p className="mt-1 text-[11px] text-slate-400">{meta.explains}</p>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <a
                href={source.sourceUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="flex min-h-[40px] items-center rounded-xl bg-slate-900 px-4 text-[12px] font-medium text-white hover:bg-slate-800"
              >
                {source.provider === 'meta_ads'
                  ? 'فتح مكتبة إعلانات Meta'
                  : source.provider === 'tiktok_ads'
                    ? 'فتح مركز TikTok الإبداعي'
                    : source.provider === 'tiktok_videos'
                      ? 'فتح بحث TikTok'
                      : 'فتح المصدر'}
                {' ↗'}
              </a>

              {source.error && onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-[12px] text-slate-700 hover:bg-slate-50"
                >
                  إعادة المحاولة
                </button>
              )}
            </div>

            {/* The link opens a prepared search on the official tool — it is
                not a result we retrieved, and the copy says so plainly. */}
            <p className="mt-2.5 text-[10px] text-slate-400">
              هذا رابط بحث خارجي مُجهّز بكلماتك، وليس نتائج مسترجعة داخل المنصة.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
