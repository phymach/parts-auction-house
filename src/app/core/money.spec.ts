import { DEFAULT_RATES, TariffTable, convert, landedCost, parseAmount, tariffRate } from './money';

const TW = { country: 'TW' as const, currency: 'TWD' as const };
const US = { country: 'US' as const, currency: 'USD' as const };
const JP = { country: 'JP' as const, currency: 'JPY' as const };

describe('money', () => {
  it('converts through the TWD reference rates', () => {
    expect(convert(1400, 'USD', 'TWD', DEFAULT_RATES)).toBe(44800);
    expect(convert(205000, 'JPY', 'TWD', DEFAULT_RATES)).toBeCloseTo(43050);
    expect(convert(32, 'TWD', 'USD', DEFAULT_RATES)).toBe(1);
  });

  it('adds no duty inside one country', () => {
    const cost = landedCost(47000, TW, TW, 'gas', DEFAULT_RATES, {
      defaultRate: 0.05,
      byRoute: {},
      byCategory: {},
    });
    expect(cost).toMatchObject({ crossBorder: false, duty: 0, total: 47000 });
  });

  it('adds estimated duty across borders, in the buyer currency', () => {
    const cost = landedCost(1400, US, TW, 'gas', DEFAULT_RATES, {
      defaultRate: 0.05,
      byRoute: {},
      byCategory: {},
    });
    expect(cost.converted).toBe(44800);
    expect(cost.duty).toBeCloseTo(2240);
    expect(cost.total).toBeCloseTo(47040);
    expect(cost.buyerCurrency).toBe('TWD');
  });

  it('uses the most specific tariff: category, then route, then default', () => {
    const table: TariffTable = {
      defaultRate: 0.05,
      byRoute: { 'JP>TW': 0.03 },
      byCategory: { 'JP>TW': { rf: 0.08 } },
    };
    expect(tariffRate(table, 'JP', 'TW', 'rf')).toBe(0.08);
    expect(tariffRate(table, 'JP', 'TW', 'gas')).toBe(0.03);
    expect(tariffRate(table, 'US', 'TW', 'gas')).toBe(0.05);
    expect(tariffRate(table, 'TW', 'TW', 'gas')).toBe(0);
    expect(landedCost(100000, JP, TW, 'rf', DEFAULT_RATES, table).duty).toBeCloseTo(21000 * 0.08);
  });

  it('parses typed amounts', () => {
    expect(parseAmount('1,200')).toBe(1200);
    expect(parseAmount(' 3400 ')).toBe(3400);
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
});
