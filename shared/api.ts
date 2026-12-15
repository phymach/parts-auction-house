/**
 * Shapes of the HTTP API a node's backend offers to its own frontend.
 * The frontend never talks to any other node; cross-border data reaches it through this API.
 */
import { CurrencyCode, DepreciationBasis, Fab, PartCategory, PartCondition, User } from './models';
import { ExchangeRates, LandedCost, TariffTable } from './money';

export interface PeerStatus {
  nodeId: string;
  url: string;
  sameDatabase: boolean;
  lastSeq: number;
  lastOkAt: string | null;
  lastError: string | null;
}

export interface SessionView {
  nodeId: string;
  user: User;
  sectionLabel: string;
  fab: Fab;
  database: { id: string; fabs: Fab[] };
  users: Array<User & { label: string }>;
  rates: ExchangeRates;
  tariffs: TariffTable;
  peers: PeerStatus[];
}

export interface PartSummary {
  serial: string;
  partNumber: string;
  name: string;
  category: PartCategory;
  condition: PartCondition;
}

/** A listing in this node's own database: a domestic trade for every user of this node. */
export interface DomesticListingView extends PartSummary {
  kind: 'domestic';
  id: string;
  note: string;
  sellerLabel: string;
  sellerFab: Fab;
  mine: boolean;
  currency: CurrencyCode;
  startPrice: number | null;
  buyoutPrice: number;
  topBid: { amount: number; bidderLabel: string; mine: boolean } | null;
  minimumBid: number;
  /** Depreciated value, shown for reference only. */
  depreciation: number;
  createdAt: string;
}

/** A listing replicated from another node: cross-border, offer at the depreciated price only. */
export interface CrossListingView extends PartSummary {
  kind: 'cross';
  nodeId: string;
  listingId: string;
  note: string;
  sellerLabel: string;
  sellerFab: Fab;
  currency: CurrencyCode;
  price: number;
  basis: DepreciationBasis;
  cost: LandedCost;
  myOffer: { id: string; status: OutgoingOfferStatus } | null;
  syncedAt: string;
}

export interface ListingsResponse {
  domestic: DomesticListingView[];
  cross: CrossListingView[];
}

export type ListingStatus = 'active' | 'sold' | 'delisted' | 'consumed';

export interface MyListingView extends PartSummary {
  id: string;
  status: ListingStatus;
  currency: CurrencyCode;
  startPrice: number | null;
  buyoutPrice: number;
  floorPrice: number | null;
  topBid: { amount: number; bidderLabel: string } | null;
  crossPrice: number;
  crossVisible: boolean;
  /** "2027-04" when the depreciated value will drop below the floor. */
  crossHiddenFrom: string | null;
  pendingOffers: number;
  closedAt: string | null;
  buyerLabel: string | null;
  finalPrice: number | null;
}

export interface IncomingOfferView {
  id: string;
  listingId: string;
  serial: string;
  name: string;
  buyerLabel: string;
  price: number;
  currency: CurrencyCode;
  createdAt: string;
  topBidAmount: number | null;
}

export interface MyBidView {
  id: string;
  listingId: string;
  serial: string;
  partNumber: string;
  name: string;
  sellerLabel: string;
  amount: number;
  currency: CurrencyCode;
  status: 'active' | 'outbid';
  topAmount: number;
  minimumBid: number;
}

export type OutgoingOfferStatus =
  'sending' | 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'withdrawn' | 'failed';

export interface OutgoingOfferView extends PartSummary {
  id: string;
  nodeId: string;
  listingId: string;
  sellerLabel: string;
  price: number;
  currency: CurrencyCode;
  cost: LandedCost;
  status: OutgoingOfferStatus;
  reason: string | null;
  updatedAt: string;
}

export interface ListablePartView extends PartSummary {
  currency: CurrencyCode;
  basis: DepreciationBasis;
  depreciation: number;
}

export interface NoticeView {
  id: string;
  kind: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}

export interface MineResponse {
  listings: MyListingView[];
  incomingOffers: IncomingOfferView[];
  bids: MyBidView[];
  outgoingOffers: OutgoingOfferView[];
  listableParts: ListablePartView[];
  notices: NoticeView[];
}

export interface CreateListingRequest {
  serial: string;
  startPrice?: number | null;
  buyoutPrice: number;
  /** Lowest depreciated value at which cross-border buyers may see the part. Null: not offered cross-border. */
  floorPrice?: number | null;
  note?: string;
}

export interface UpdateListingRequest {
  startPrice?: number | null;
  buyoutPrice: number;
  floorPrice?: number | null;
}

/** Error body for any failed API call. `message` is ready to show to the user. */
export interface ApiError {
  error: string;
  message: string;
}
