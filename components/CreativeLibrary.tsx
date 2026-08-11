'use client';

import { useState } from 'react';
import type { CreativeAsset } from '../src/lib/product-detail.ts';

/**
 * Creative library.
 *
 * Labels are strictly factual. Nothing is called "high performing" because the
 * platform has no ad-performance attribution — claiming otherwise would be an
 * invented metric. Assets are described by what we actually know: their type,
 * platform, format, recency and download count.
 */

const TYPE_LABELS: Record<string, string> = {
  image: 'صورة',
  video: 'فيديو',
  ugc: 'محتوى مستخدم',
  ad_copy: 'نص إعلاني',
  hook: 'جملة افتتاحية',
  description: 'وصف المنتج',
};

const PLATFORM_LABELS: Record<string, string> = {
  meta: 'Meta',
  tiktok: 'TikTok',
  snapchat: 'Snapchat',
  generic: 'عام',
};

const FORMAT_LABELS: Record<string, string> = {
  vertical: 'عمودي',
  square: 'مربع',
  story: 'ستوري',
  reel: 'ريل',
};

export function CreativeLibrary({ creatives }: { creatives: CreativeAsset[] }) {
  const [platform, setPlatform] = useState<string>('');
  const [type, setType] = useState<string>('');
  const [copied, setCopied] = useState<number | null>(null);

  if (creatives.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-[13px] text-slate-500">
        لا توجد مواد إعلانية مرفوعة لهذا المنتج بعد.
      </div>
    );
  }

  const filtered = creatives.filter(
    (c) => (!platform || c.platform === platform) && (!type || c.type === type),
  );

  const copyText = async (asset: CreativeAsset) => {
    if (!asset.textContent) return;
    try {
      await navigator.clipboard.writeText(asset.textContent);
      setCopied(asset.id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // Clipboard can be blocked by permissions; failing silently is better
      // than an error dialog for a convenience action.
    }
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {[
          ['', 'كل المنصات'],
          ['meta', 'Meta'],
          ['tiktok', 'TikTok'],
          ['snapchat', 'Snapchat'],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setPlatform(value)}
            aria-pressed={platform === value}
            className={`rounded-full border px-2.5 py-1 text-[12px] ${
              platform === value
                ? 'border-brand-400 bg-brand-50 font-medium text-brand-700'
                : 'border-slate-200 text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {[
          ['', 'الكل'],
          ['image', 'صور'],
          ['video', 'فيديو'],
          ['ad_copy', 'نصوص'],
          ['hook', 'جمل افتتاحية'],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setType(value)}
            aria-pressed={type === value}
            className={`rounded-full border px-2.5 py-1 text-[12px] ${
              type === value
                ? 'border-brand-400 bg-brand-50 font-medium text-brand-700'
                : 'border-slate-200 text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-[13px] text-slate-500">
          لا توجد مواد مطابقة لهذا الفلتر.
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((asset) => (
            <div key={asset.id} className="rounded-xl border border-slate-200 p-3">
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                  {TYPE_LABELS[asset.type] ?? asset.type}
                </span>
                <span className="ltr-num rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                  {PLATFORM_LABELS[asset.platform] ?? asset.platform}
                </span>
                {asset.format && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                    {FORMAT_LABELS[asset.format] ?? asset.format}
                  </span>
                )}
                <span className="ltr-num text-[11px] text-slate-400">
                  {asset.downloads} تنزيل
                </span>
              </div>

              {asset.textContent ? (
                <>
                  <p className="mb-2 whitespace-pre-wrap text-[13px] leading-relaxed text-slate-700">
                    {asset.textContent}
                  </p>
                  <button
                    type="button"
                    onClick={() => copyText(asset)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12px] text-slate-600 hover:bg-slate-50"
                  >
                    {copied === asset.id ? 'تم النسخ' : 'نسخ النص'}
                  </button>
                </>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-[12px] text-slate-500">
                  {/* The demo dataset carries metadata without binary assets;
                      saying so beats rendering a broken image. */}
                  ملف الوسائط غير مرفوع — يتطلب ربط مخزن الملفات.
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
