/**
 * Public surface of the product intelligence core.
 *
 * Host platform code should import from here rather than reaching into
 * individual modules, so the internal layout stays free to change.
 */

export * from './types/metrics.ts';
export * from './config/analytics-config.ts';
export * from './core/order-status.ts';
export * from './core/metrics.ts';
export * from './core/stock.ts';
export * from './core/profit-calculator.ts';
export * from './core/saturation.ts';
export * from './core/product-score.ts';
export * from './core/opportunity-score.ts';
export * from './core/presets.ts';
export * from './core/compare.ts';
