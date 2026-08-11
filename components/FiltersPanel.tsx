'use client';

import { useEffect, useState } from 'react';

/**
 * Advanced filter panel.
 *
 * Every control here maps to a backend query parameter — none of these filter
 * client-side. The panel is rendered inline as a sidebar on desktop and inside
 * a bottom sheet on mobile; the markup is identical, only the wrapper differs.
 */

export interface Category {
  id: number;
  nameAr: string;
  nameEn: string;
  parentId: number | null;
}

export interface FilterValues {
  categories: number[];
  minBase: string;
  maxBase: string;
  minMargin: string;
  minDelivery: string;
  maxCancel: string;
  maxReturn: string;
  minStock: string;
  stockStatus: string[];
  minGrowth: string;
  minScore: string;
  minOpportunity: string;
  competition: string[];
  trend: string[];
  age: string;
  maxMarketers: string;
  scorable: boolean;
}

export const EMPTY_FILTERS: FilterValues = {
  categories: [],
  minBase: '',
  maxBase: '',
  minMargin: '',
  minDelivery: '',
  maxCancel: '',
  maxReturn: '',
  minStock: '',
  stockStatus: [],
  minGrowth: '',
  minScore: '',
  minOpportunity: '',
  competition: [],
  trend: [],
  age: '',
  maxMarketers: '',
  scorable: false,
};

const STOCK_OPTIONS: Array<[string, string]> = [
  ['healthy', 'جيد'],
  ['low', 'منخفض'],
  ['critical', 'حرج'],
  ['out_of_stock', 'نفد'],
];

const COMPETITION_OPTIONS: Array<[string, string]> = [
  ['low', 'منخفضة'],
  ['moderate', 'متوسطة'],
  ['competitive', 'عالية'],
  ['saturated', 'مشبع'],
];

const TREND_OPTIONS: Array<[string, string]> = [
  ['rapid_growth', 'نمو سريع'],
  ['growing', 'ينمو'],
  ['stable', 'مستقر'],
  ['declining', 'يتراجع'],
  ['new', 'جديد'],
];

const AGE_OPTIONS: Array<[string, string]> = [
  ['', 'الكل'],
  ['new', 'جديد جداً'],
  ['last_7_days', 'آخر ٧ أيام'],
  ['last_30_days', 'آخر ٣٠ يوم'],
  ['older', 'أقدم'],
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-slate-100 py-3 last:border-0">
      <h3 className="mb-2 text-[12px] font-semibold text-slate-700">{title}</h3>
      {children}
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  placeholder,
  suffix,
  min = 0,
  max,
  step,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  suffix?: string;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] text-slate-500">{label}</span>
      <div className="flex items-center gap-1">
        <input
          type="number"
          inputMode="decimal"
          value={value}
          min={min}
          max={max}
          step={step}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          dir="ltr"
          className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-[13px] tabular-nums focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-200"
        />
        {suffix && <span className="shrink-0 text-[11px] text-slate-400">{suffix}</span>}
      </div>
    </label>
  );
}

