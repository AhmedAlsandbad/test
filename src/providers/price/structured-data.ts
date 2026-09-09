/**
 * Reads a price from a single product page the user chose.
 *
 * What this does: fetches one URL the marketer pasted and reads the
 * schema.org Product/Offer data the page publishes in a JSON-LD block — the
 * same markup the site puts there for Google Shopping and other machines.
 *
 * What this deliberately does not do: crawl, follow links, hit search pages,
 * rotate identities, retry around blocks, or parse a page's visual HTML looking
 * for something that looks like a price. It is one user-initiated request for
 * one page, it identifies itself honestly, it respects robots.txt, and if the
 * page publishes no price it says so instead of guessing.
 *
 * Many large retailers will refuse a server-side request outright. That is a
 * legitimate answer and is reported as such — never worked around.
 */

const REQUEST_TIMEOUT_MS = 10_000;
/** Product pages are large; cap the read so one page cannot exhaust memory. */
const MAX_BYTES = 2_000_000;

const USER_AGENT =
  'MakhazenAljomlaPriceCheck/1.0 (+https://makhazen.sa; single user-initiated lookup)';

export type PriceReadStatus =
  | 'FOUND'
  | 'NO_STRUCTURED_PRICE'
  | 'BLOCKED'
  | 'DISALLOWED'
  | 'UNREACHABLE'
  | 'INVALID_URL';

export interface PriceReadResult {
  status: PriceReadStatus;
  url: string;
  title?: string;
  price?: number;
  priceMax?: number;
  currency?: string;
  availability?: string;
  /** Arabic explanation, always present so the UI never has to invent one. */
  message: string;
}

/** Only http(s) and only absolute URLs; no local or internal addresses. */
export function parseTargetUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  // Refuse anything pointing back inside our own network. A user-supplied URL
  // must never be usable to probe internal services.
  const host = url.hostname.toLowerCase();
  const isLocal =
    host === 'localhost' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^0\./.test(host);
  if (isLocal) return null;

  return url;
}

/** Coerces schema.org price strings ("1,299.00", "SAR 99") to a number. */
export function parsePriceValue(raw: unknown): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : undefined;
  if (typeof raw !== 'string') return undefined;

  // Strip currency words/symbols and thousands separators, keep one decimal point.
  const cleaned = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)) // Arabic-Indic digits
    .replace(/[^\d.,]/g, '')
    .replace(/,(?=\d{3}\b)/g, '')
    .replace(/,/g, '.');

  const value = Number.parseFloat(cleaned);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Extracts every JSON-LD block from an HTML document. */
export function extractJsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  const pattern =
    /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;

  for (const match of html.matchAll(pattern)) {
    const raw = match[1]?.trim();
    if (!raw) continue;
    try {
      blocks.push(JSON.parse(raw));
    } catch {
      // A malformed block is skipped rather than failing the whole read; sites
      // frequently ship one broken block alongside valid ones.
    }
  }
  return blocks;
}

/** Flattens @graph containers and arrays into a single list of nodes. */
function flattenNodes(input: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 6 || input === null || typeof input !== 'object') return [];

  if (Array.isArray(input)) {
    return input.flatMap((item) => flattenNodes(item, depth + 1));
  }

  const node = input as Record<string, unknown>;
  const nested = '@graph' in node ? flattenNodes(node['@graph'], depth + 1) : [];
  return [node, ...nested];
}

function hasType(node: Record<string, unknown>, type: string): boolean {
  const raw = node['@type'];
  if (typeof raw === 'string') return raw.toLowerCase().includes(type.toLowerCase());
  if (Array.isArray(raw)) {
    return raw.some((t) => typeof t === 'string' && t.toLowerCase().includes(type.toLowerCase()));
  }
  return false;
}

export interface ExtractedOffer {
  title?: string;
  price?: number;
  priceMax?: number;
  currency?: string;
  availability?: string;
}

/**
 * Finds the first published offer in a document's structured data.
 *
 * Handles the shapes retailers actually emit: a Product with a single Offer, a
 * Product with an array of Offers, and an AggregateOffer carrying a range.
 */
export function extractOffer(blocks: unknown[]): ExtractedOffer | null {
  const nodes = blocks.flatMap((block) => flattenNodes(block));
  const products = nodes.filter((node) => hasType(node, 'Product'));

  // Prefer an offer attached to a Product; fall back to a standalone Offer.
  const candidates = products.length > 0 ? products : nodes;

  for (const node of candidates) {
    const title = typeof node.name === 'string' ? node.name : undefined;
    const offers = flattenNodes(node.offers ?? node);

    for (const offer of offers) {
      if (!hasType(offer, 'Offer') && offer.price === undefined && offer.lowPrice === undefined) {
        continue;
      }

      const price = parsePriceValue(offer.price ?? offer.lowPrice);
      if (price === undefined) continue;

      const priceMax = parsePriceValue(offer.highPrice);
      const currency =
        typeof offer.priceCurrency === 'string' ? offer.priceCurrency.toUpperCase() : undefined;

      const availabilityRaw = offer.availability;
      const availability =
        typeof availabilityRaw === 'string'
          ? availabilityRaw.split('/').pop()
          : undefined;

      return {
        title: title ?? (typeof offer.name === 'string' ? offer.name : undefined),
        price,
        priceMax: priceMax !== undefined && priceMax > price ? priceMax : undefined,
        currency,
        availability,
      };
    }
  }

  return null;
}

