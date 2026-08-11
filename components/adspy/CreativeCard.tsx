'use client';

import { useState } from 'react';
import type { CreativeResult } from '../../src/providers/types.ts';

/**
 * Creative result card.
 *
 * Media-first: the thumbnail dominates and metadata sits beneath it in small
 * type. No metric tiles — this is a research surface, not a dashboard.
 *
 * Only fields the source actually returned are rendered; nothing is inferred,
 * and there are no revenue/spend/ROAS fields anywhere.
 */

const PROVIDER_BADGES: Record<string, { label: string; className: string }> = {
  meta_ads: { label: 'Meta', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  tiktok_ads: { label: 'TikTok Ads', className: 'bg-slate-900 text-white border-slate-900' },
  tiktok_videos: { label: 'TikTok', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  product_images: { label: 'صور', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};

function formatCount(value: number | undefined): string | null {
  if (value === undefined || !Number.isFinite(value)) return null;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
}

export function CreativeCard({
  creative,
  saved,
  onSave,
  onAddToCollection,
}: {
  creative: CreativeResult;
  saved: boolean;
  onSave: (creative: CreativeResult) => void;
  onAddToCollection?: (creative: CreativeResult) => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);

  const badge = PROVIDER_BADGES[creative.provider] ?? {
    label: creative.provider,
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // Clipboard permission can be denied; a silent no-op beats an error
      // dialog for a convenience action.
    }
  };

  const metrics = creative.metrics ?? {};
  const metricParts = [
    ['مشاهدة', formatCount(metrics.views)],
    ['إعجاب', formatCount(metrics.likes)],
    ['تعليق', formatCount(metrics.comments)],
  ].filter(([, value]) => value !== null) as Array<[string, string]>;

  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition hover:border-slate-300 hover:shadow-md">
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-slate-100">
        {creative.thumbnailUrl && !imageFailed ? (
          // Plain <img>: these are third-party hosts that must not be
          // proxied or cached by us, and next/image would require
          // whitelisting every possible remote domain.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={creative.thumbnailUrl}
            alt={creative.title ?? 'creative'}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-3 text-center text-[11px] text-slate-400">
            {imageFailed ? 'تعذر تحميل المعاينة' : 'لا توجد معاينة'}
          </div>
        )}

        <span
          className={`absolute top-2 rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.className}`}
          style={{ insetInlineStart: '0.5rem' }}
          dir="ltr"
        >
          {badge.label}
        </span>

        {creative.mediaType === 'video' && (
          <span className="absolute bottom-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] text-white"
            style={{ insetInlineStart: '0.5rem' }}>
            فيديو
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-2.5">
        {creative.title && (
          <h3 className="line-clamp-2 text-[13px] font-semibold leading-snug text-slate-900">
            {creative.title}
          </h3>
        )}

        {creative.advertiser && (
          <p className="truncate text-[11px] text-slate-600">{creative.advertiser}</p>
        )}

        {creative.caption && (
          <p className="line-clamp-3 text-[11px] leading-relaxed text-slate-500">
            {creative.caption}
          </p>
        )}

        {metricParts.length > 0 && (
          <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[10px] text-slate-500">
            {metricParts.map(([label, value]) => (
              <span key={label}>
                <span className="ltr-num font-semibold text-slate-700">{value}</span> {label}
              </span>
            ))}
          </div>
        )}

        {(creative.license || creative.sourceName) && (
          <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-400">
            {creative.sourceName && <span className="ltr-num">{creative.sourceName}</span>}
            {creative.license && (
              <span className="ltr-num rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                {creative.license}
              </span>
            )}
          </div>
        )}

        {creative.width && creative.height && (
          <span className="ltr-num text-[10px] text-slate-400">
            {creative.width} × {creative.height}
          </span>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-1 pt-1.5">
          <a
            href={creative.sourceUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="flex min-h-[32px] flex-1 items-center justify-center rounded-lg bg-slate-900 px-2 text-[11px] font-medium text-white hover:bg-slate-800"
          >
            فتح المصدر
          </a>

          <button
            type="button"
            onClick={() => onSave(creative)}
            aria-pressed={saved}
            title={saved ? 'محفوظ' : 'حفظ'}
            className={`min-h-[32px] rounded-lg border px-2 text-[11px] ${
              saved
                ? 'border-amber-300 bg-amber-50 text-amber-700'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {saved ? '★' : '☆'}
          </button>

          {onAddToCollection && (
            <button
              type="button"
              onClick={() => onAddToCollection(creative)}
              title="أضف إلى مجموعة"
              className="min-h-[32px] rounded-lg border border-slate-200 px-2 text-[11px] text-slate-600 hover:bg-slate-50"
            >
              +
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1">
          {creative.caption && (
            <button
              type="button"
              onClick={() => copy(creative.caption!, 'caption')}
              className="min-h-[28px] rounded-lg border border-slate-200 px-2 text-[10px] text-slate-600 hover:bg-slate-50"
            >
              {copied === 'caption' ? 'تم النسخ' : 'نسخ النص'}
            </button>
          )}
          <button
            type="button"
            onClick={() => copy(creative.sourceUrl, 'link')}
            className="min-h-[28px] rounded-lg border border-slate-200 px-2 text-[10px] text-slate-600 hover:bg-slate-50"
          >
            {copied === 'link' ? 'تم النسخ' : 'نسخ الرابط'}
          </button>
          {/* Download appears only when the source itself publishes a
              downloadable asset; we never mirror third-party media. */}
          {creative.downloadable && (
            <a
              href={creative.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              download
              className="min-h-[28px] rounded-lg border border-slate-200 px-2 text-[10px] text-slate-600 hover:bg-slate-50"
            >
              تنزيل
            </a>
          )}
        </div>
      </div>
    </article>
  );
}
