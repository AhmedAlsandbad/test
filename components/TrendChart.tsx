'use client';

/**
 * Trend chart, hand-rolled in SVG.
 *
 * No charting library: a two-series line chart is a handful of path
 * calculations, and every free charting package would add far more bundle
 * weight than the feature justifies. Scales to its container, so it stays
 * readable at 375px without horizontal scroll.
 */

interface Point {
  day: string;
  orders: number;
  delivered: number;
}

export function TrendChart({ data }: { data: Point[] }) {
  if (data.length < 2) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-500">
        لا توجد بيانات كافية لعرض الاتجاه.
      </div>
    );
  }

  const width = 720;
  const height = 200;
  const padding = { top: 16, right: 12, bottom: 26, left: 34 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;

  const maxValue = Math.max(1, ...data.map((d) => Math.max(d.orders, d.delivered)));

  const x = (i: number) => padding.left + (i / (data.length - 1)) * plotWidth;
  const y = (value: number) => padding.top + plotHeight - (value / maxValue) * plotHeight;

  const line = (pick: (d: Point) => number) =>
    data.map((d, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(pick(d)).toFixed(1)}`).join(' ');

  const area = (pick: (d: Point) => number) =>
    `${line(pick)} L ${x(data.length - 1).toFixed(1)} ${y(0)} L ${x(0).toFixed(1)} ${y(0)} Z`;

  const ticks = 4;
  const gridValues = Array.from({ length: ticks + 1 }, (_, i) => (maxValue / ticks) * i);

  // Label only a few dates so the axis stays legible on a narrow screen.
  const labelEvery = Math.max(1, Math.floor(data.length / 5));

  return (
    <div className="scroll-x">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-52 w-full min-w-[320px]"
        role="img"
        aria-label="اتجاه الطلبات والتوصيل اليومي"
      >
        {gridValues.map((value) => (
          <g key={value}>
            <line
              x1={padding.left}
              x2={width - padding.right}
              y1={y(value)}
              y2={y(value)}
              stroke="#e2e8f0"
              strokeWidth="1"
            />
            {/* Axis numerals are LTR even in an RTL page. */}
            <text
              x={padding.left - 6}
              y={y(value)}
              textAnchor="end"
              dominantBaseline="central"
              fontSize="10"
              fill="#94a3b8"
              direction="ltr"
            >
              {Math.round(value)}
            </text>
          </g>
        ))}

        <path d={area((d) => d.orders)} fill="#2f7d6b" opacity="0.08" />
        <path
          d={line((d) => d.orders)}
          fill="none"
          stroke="#2f7d6b"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d={line((d) => d.delivered)}
          fill="none"
          stroke="#0ea5e9"
          strokeWidth="2"
          strokeDasharray="4 3"
          strokeLinejoin="round"
        />

        {data.map((d, i) =>
          i % labelEvery === 0 || i === data.length - 1 ? (
            <text
              key={d.day}
              x={x(i)}
              y={height - 8}
              textAnchor="middle"
              fontSize="9"
              fill="#94a3b8"
              direction="ltr"
            >
              {d.day.slice(5)}
            </text>
          ) : null,
        )}
      </svg>

      <div className="mt-1 flex items-center gap-4 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-brand-500" />
          الطلبات
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-sky-500" />
          تم التوصيل
        </span>
      </div>
    </div>
  );
}
