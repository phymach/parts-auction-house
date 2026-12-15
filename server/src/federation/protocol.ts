/**
 * Messages exchanged between node backends. Only these ever cross a node boundary:
 * no frontend and no other backend touches a node's database.
 *
 * What is deliberately NOT here: a seller's floor price, bids, user accounts. Those stay home.
 */
import type {
  CurrencyCode,
  DepreciationBasis,
  Fab,
  PartCategory,
  PartCondition,
} from '../../../shared/models';

export const PROTOCOL_VERSION = 1;

/** GET /federation/info: who a node is and which fabs live in its database. Signed by the node. */
export interface NodeInfo {
  protocol: number;
  nodeId: string;
  databaseId: string;
  fabs: Fab[];
  issuedAt: string;
}

export interface SignedNodeInfo {
  info: NodeInfo;
  /** Base64 Ed25519 signature over JSON.stringify(info). */
  signature: string;
}

/** A listing as other databases see it: always at its depreciated price. */
export interface PublishedListing {
  listingId: string;
  serial: string;
  partNumber: string;
  name: string;
  category: PartCategory;
  condition: PartCondition;
  note: string;
  sellerLabel: string;
  sellerFab: Fab;
  currency: CurrencyCode;
  price: number;
  basis: DepreciationBasis;
}

export type RemoveReason = 'hidden' | 'sold' | 'delisted' | 'consumed';

export type FeedEvent =
  | { seq: number; type: 'listing.upsert'; listingId: string; payload: PublishedListing }
  | { seq: number; type: 'listing.remove'; listingId: string; payload: { reason: RemoveReason } };

/** GET /federation/events?after=N */
export interface FeedPage {
  events: FeedEvent[];
  /** Highest sequence number the node has; poll again if events.length hit the limit. */
  last: number;
}

/** POST /federation/offers: a cross-border buyer asks to buy at the depreciated price. */
export interface OfferRequest {
  /** Chosen by the buyer's node; repeating it returns the same offer. */
  requestId: string;
  listingId: string;
  price: number;
  buyer: { sectionId: string; label: string; fab: Fab };
}

export interface OfferAccepted {
  offerId: string;
  status: 'pending';
  price: number;
  currency: CurrencyCode;
}

/** POST /federation/offer-updates: the seller tells the buyer's node what happened. */
export interface OfferUpdate {
  requestId: string;
  offerId: string;
  status: 'accepted' | 'rejected' | 'cancelled';
  reason?: string;
  finalPrice?: number;
}

/** POST /federation/offers/withdraw: the buyer takes back a pending offer. */
export interface OfferWithdraw {
  requestId: string;
}

export interface FederationError {
  error: 'price-changed' | 'not-available' | 'bad-request' | 'unauthorized' | 'not-found';
  message: string;
  price?: number;
}