function ChipGroup({
  options,
  selected,
  onToggle,
}: {
  options: Array<[string, string]>;
  selected: string[];
  onToggle: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([value, label]) => {
        const active = selected.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            onClick={() => onToggle(value)}
            className={`rounded-full border px-2.5 py-1 text-[12px] transition ${
              active
                ? 'border-brand-400 bg-brand-50 font-medium text-brand-700'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function FiltersPanel({
  value,
  onChange,
  onClear,
  categories,
  /** The mobile sheet renders its own heading, so it suppresses this one. */
  showHeading = true,
}: {
  value: FilterValues;
  onChange: (next: FilterValues) => void;
  onClear: () => void;
  categories: Category[];
  showHeading?: boolean;
}) {
  // Local state keeps typing responsive; the parent debounces the commit.
  const [draft, setDraft] = useState(value);

  useEffect(() => setDraft(value), [value]);

  const update = (patch: Partial<FilterValues>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    onChange(next);
  };

  const toggleIn = (list: string[], item: string) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  const mainCategories = categories.filter((c) => c.parentId === null);

  return (
    <div className="text-slate-800">
      <div className="flex items-center justify-between pb-1">
        {showHeading ? (
          <h2 className="text-[13px] font-bold">الفلاتر</h2>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onClear}
          className="py-1.5 text-[12px] text-brand-700 hover:underline"
        >
          مسح الكل
        </button>
      </div>

      <Section title="التصنيف">
        <div className="max-h-44 space-y-1 overflow-y-auto pe-1">
          {mainCategories.map((main) => {
            const subs = categories.filter((c) => c.parentId === main.id);
            return (
              <div key={main.id}>
                <label className="flex items-center gap-2 py-0.5 text-[12px] font-medium">
                  <input
                    type="checkbox"
                    checked={draft.categories.includes(main.id)}
                    onChange={() =>
                      update({
                        categories: draft.categories.includes(main.id)
                          ? draft.categories.filter((id) => id !== main.id)
                          : [...draft.categories, main.id],
                      })
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-400"
                  />
                  {main.nameAr}
                </label>
                <div className="ms-5">
                  {subs.map((sub) => (
                    <label
                      key={sub.id}
                      className="flex items-center gap-2 py-0.5 text-[12px] text-slate-600"
                    >
                      <input
                        type="checkbox"
                        checked={draft.categories.includes(sub.id)}
                        onChange={() =>
                          update({
                            categories: draft.categories.includes(sub.id)
                              ? draft.categories.filter((id) => id !== sub.id)
                              : [...draft.categories, sub.id],
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-400"
                      />
                      {sub.nameAr}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="السعر والربح">
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="أقل سعر تكلفة"
            value={draft.minBase}
            onChange={(v) => update({ minBase: v })}
            suffix="SAR"
          />
          <NumberField
            label="أعلى سعر تكلفة"
            value={draft.maxBase}
            onChange={(v) => update({ maxBase: v })}
            suffix="SAR"
          />
          <div className="col-span-2">
            <NumberField
              label="أقل هامش ربح"
              value={draft.minMargin}
              onChange={(v) => update({ minMargin: v })}
              suffix="%"
              max={100}
            />
          </div>
        </div>
      </Section>

      <Section title="الأداء التشغيلي">
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="أقل نسبة توصيل"
            value={draft.minDelivery}
            onChange={(v) => update({ minDelivery: v })}
            suffix="%"
            max={100}
          />
          <NumberField
            label="أعلى نسبة إلغاء"
            value={draft.maxCancel}
            onChange={(v) => update({ maxCancel: v })}
            suffix="%"
            max={100}
          />
          <NumberField
            label="أعلى نسبة إرجاع"
            value={draft.maxReturn}
            onChange={(v) => update({ maxReturn: v })}
            suffix="%"
            max={100}
          />
          <NumberField
            label="أقل نمو"
            value={draft.minGrowth}
            onChange={(v) => update({ minGrowth: v })}
            suffix="%"
          />
        </div>
      </Section>

      <Section title="التقييم والفرصة">
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="أقل تقييم منتج"
            value={draft.minScore}
            onChange={(v) => update({ minScore: v })}
            max={100}
          />
          <NumberField
            label="أقل درجة فرصة"
            value={draft.minOpportunity}
            onChange={(v) => update({ minOpportunity: v })}
            max={100}
          />
        </div>
        <label className="mt-2 flex items-center gap-2 text-[12px] text-slate-600">
          <input
            type="checkbox"
            checked={draft.scorable}
            onChange={(e) => update({ scorable: e.target.checked })}
            className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-400"
          />
          المنتجات ذات البيانات الكافية فقط
        </label>
      </Section>

      <Section title="المخزون">
        <ChipGroup
          options={STOCK_OPTIONS}
          selected={draft.stockStatus}
          onToggle={(v) => update({ stockStatus: toggleIn(draft.stockStatus, v) })}
        />
        <div className="mt-2">
          <NumberField
            label="أقل كمية متاحة"
            value={draft.minStock}
            onChange={(v) => update({ minStock: v })}
          />
        </div>
      </Section>

      <Section title="المنافسة">
        <ChipGroup
          options={COMPETITION_OPTIONS}
          selected={draft.competition}
          onToggle={(v) => update({ competition: toggleIn(draft.competition, v) })}
        />
        <div className="mt-2">
          <NumberField
            label="أقصى عدد مسوقين"
            value={draft.maxMarketers}
            onChange={(v) => update({ maxMarketers: v })}
          />
        </div>
      </Section>

      <Section title="الاتجاه">
        <ChipGroup
          options={TREND_OPTIONS}
          selected={draft.trend}
          onToggle={(v) => update({ trend: toggleIn(draft.trend, v) })}
        />
      </Section>

      <Section title="عمر المنتج">
        <select
          value={draft.age}
          onChange={(e) => update({ age: e.target.value })}
          className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-[13px] focus:border-brand-400 focus:outline-none"
        >
          {AGE_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Section>
    </div>
  );
}
