/**
 * Display formatting.
 *
 * Numbers, currency and percentages render in Latin digits inside an RTL
 * layout because that is how Saudi commerce dashboards are read in practice —
 * and because SAR/CPA/ROAS are Latin tokens themselves. Each formatter has an
 * explicit "no data" return so a null metric can never surface as "0".
 */

export const NO_DATA = '—';

const numberFormat = new Intl.NumberFormat('en-US');
const decimalFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return NO_DATA;
  return numberFormat.format(Math.round(value));
}

/** SAR amounts. The currency token stays Latin and trails the number. */
export function formatCurrency(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return NO_DATA;
  return `${numberFormat.format(Math.round(value))} SAR`;
}

export function formatPercent(
  fraction: number | null | undefined,
  { decimals = 0 }: { decimals?: number } = {},
): string {
  if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) {
    return NO_DATA;
  }
  const pct = fraction * 100;
  return `${decimals === 0 ? Math.round(pct) : pct.toFixed(decimals)}%`;
}

/** Signed percentage for growth, so direction is readable at a glance. */
export function formatGrowth(fraction: number | null | undefined): string {
  if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) {
    return NO_DATA;
  }
  const pct = Math.round(fraction * 100);
  return `${pct > 0 ? '+' : ''}${pct}%`;
}

export function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined || !Number.isFinite(score)) return NO_DATA;
  return `${Math.round(score)}`;
}

export function formatDays(days: number | null | undefined): string {
  if (days === null || days === undefined || !Number.isFinite(days)) return NO_DATA;
  return decimalFormat.format(days);
}

// --- Arabic labels for enum values ---------------------------------------

export const TREND_LABELS: Record<string, string> = {
  rapid_growth: 'نمو سريع',
  growing: 'ينمو',
  stable: 'مستقر',
  declining: 'يتراجع',
  new: 'جديد',
  unknown: 'غير محدد',
};

export const TREND_ICONS: Record<string, string> = {
  rapid_growth: '🔥',
  growing: '📈',
  stable: '➖',
  declining: '📉',
  new: '🆕',
  unknown: '',
};

export const COMPETITION_LABELS: Record<string, string> = {
  low: 'منافسة منخفضة',
  moderate: 'منافسة متوسطة',
  competitive: 'منافسة عالية',
  saturated: 'مشبع',
  unknown: 'غير محدد',
};

export const STOCK_LABELS: Record<string, string> = {
  healthy: 'مخزون جيد',
  low: 'مخزون منخفض',
  critical: 'مخزون حرج',
  out_of_stock: 'نفد المخزون',
};

export const BAND_LABELS: Record<string, string> = {
  excellent: 'ممتاز',
  strong: 'قوي',
  test_carefully: 'اختبر بحذر',
  risky: 'مخاطرة',
  not_enough_data: 'بيانات غير كافية',
};

export const CONFIDENCE_LABELS: Record<string, string> = {
  high: 'ثقة عالية',
  medium: 'ثقة متوسطة',
  low: 'بيانات محدودة',
  insufficient: 'بيانات غير كافية',
};

export const SORT_LABELS: Record<string, string> = {
  recommended: 'الأنسب',
  opportunity_score: 'أعلى فرصة',
  product_score: 'أعلى تقييم',
  growth: 'الأسرع نمواً',
  orders: 'الأكثر طلبات',
  delivered: 'الأكثر توصيلاً',
  delivery_rate: 'أعلى نسبة توصيل',
  cancellation_rate: 'أقل إلغاء',
  return_rate: 'أقل إرجاع',
  profit: 'أعلى ربح',
  stock: 'أعلى مخزون',
  newest: 'الأحدث',
};

export const PERIOD_LABELS: Record<number, string> = {
  1: 'اليوم',
  7: '٧ أيام',
  14: '١٤ يوم',
  30: '٣٠ يوم',
  90: '٩٠ يوم',
};

/**
 * Semantic colour for a 0-100 score. Grey is reserved for "no data" so an
 * absent score never reads as a bad one.
 */
export function scoreTone(score: number | null): 'good' | 'warn' | 'bad' | 'none' {
  if (score === null) return 'none';
  if (score >= 70) return 'good';
  if (score >= 50) return 'warn';
  return 'bad';
}

export function rateTone(
  value: number | null,
  { good, bad, inverse = false }: { good: number; bad: number; inverse?: boolean },
): 'good' | 'warn' | 'bad' | 'none' {
  if (value === null) return 'none';
  if (inverse) {
    if (value <= good) return 'good';
    if (value >= bad) return 'bad';
    return 'warn';
  }
  if (value >= good) return 'good';
  if (value <= bad) return 'bad';
  return 'warn';
}

export const TONE_CLASSES: Record<'good' | 'warn' | 'bad' | 'none', string> = {
  good: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  warn: 'text-amber-700 bg-amber-50 border-amber-200',
  bad: 'text-red-700 bg-red-50 border-red-200',
  none: 'text-slate-500 bg-slate-50 border-slate-200',
};