async function fetchText(url: string, accept: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { accept, 'user-agent': USER_AGENT },
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks robots.txt for our own user-agent before reading a page.
 *
 * Only an explicit, matching Disallow blocks the read. A missing or unreadable
 * robots.txt is treated as permission — that is the convention, and refusing
 * on a network hiccup would be wrong in the other direction.
 */
export async function isAllowedByRobots(target: URL): Promise<boolean> {
  try {
    const response = await fetchText(`${target.origin}/robots.txt`, 'text/plain');
    if (!response.ok) return true;

    const text = (await response.text()).slice(0, 200_000);
    const lines = text.split(/\r?\n/).map((line) => line.replace(/#.*$/, '').trim());

    // Collect the rules that apply to us: our token if present, else "*".
    let applies = false;
    let sawOurToken = false;
    const disallow: string[] = [];

    for (const line of lines) {
      const [rawKey, ...rest] = line.split(':');
      if (rest.length === 0) continue;
      const key = rawKey.trim().toLowerCase();
      const value = rest.join(':').trim();

      if (key === 'user-agent') {
        const agent = value.toLowerCase();
        const isOurs = agent.includes('makhazen');
        if (isOurs) sawOurToken = true;
        applies = isOurs || (!sawOurToken && agent === '*');
      } else if (key === 'disallow' && applies && value) {
        disallow.push(value);
      }
    }

    const path = target.pathname + target.search;
    return !disallow.some((rule) => rule !== '' && path.startsWith(rule));
  } catch {
    return true;
  }
}

/** Reads the published price for one product URL. */
export async function readPriceFromUrl(rawUrl: string): Promise<PriceReadResult> {
  const target = parseTargetUrl(rawUrl);
  if (!target) {
    return {
      status: 'INVALID_URL',
      url: rawUrl,
      message: 'الرابط غير صالح. الصق رابط صفحة منتج عامة يبدأ بـ https.',
    };
  }

  if (!(await isAllowedByRobots(target))) {
    return {
      status: 'DISALLOWED',
      url: target.toString(),
      message: 'ملف robots.txt للموقع يمنع قراءة هذه الصفحة آلياً. افتح الرابط يدوياً وسجّل السعر.',
    };
  }

  let response: Response;
  try {
    response = await fetchText(target.toString(), 'text/html');
  } catch {
    return {
      status: 'UNREACHABLE',
      url: target.toString(),
      message: 'تعذّر الوصول إلى الصفحة من الخادم. افتح الرابط يدوياً وسجّل السعر.',
    };
  }

  if (!response.ok) {
    // A 401/403/429 here may come from the retailer declining an automated
    // request, or from an egress policy on our own side. Those are not
    // distinguishable at this layer, so the wording states the outcome without
    // asserting who refused. Either way it is respected, not retried around.
    const declined = [401, 403, 429].includes(response.status);
    return {
      status: 'BLOCKED',
      url: target.toString(),
      message: declined
        ? 'تعذّرت القراءة الآلية لهذه الصفحة (رفض من المتجر أو من شبكة الخادم). افتح الرابط يدوياً وسجّل السعر.'
        : `الصفحة أعادت الرمز ${response.status}. افتح الرابط يدوياً وسجّل السعر.`,
    };
  }

  const buffer = await response.arrayBuffer();
  const html = new TextDecoder('utf-8').decode(buffer.slice(0, MAX_BYTES));
  const offer = extractOffer(extractJsonLdBlocks(html));

  if (!offer || offer.price === undefined) {
    return {
      status: 'NO_STRUCTURED_PRICE',
      url: target.toString(),
      title: offer?.title,
      message:
        'الصفحة لا تنشر سعراً بصيغة منظّمة يمكن قراءتها. افتح الرابط وسجّل السعر يدوياً.',
    };
  }

  return {
    status: 'FOUND',
    url: target.toString(),
    title: offer.title,
    price: offer.price,
    priceMax: offer.priceMax,
    currency: offer.currency ?? 'SAR',
    availability: offer.availability,
    message: 'تمت قراءة السعر من البيانات المنظّمة التي ينشرها الموقع.',
  };
}
