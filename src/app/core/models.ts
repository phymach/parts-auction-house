/** ISO 4217 currency codes used by the fabs. */
export type CurrencyCode = 'TWD' | 'USD' | 'JPY' | 'CNY';

/** ISO 3166-1 alpha-2 country codes where fabs are located. */
export type CountryCode = 'TW' | 'US' | 'JP' | 'CN';

export interface Fab {
  id: string;
  name: string;
  city: string;
  country: CountryCode;
  /** A fab always trades in the currency of its country. */
  currency: CurrencyCode;
}

export interface Department {
  id: string;
  fabId: string;
  name: string;
}

/** Sections are the unit that lists parts and places bids. */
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

/** One physical part. Every part has its own serial number; many parts share a part number. */
export interface Part {
  serial: string;
  partNumber: string;
  name: string;
  category: PartCategory;
  condition: PartCondition;
  /** The section that owns the part. */
  ownerSectionId: string;
  /** Set once the part has been consumed (used in production); it can no longer be traded. */
  consumedAt?: string;
}

export type ListingStatus = 'active' | 'sold' | 'delisted' | 'consumed';

export interface Listing {
  id: string;
  serial: string;
  sellerSectionId: string;
  /** Always the seller fab's currency. */
  currency: CurrencyCode;
  /** Optional minimum bid. */
  startPrice?: number;
  buyoutPrice: number;
  note: string;
  status: ListingStatus;
  createdAt: string;
  closedAt?: string;
  buyerSectionId?: string;
  finalPrice?: number;
}

export type BidStatus = 'active' | 'outbid' | 'withdrawn' | 'won' | 'cancelled';

export interface Bid {
  id: string;
  listingId: string;
  bidderSectionId: string;
  /** In the listing's currency. */
  amount: number;
  status: BidStatus;
  createdAt: string;
}

export type NoticeKind =
  'new-bid' | 'outbid' | 'sold' | 'won' | 'bid-cancelled' | 'auto-delisted' | 'listed';

export interface Notice {
  id: string;
  sectionId: string;
  kind: NoticeKind;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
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
