/**
 * Courier-independent order status mapping.
 *
 * Every analytics query must read normalized statuses, never a courier's raw
 * label. Adding a courier means adding a map here and nowhere else.
 */

import type { NormalizedOrderStatus } from '../types/metrics.ts';

export const NORMALIZED_STATUSES: readonly NormalizedOrderStatus[] = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
  'failed_delivery',
] as const;

/** Statuses that represent a finished order, successful or not. */
export const TERMINAL_STATUSES: readonly NormalizedOrderStatus[] = [
  'delivered',
  'cancelled',
  'returned',
] as const;

/**
 * Statuses that count as the customer having accepted the order.
 *
 * `failed_delivery` belongs here: the customer confirmed and the order entered
 * fulfilment, it simply never arrived. Excluding it would remove every failed
 * attempt from the delivery-rate denominator and overstate delivery
 * performance — the failures would silently vanish instead of counting
 * against it.
 *
 * This list is the single source of truth for "confirmed" across the
 * analytics stack; SQL aggregations import it rather than restating it.
 */
export const CONFIRMED_STATUSES: readonly NormalizedOrderStatus[] = [
  'confirmed',
  'processing',
  'shipped',
  'out_for_delivery',
  'delivered',
  'returned',
  'failed_delivery',
] as const;

/**
 * Raw label -> normalized status, keyed by carrier/source. `default` covers
 * labels the platform itself writes. Keys are matched case-insensitively with
 * surrounding whitespace, underscores and hyphens collapsed.
 */
export type StatusMap = Record<string, NormalizedOrderStatus>;

const RAW_DEFAULT_MAP: StatusMap = {
  pending: 'pending',
  new: 'pending',
  awaiting_confirmation: 'pending',
  'قيد الانتظار': 'pending',
  'جديد': 'pending',

  confirmed: 'confirmed',
  accepted: 'confirmed',
  'مؤكد': 'confirmed',

  processing: 'processing',
  preparing: 'processing',
  packed: 'processing',
  ready_for_pickup: 'processing',
  'قيد التجهيز': 'processing',

  shipped: 'shipped',
  in_transit: 'shipped',
  picked_up: 'shipped',
  'تم الشحن': 'shipped',

  out_for_delivery: 'out_for_delivery',
  with_courier: 'out_for_delivery',
  'خارج للتوصيل': 'out_for_delivery',

  delivered: 'delivered',
  completed: 'delivered',
  received: 'delivered',
  'تم التوصيل': 'delivered',

  cancelled: 'cancelled',
  canceled: 'cancelled',
  rejected: 'cancelled',
  'ملغي': 'cancelled',

  returned: 'returned',
  return_completed: 'returned',
  rto: 'returned',
  'مرتجع': 'returned',

  failed_delivery: 'failed_delivery',
  delivery_failed: 'failed_delivery',
  undelivered: 'failed_delivery',
  unreachable: 'failed_delivery',
  'فشل التوصيل': 'failed_delivery',
};

/**
 * Per-courier overrides. Only labels that differ from `DEFAULT_MAP` need an
 * entry; lookup falls back to the default map.
 *
 * These maps are placeholders for the couriers the platform actually uses —
 * they must be confirmed against real carrier webhook payloads before the
 * normalization layer is trusted in production.
 */
const CARRIER_MAPS: Record<string, StatusMap> = {};

function canonicalKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s\-]+/g, '_');
}

/**
 * Map keys go through the same canonicalization as lookups, so a multi-word
 * label (in any script) matches whether it was written with spaces or
 * underscores.
 */
function canonicalizeMap(map: StatusMap): StatusMap {
  const out: StatusMap = {};
  for (const [raw, status] of Object.entries(map)) {
    out[canonicalKey(raw)] = status;
  }
  return out;
}

const DEFAULT_MAP: StatusMap = canonicalizeMap(RAW_DEFAULT_MAP);

export interface NormalizeResult {
  status: NormalizedOrderStatus | null;
  /** True when the raw label was not recognised and needs a mapping entry. */
  unmapped: boolean;
}

/**
 * Maps a raw carrier label onto a normalized status.
 *
 * Unknown labels return `null` rather than a guess: silently bucketing an
 * unrecognised label would corrupt every downstream rate. Callers should log
 * `unmapped` results so missing mappings surface instead of skewing analytics.
 */
export function normalizeOrderStatus(
  rawStatus: string | null | undefined,
  carrier?: string | null,
): NormalizeResult {
  if (!rawStatus) return { status: null, unmapped: true };

  const key = canonicalKey(rawStatus);
  const carrierMap = carrier ? CARRIER_MAPS[canonicalKey(carrier)] : undefined;
  const status = carrierMap?.[key] ?? DEFAULT_MAP[key] ?? null;

  return { status, unmapped: status === null };
}

/** Registers or extends a carrier's status map at boot time. */
export function registerCarrierStatusMap(carrier: string, map: StatusMap): void {
  const key = canonicalKey(carrier);
  CARRIER_MAPS[key] = { ...CARRIER_MAPS[key], ...canonicalizeMap(map) };
}

export function isConfirmed(status: NormalizedOrderStatus): boolean {
  return CONFIRMED_STATUSES.includes(status);
}

export function isTerminal(status: NormalizedOrderStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}
