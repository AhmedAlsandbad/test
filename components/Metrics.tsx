import {
  formatGrowth,
  formatPercent,
  formatScore,
  NO_DATA,
  TONE_CLASSES,
  scoreTone,
  BAND_LABELS,
  CONFIDENCE_LABELS,
  COMPETITION_LABELS,
  STOCK_LABELS,
  TREND_LABELS,
  TREND_ICONS,
  type rateTone,
} from '../src/lib/format.ts';

/**
 * Shared metric primitives.
 *
 * Every one of these renders an explicit "no data" state rather than a zero,
 * and grey is reserved for missing data so an absent metric never reads as a
 * bad one.
 */

export function ScoreBadge({
  score,
  label,
  size = 'md',
}: {
  score: number | null;
  label: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const tone = scoreTone(score);
  const sizes = {
    sm: 'text-[11px] px-1.5 py-0.5',
    md: 'text-xs px-2 py-1',
    lg: 'text-sm px-2.5 py-1.5',
  };

  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-lg border font-semibold ${TONE_CLASSES[tone]} ${sizes[size]}`}
      title={score === null ? 'بيانات غير كافية لحساب التقييم' : undefined}
    >
      <span className="opacity-70">{label}</span>
      <span className="ltr-num tabular-nums">
        {score === null ? NO_DATA : `${formatScore(score)}`}
      </span>
    </div>
  );
}

/** A large, primary score display used at the top of the card hierarchy. */
export function ScoreDial({ score, label }: { score: number | null; label: string }) {
  const tone = scoreTone(score);
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score));
  const colors = {
    good: '#059669',
    warn: '#d97706',
    bad: '#dc2626',
    none: '#94a3b8',
  };

  // Simple SVG arc — no charting dependency needed for a single ring.
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const dash = (pct / 100) * circumference;

  return (
    <div className="flex items-center gap-2">
      <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="5" />
        {score !== null && (
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke={colors[tone]}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circumference}`}
            transform="rotate(-90 24 24)"
          />
        )}
        <text
          x="24"
          y="24"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="13"
          fontWeight="700"
          fill={colors[tone]}
        >
          {score === null ? '—' : Math.round(score)}
        </text>
      </svg>
      <div className="min-w-0">
        <div className="text-[11px] text-slate-500">{label}</div>
        <div className="truncate text-xs font-medium text-slate-700">
          {score === null ? 'بيانات غير كافية' : ''}
        </div>
      </div>
    </div>
  );
}

export function MetricCell({
  label,
  value,
  tone = 'none',
  hint,
}: {
  label: string;
  value: string;
  tone?: 'good' | 'warn' | 'bad' | 'none';
  hint?: string;
}) {
  const textTone = {
    good: 'text-emerald-700',
    warn: 'text-amber-700',
    bad: 'text-red-700',
    none: 'text-slate-700',
  }[tone];

  return (
    <div className="min-w-0" title={hint}>
      <div className="truncate text-[10px] leading-tight text-slate-500">{label}</div>
      <div className={`ltr-num truncate text-[13px] font-semibold tabular-nums ${textTone}`}>
        {value}
      </div>
    </div>
  );
}

export function TrendChip({ trend, growth }: { trend: string; growth: number | null }) {
  const tone =
    trend === 'rapid_growth' || trend === 'growing'
      ? 'good'
      : trend === 'declining'
        ? 'bad'
        : trend === 'new'
          ? 'warn'
          : 'none';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${TONE_CLASSES[tone]}`}
    >
      <span aria-hidden="true">{TREND_ICONS[trend] ?? ''}</span>
      <span>{TREND_LABELS[trend] ?? trend}</span>
      {growth !== null && (
        <span className="ltr-num tabular-nums opacity-80">{formatGrowth(growth)}</span>
      )}
    </span>
  );
}

export function CompetitionChip({ level }: { level: string }) {
  const tone =
    level === 'low'
      ? 'good'
      : level === 'moderate'
        ? 'warn'
        : level === 'unknown'
          ? 'none'
          : 'bad';

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${TONE_CLASSES[tone]}`}
    >
      {COMPETITION_LABELS[level] ?? level}
    </span>
  );
}

export function StockChip({ status, stock }: { status: string; stock: number }) {
  const tone =
    status === 'healthy'
      ? 'good'
      : status === 'low'
        ? 'warn'
        : status === 'unknown'
          ? 'none'
          : 'bad';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${TONE_CLASSES[tone]}`}
    >
      <span>{STOCK_LABELS[status] ?? status}</span>
      <span className="ltr-num tabular-nums opacity-80">{stock.toLocaleString('en-US')}</span>
    </span>
  );
}

/**
 * Surfaces the sample-size verdict. Rendered whenever a product could not be
 * scored, so the reason for a missing score is always visible.
 */
export function ConfidenceChip({
  confidence,
  scorable,
}: {
  confidence: string;
  scorable: boolean;
}) {
  if (scorable && confidence === 'high') return null;

  const tone = !scorable ? 'none' : confidence === 'low' ? 'warn' : 'none';

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] ${TONE_CLASSES[tone]}`}
      title="التقييم يعتمد على حجم العينة المتاح"
    >
      {CONFIDENCE_LABELS[confidence] ?? confidence}
    </span>
  );
}

export function BandLabel({ band }: { band: string }) {
  const tone =
    band === 'excellent'
      ? 'good'
      : band === 'strong'
        ? 'good'
        : band === 'test_carefully'
          ? 'warn'
          : band === 'risky'
            ? 'bad'
            : 'none';

  return (
    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${TONE_CLASSES[tone]}`}>
      {BAND_LABELS[band] ?? band}
    </span>
  );
}
