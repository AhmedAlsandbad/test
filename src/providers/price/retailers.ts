/**
 * Saudi retailer registry.
 *
 * Every one of these is LINK_ONLY, and that is a property of the sources, not
 * an unfinished integration:
 *
 *  - Amazon.sa exposes prices only through the Product Advertising API, which
 *    requires an approved affiliate account with qualifying sales.
 *  - Noon, Jarir, Extra, AlSaif Gallery and the rest publish no public API.
 *  - The only remaining route would be scraping search pages behind their bot
 *    protection, which breaches their terms and is out of bounds.
 *
 * So this module does the one thing that is both useful and legitimate: it
 * builds correct, market-scoped search URLs so a marketer reaches the right
 * results page in one click. Reading a *single* product page the user chooses
 * is handled separately in `structured-data.ts`, and only via what the page
 * publishes for machines.
 */

import { normalizeQuery } from '../types.ts';

export interface Retailer {
  id: string;
  nameAr: string;
  nameEn: string;
  /** Shown so the marketer knows what kind of pricing to expect. */
  kindAr: string;
  buildSearchUrl(query: string): string;
  /** Host the structured-data reader will recognise for attribution. */
  hosts: string[];
}

/** Encodes a query for a path segment or parameter without leaving raw spaces. */
function q(query: string): string {
  return encodeURIComponent(normalizeQuery(query));
}

export const RETAILERS: Retailer[] = [
  {
    id: 'amazon_sa',
    nameAr: 'أمازون السعودية',
    nameEn: 'Amazon.sa',
    kindAr: 'سوق عام',
    hosts: ['amazon.sa', 'www.amazon.sa'],
    buildSearchUrl: (query) => `https://www.amazon.sa/s?k=${q(query)}`,
  },
  {
    id: 'noon',
    nameAr: 'نون',
    nameEn: 'Noon',
    kindAr: 'سوق عام',
    hosts: ['noon.com', 'www.noon.com'],
    // The saudi-ar storefront keeps prices in SAR and the UI in Arabic.
    buildSearchUrl: (query) => `https://www.noon.com/saudi-ar/search/?q=${q(query)}`,
  },
  {
    id: 'jarir',
    nameAr: 'جرير',
    nameEn: 'Jarir',
    kindAr: 'إلكترونيات وتجزئة',
    hosts: ['jarir.com', 'www.jarir.com'],
    buildSearchUrl: (query) =>
      `https://www.jarir.com/sa-ar/catalogsearch/result?q=${q(query)}`,
  },
  {
    id: 'extra',
    nameAr: 'إكسترا',
    nameEn: 'eXtra',
    kindAr: 'إلكترونيات وأجهزة',
    hosts: ['extra.com', 'www.extra.com'],
    buildSearchUrl: (query) => `https://www.extra.com/ar-sa/search/?q=${q(query)}`,
  },
  {
    id: 'alsaif',
    nameAr: 'السيف غاليري',
    nameEn: 'AlSaif Gallery',
    kindAr: 'منزل ومطبخ',
    hosts: ['alsaifgallery.com', 'www.alsaifgallery.com'],
    buildSearchUrl: (query) =>
      `https://alsaifgallery.com/ar/search?type=product&q=${q(query)}`,
  },
  {
    id: 'aliexpress',
    nameAr: 'علي إكسبرس',
    nameEn: 'AliExpress',
    kindAr: 'استيراد — مرجع للتكلفة',
    hosts: ['aliexpress.com', 'www.aliexpress.com'],
    buildSearchUrl: (query) =>
      `https://www.aliexpress.com/wholesale?SearchText=${q(query)}`,
  },
  {
    id: 'google_shopping',
    nameAr: 'تسوّق Google',
    nameEn: 'Google Shopping',
    kindAr: 'مقارنة عبر متاجر متعددة',
    hosts: ['google.com', 'www.google.com'],
    // gl/hl scope the results to the Saudi market and Arabic UI, which is what
    // makes this useful rather than a generic web search.
    buildSearchUrl: (query) =>
      `https://www.google.com/search?tbm=shop&q=${q(query)}&gl=sa&hl=ar`,
  },
  {
    id: 'salla_google',
    nameAr: 'متاجر سلة',
    nameEn: 'Salla stores',
    kindAr: 'متاجر صغيرة — بحث عبر Google',
    hosts: ['salla.sa'],
    // Salla has no cross-store search, so a site-scoped Google query is the
    // only honest way to reach these storefronts.
    buildSearchUrl: (query) =>
      `https://www.google.com/search?q=${q(query)}+site%3Asalla.sa&gl=sa&hl=ar`,
  },
];

export const RETAILER_IDS = RETAILERS.map((r) => r.id);

export function getRetailer(id: string): Retailer | undefined {
  return RETAILERS.find((r) => r.id === id);
}

/** Matches a product URL back to a known retailer, for attribution. */
export function retailerForUrl(url: string): Retailer | undefined {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  return RETAILERS.find((retailer) =>
    retailer.hosts.some((known) => host === known || host.endsWith(`.${known}`)),
  );
}

export interface RetailerSearchLink {
  retailer: string;
  nameAr: string;
  nameEn: string;
  kindAr: string;
  url: string;
}

/** Builds the full set of search links for one query. */
export function buildSearchLinks(query: string): RetailerSearchLink[] {
  const keyword = normalizeQuery(query);
  if (!keyword) return [];

  return RETAILERS.map((retailer) => ({
    retailer: retailer.id,
    nameAr: retailer.nameAr,
    nameEn: retailer.nameEn,
    kindAr: retailer.kindAr,
    url: retailer.buildSearchUrl(keyword),
  }));
}
