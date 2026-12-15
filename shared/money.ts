import { CountryCode, CurrencyCode, DepreciationBasis, PartCategory } from './models';

export const CURRENCY_SYMBOL: Record<CurrencyCode, string> = {
  TWD: 'NT$',
  USD: 'US$',
  JPY: '¥',
  CNY: 'CN¥',
  EUR: '€',
};

export const CURRENCY_NAME: Record<CurrencyCode, string> = {
  TWD: '新台幣',
  USD: '美元',
  JPY: '日圓',
  CNY: '人民幣',
  EUR: '歐元',
};

/** How many TWD one unit of each currency is worth. Reference rates only. */
export type ExchangeRates = Record<CurrencyCode, number>;

export const DEFAULT_RATES: ExchangeRates = { TWD: 1, USD: 32, JPY: 0.21, CNY: 4.4, EUR: 35 };

export function convert(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: ExchangeRates,
): number {
  if (from === to) return amount;
  return (amount * rates[from]) / rates[to];
}

export function formatMoney(amount: number, currency: CurrencyCode): string {
  // A no-break space keeps the symbol and the number on one line.
  return `${CURRENCY_SYMBOL[currency]} ${Math.round(amount).toLocaleString('en-US')}`;
}

/**
 * Estimated import duty, as a fraction (0.05 = 5%).
 * Lookup order, most specific first: byCategory[from>to][category], byRoute[from>to], then
 * defaultRate. Within one country the default is 0 unless a route says otherwise.
 */
export interface TariffTable {
  defaultRate: number;
  byRoute: Partial<Record<string, number>>;
  byCategory: Partial<Record<string, Partial<Record<PartCategory, number>>>>;
}

export const DEFAULT_TARIFFS: TariffTable = { defaultRate: 0.05, byRoute: {}, byCategory: {} };

export function routeKey(from: CountryCode, to: CountryCode): string {
  return `${from}>${to}`;
}

export function tariffRate(
  table: TariffTable,
  from: CountryCode,
  to: CountryCode,
  category: PartCategory,
): number {
  const key = routeKey(from, to);
  const specific = table.byCategory[key]?.[category] ?? table.byRoute[key];
  if (specific !== undefined) return specific;
  return from === to ? 0 : table.defaultRate;
}

export interface LandedCost {
  /** The price in the seller's currency. */
  price: number;
  priceCurrency: CurrencyCode;
  /** The price converted into the buyer's currency, before duty. */
  converted: number;
  rate: number;
  duty: number;
  /** converted + duty, in the buyer's currency. */
  total: number;
  buyerCurrency: CurrencyCode;
  fromCountry: CountryCode;
  toCountry: CountryCode;
}

/** What a price costs a buyer in their own currency once estimated duty is added. */
export function landedCost(
  price: number,
  seller: { country: CountryCode; currency: CurrencyCode },
  buyer: { country: CountryCode; currency: CurrencyCode },
  category: PartCategory,
  rates: ExchangeRates,
  tariffs: TariffTable,
): LandedCost {
  const converted = convert(price, seller.currency, buyer.currency, rates);
  const rate = tariffRate(tariffs, seller.country, buyer.country, category);
  const duty = converted * rate;
  return {
    price,
    priceCurrency: seller.currency,
    converted,
    rate,
    duty,
    total: converted + duty,
    buyerCurrency: buyer.currency,
    fromCountry: seller.country,
    toCountry: buyer.country,
  };
}

/**
 * The fixed price cross-border buyers see.
 *
 * PLACEHOLDER: straight-line depreciation to zero over the useful life, counted in whole months.
 * Replace this one function with the real formula; nothing else needs to change.
 */
export function depreciatedValue(basis: DepreciationBasis, at: Date): number {
  const start = new Date(basis.acquiredAt);
  const months =
    (at.getUTCFullYear() - start.getUTCFullYear()) * 12 + (at.getUTCMonth() - start.getUTCMonth());
  const remaining = Math.max(0, 1 - Math.max(0, months) / basis.usefulLifeMonths);
  return Math.round(basis.acquisitionCost * remaining);
}

/** First month in which the depreciated value falls below `floor`, or null if it never does within the life. */
export function monthFallingBelow(
  basis: DepreciationBasis,
  floor: number,
  from: Date,
): string | null {
  const probe = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  for (let i = 0; i <= basis.usefulLifeMonths + 1; i++) {
    if (depreciatedValue(basis, probe) < floor) return probe.toISOString().slice(0, 7);
    probe.setUTCMonth(probe.getUTCMonth() + 1);
  }
  return null;
}

/** Parses user input such as "1,200" or " 3400 ". Returns null when it is not a positive amount. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return value > 0 ? value : null;
}
