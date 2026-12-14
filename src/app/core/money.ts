import { CountryCode, CurrencyCode, PartCategory } from './models';

export const CURRENCY_SYMBOL: Record<CurrencyCode, string> = {
  TWD: 'NT$',
  USD: 'US$',
  JPY: '¥',
  CNY: 'CN¥',
};

export const CURRENCY_NAME: Record<CurrencyCode, string> = {
  TWD: '新台幣',
  USD: '美元',
  JPY: '日圓',
  CNY: '人民幣',
};

/** How many TWD one unit of each currency is worth. Reference rates only. */
export type ExchangeRates = Record<CurrencyCode, number>;

export const DEFAULT_RATES: ExchangeRates = {
  TWD: 1,
  USD: 32,
  JPY: 0.21,
  CNY: 4.4,
};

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
  const rounded = Math.round(amount);
  // A no-break space keeps the symbol and the number on one line.
  return `${CURRENCY_SYMBOL[currency]}\u00a0${rounded.toLocaleString('en-US')}`;
}

/**
 * Estimated import duty, as a fraction (0.05 = 5%).
 *
 * Lookup order, most specific first:
 *   1. `byCategory[from>to][category]`
 *   2. `byRoute[from>to]`
 *   3. `defaultRate`
 * Trades inside one country never pay duty.
 */
export interface TariffTable {
  defaultRate: number;
  byRoute: Partial<Record<string, number>>;
  byCategory: Partial<Record<string, Partial<Record<PartCategory, number>>>>;
}

export function routeKey(from: CountryCode, to: CountryCode): string {
  return `${from}>${to}`;
}

export const DEFAULT_TARIFFS: TariffTable = {
  defaultRate: 0.05,
  byRoute: {},
  byCategory: {},
};

export function tariffRate(
  table: TariffTable,
  from: CountryCode,
  to: CountryCode,
  category: PartCategory,
): number {
  if (from === to) return 0;
  const key = routeKey(from, to);
  return table.byCategory[key]?.[category] ?? table.byRoute[key] ?? table.defaultRate;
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
  crossBorder: boolean;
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
    crossBorder: seller.country !== buyer.country,
  };
}

/** Parses user input such as "1,200" or " 3400 ". Returns null when it is not a positive amount. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return value > 0 ? value : null;
}
