/**
 * Types shared by the backend (server/) and the frontend (src/).
 * Everything here is plain data; no framework code.
 */

/** ISO 4217 currency codes used by the fabs. */
export type CurrencyCode = 'TWD' | 'USD' | 'JPY' | 'CNY' | 'EUR';

/** ISO 3166-1 alpha-2 country codes where fabs are located. */
export type CountryCode = 'TW' | 'US' | 'JP' | 'CN' | 'DE';

export interface Fab {
  id: string;
  name: string;
  country: CountryCode;
  /** A fab always trades in its own currency. */
  currency: CurrencyCode;
}

export interface Department {
  id: string;
  fabId: string;
  name: string;
}

/** Sections list parts and place bids. Organisation: fab › department › section. */
export interface Section {
  id: string;
  departmentId: string;
  name: string;
}

export interface User {
  id: string;
  name: string;
  sectionId: string;
}

export type PartCondition = 'new' | 'refurbished' | 'used';

export type PartCategory = 'vacuum' | 'gas' | 'rf' | 'chamber' | 'valve' | 'robotics' | 'metrology';

/** What the depreciation formula needs. Amounts are in the owning fab's currency. */
export interface DepreciationBasis {
  acquisitionCost: number;
  /** ISO date the part went into service. */
  acquiredAt: string;
  usefulLifeMonths: number;
}

export const CONDITION_LABEL: Record<PartCondition, string> = {
  new: '全新',
  refurbished: '整修品',
  used: '堪用',
};

export const CATEGORY_LABEL: Record<PartCategory, string> = {
  vacuum: '真空與幫浦',
  gas: '氣體與流量',
  rf: '射頻與電源',
  chamber: '腔體耗材',
  valve: '閥件與密封',
  robotics: '傳送與機械手臂',
  metrology: '量測與感測',
};
