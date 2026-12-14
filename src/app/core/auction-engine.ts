import { Bid, Department, Fab, Listing, Notice, NoticeKind, Part, Section } from './models';
import { formatMoney } from './money';

/**
 * The auction rules, as pure functions over an immutable state.
 * Nothing here knows about Angular, so the same rules can run on a server later.
 */
export interface AuctionState {
  fabs: Fab[];
  departments: Department[];
  sections: Section[];
  parts: Part[];
  listings: Listing[];
  bids: Bid[];
  notices: Notice[];
  /** Next id number, so ids stay unique and predictable. */
  seq: number;
}

export class AuctionError extends Error {}

// ---------------------------------------------------------------- lookups

export function sectionById(state: AuctionState, id: string): Section {
  const section = state.sections.find((s) => s.id === id);
  if (!section) throw new AuctionError(`找不到 Section ${id}`);
  return section;
}

export function departmentOf(state: AuctionState, sectionId: string): Department {
  const section = sectionById(state, sectionId);
  const dept = state.departments.find((d) => d.id === section.departmentId);
  if (!dept) throw new AuctionError(`找不到部門 ${section.departmentId}`);
  return dept;
}

export function fabOf(state: AuctionState, sectionId: string): Fab {
  const dept = departmentOf(state, sectionId);
  const fab = state.fabs.find((f) => f.id === dept.fabId);
  if (!fab) throw new AuctionError(`找不到廠區 ${dept.fabId}`);
  return fab;
}

/** "台南 Fab 18 › 蝕刻工程部 › 乾蝕刻設備課" */
export function sectionPath(state: AuctionState, sectionId: string): string {
  const fab = fabOf(state, sectionId);
  return `${fab.name} › ${departmentOf(state, sectionId).name} › ${sectionById(state, sectionId).name}`;
}

export function partBySerial(state: AuctionState, serial: string): Part {
  const part = state.parts.find((p) => p.serial === serial);
  if (!part) throw new AuctionError(`找不到零件編號 ${serial}`);
  return part;
}

export function listingById(state: AuctionState, id: string): Listing {
  const listing = state.listings.find((l) => l.id === id);
  if (!listing) throw new AuctionError(`找不到拍賣 ${id}`);
  return listing;
}

export function activeListingForSerial(state: AuctionState, serial: string): Listing | undefined {
  return state.listings.find((l) => l.serial === serial && l.status === 'active');
}

export function highestBid(state: AuctionState, listingId: string): Bid | undefined {
  return state.bids
    .filter((b) => b.listingId === listingId && b.status === 'active')
    .reduce<Bid | undefined>((top, b) => (!top || b.amount > top.amount ? b : top), undefined);
}

/** The lowest amount a new bid may be: above the current top bid, and at least the start price. */
export function minimumNextBid(state: AuctionState, listingId: string): number {
  const listing = listingById(state, listingId);
  const top = highestBid(state, listingId);
  if (top) return Math.floor(top.amount) + 1;
  return listing.startPrice ?? 1;
}

// ---------------------------------------------------------------- helpers

function nextId(state: AuctionState, prefix: string): [string, number] {
  return [`${prefix}${state.seq}`, state.seq + 1];
}

function notify(
  state: AuctionState,
  sectionId: string,
  kind: NoticeKind,
  title: string,
  body: string,
  now: string,
): AuctionState {
  const [id, seq] = nextId(state, 'N');
  const notice: Notice = { id, sectionId, kind, title, body, createdAt: now, read: false };
  return { ...state, seq, notices: [notice, ...state.notices] };
}

function requireActive(state: AuctionState, listingId: string): Listing {
  const listing = listingById(state, listingId);
  if (listing.status !== 'active') throw new AuctionError('這筆拍賣已經結束。');
  return listing;
}

function requireSeller(listing: Listing, sectionId: string): void {
  if (listing.sellerSectionId !== sectionId)
    throw new AuctionError('只有上架的 Section 可以做這個操作。');
}

function requirePrice(value: number | undefined, label: string): void {
  if (value === undefined) return;
  if (!Number.isFinite(value) || value <= 0) throw new AuctionError(`${label}必須大於 0。`);
}

function replace<T extends { id: string }>(items: T[], updated: T): T[] {
  return items.map((item) => (item.id === updated.id ? updated : item));
}

function partLabel(part: Part): string {
  return `${part.name} ${part.partNumber}`;
}

/** Closes every still-open bid on a listing, with the given status. */
function closeBids(
  state: AuctionState,
  listingId: string,
  status: Bid['status'],
  except?: string,
): AuctionState {
  return {
    ...state,
    bids: state.bids.map((b) =>
      b.listingId === listingId &&
      b.id !== except &&
      (b.status === 'active' || b.status === 'outbid')
        ? { ...b, status }
        : b,
    ),
  };
}

/** Sells the listing to a section and moves the part to that section. */
function closeAsSold(
  state: AuctionState,
  listing: Listing,
  buyerSectionId: string,
  price: number,
  winningBidId: string | undefined,
  now: string,
): AuctionState {
  const part = partBySerial(state, listing.serial);
  const sold: Listing = {
    ...listing,
    status: 'sold',
    closedAt: now,
    buyerSectionId,
    finalPrice: price,
  };
  let next: AuctionState = {
    ...state,
    listings: replace(state.listings, sold),
    parts: state.parts.map((p) =>
      p.serial === part.serial ? { ...p, ownerSectionId: buyerSectionId } : p,
    ),
  };
  const losers = next.bids.filter(
    (b) => b.listingId === listing.id && b.id !== winningBidId && b.status === 'active',
  );
  next = closeBids(next, listing.id, 'cancelled', winningBidId);
  if (winningBidId) {
    next = {
      ...next,
      bids: next.bids.map((b) => (b.id === winningBidId ? { ...b, status: 'won' } : b)),
    };
  }
  const money = formatMoney(price, listing.currency);
  next = notify(
    next,
    listing.sellerSectionId,
    'sold',
    `成交：${partLabel(part)}`,
    `編號 ${part.serial}・賣給 ${sectionPath(next, buyerSectionId)}，${money}。`,
    now,
  );
  next = notify(
    next,
    buyerSectionId,
    'won',
    `買到：${partLabel(part)}`,
    `編號 ${part.serial}・向 ${sectionPath(next, listing.sellerSectionId)} 購得，${money}。零件已轉到你們 Section 名下。`,
    now,
  );
  for (const bid of losers) {
    next = notify(
      next,
      bid.bidderSectionId,
      'bid-cancelled',
      `已由他人買走：${partLabel(part)}`,
      `編號 ${part.serial}・你們的出價已取消。`,
      now,
    );
  }
  return next;
}

// ---------------------------------------------------------------- commands

export interface CreateListingInput {
  serial: string;
  sellerSectionId: string;
  startPrice?: number;
  buyoutPrice: number;
  note?: string;
}

export function createListing(
  state: AuctionState,
  input: CreateListingInput,
  now: string,
): AuctionState {
  const part = partBySerial(state, input.serial);
  if (part.ownerSectionId !== input.sellerSectionId)
    throw new AuctionError('只能上架自己 Section 名下的零件。');
  if (part.consumedAt) throw new AuctionError('這個零件已經被領用，不能上架。');
  if (activeListingForSerial(state, input.serial)) throw new AuctionError('這個零件已經在拍賣中。');
  requirePrice(input.buyoutPrice, '直購價');
  requirePrice(input.startPrice, '起標價');
  if (input.startPrice !== undefined && input.startPrice >= input.buyoutPrice) {
    throw new AuctionError('起標價必須低於直購價。');
  }

  const [id, seq] = nextId(state, 'L');
  const listing: Listing = {
    id,
    serial: part.serial,
    sellerSectionId: input.sellerSectionId,
    currency: fabOf(state, input.sellerSectionId).currency,
    startPrice: input.startPrice,
    buyoutPrice: input.buyoutPrice,
    note: input.note?.trim() ?? '',
    status: 'active',
    createdAt: now,
  };
  const next = { ...state, seq, listings: [...state.listings, listing] };
  return notify(
    next,
    input.sellerSectionId,
    'listed',
    `已上架：${partLabel(part)}`,
    `編號 ${part.serial}・直購價 ${formatMoney(listing.buyoutPrice, listing.currency)}。`,
    now,
  );
}

export interface PlaceBidInput {
  listingId: string;
  bidderSectionId: string;
  amount: number;
}

export function placeBid(state: AuctionState, input: PlaceBidInput, now: string): AuctionState {
  const listing = requireActive(state, input.listingId);
  if (listing.sellerSectionId === input.bidderSectionId)
    throw new AuctionError('不能對自己 Section 上架的零件出價。');
  requirePrice(input.amount, '出價');
  const minimum = minimumNextBid(state, listing.id);
  if (input.amount < minimum) {
    throw new AuctionError(`出價至少要 ${formatMoney(minimum, listing.currency)}。`);
  }
  if (input.amount >= listing.buyoutPrice) throw new AuctionError('出價已達直購價，請直接直購。');

  const previous = highestBid(state, listing.id);
  const part = partBySerial(state, listing.serial);
  const [id, seq] = nextId(state, 'B');
  const bid: Bid = {
    id,
    listingId: listing.id,
    bidderSectionId: input.bidderSectionId,
    amount: input.amount,
    status: 'active',
    createdAt: now,
  };
  let next: AuctionState = {
    ...state,
    seq,
    // Only one active bid per section per listing: a raise replaces the old one.
    bids: [
      ...state.bids.map((b) =>
        b.listingId === listing.id && b.status === 'active'
          ? { ...b, status: 'outbid' as const }
          : b,
      ),
      bid,
    ],
  };
  const money = formatMoney(input.amount, listing.currency);
  next = notify(
    next,
    listing.sellerSectionId,
    'new-bid',
    `新出價：${partLabel(part)}`,
    `編號 ${part.serial}・${sectionPath(next, input.bidderSectionId)} 出價 ${money}。`,
    now,
  );
  if (previous && previous.bidderSectionId !== input.bidderSectionId) {
    next = notify(
      next,
      previous.bidderSectionId,
      'outbid',
      `出價被超過：${partLabel(part)}`,
      `編號 ${part.serial}・目前最高出價 ${money}。`,
      now,
    );
  }
  return next;
}

export function withdrawBid(
  state: AuctionState,
  input: { bidId: string; sectionId: string },
  _now: string,
): AuctionState {
  const bid = state.bids.find((b) => b.id === input.bidId);
  if (!bid) throw new AuctionError('找不到這筆出價。');
  if (bid.bidderSectionId !== input.sectionId)
    throw new AuctionError('只能撤回自己 Section 的出價。');
  if (bid.status !== 'active') throw new AuctionError('這筆出價已經不是最高出價，不需要撤回。');
  requireActive(state, bid.listingId);
  return { ...state, bids: replace(state.bids, { ...bid, status: 'withdrawn' }) };
}

export function acceptHighestBid(
  state: AuctionState,
  input: { listingId: string; sectionId: string },
  now: string,
): AuctionState {
  const listing = requireActive(state, input.listingId);
  requireSeller(listing, input.sectionId);
  const top = highestBid(state, listing.id);
  if (!top) throw new AuctionError('目前沒有出價可以接受。');
  return closeAsSold(state, listing, top.bidderSectionId, top.amount, top.id, now);
}

export function buyout(
  state: AuctionState,
  input: { listingId: string; buyerSectionId: string },
  now: string,
): AuctionState {
  const listing = requireActive(state, input.listingId);
  if (listing.sellerSectionId === input.buyerSectionId)
    throw new AuctionError('不能購買自己 Section 上架的零件。');
  return closeAsSold(state, listing, input.buyerSectionId, listing.buyoutPrice, undefined, now);
}

export function updatePrices(
  state: AuctionState,
  input: { listingId: string; sectionId: string; startPrice?: number; buyoutPrice: number },
  _now: string,
): AuctionState {
  const listing = requireActive(state, input.listingId);
  requireSeller(listing, input.sectionId);
  requirePrice(input.buyoutPrice, '直購價');
  requirePrice(input.startPrice, '起標價');
  if (input.startPrice !== undefined && input.startPrice >= input.buyoutPrice) {
    throw new AuctionError('起標價必須低於直購價。');
  }
  const top = highestBid(state, listing.id);
  if (top && input.buyoutPrice <= top.amount) {
    throw new AuctionError(
      `直購價必須高於目前最高出價 ${formatMoney(top.amount, listing.currency)}。`,
    );
  }
  const updated: Listing = {
    ...listing,
    startPrice: input.startPrice,
    buyoutPrice: input.buyoutPrice,
  };
  return { ...state, listings: replace(state.listings, updated) };
}

export function delist(
  state: AuctionState,
  input: { listingId: string; sectionId: string },
  now: string,
): AuctionState {
  const listing = requireActive(state, input.listingId);
  requireSeller(listing, input.sectionId);
  const part = partBySerial(state, listing.serial);
  const bidders = state.bids.filter((b) => b.listingId === listing.id && b.status === 'active');
  let next: AuctionState = {
    ...state,
    listings: replace(state.listings, { ...listing, status: 'delisted', closedAt: now }),
  };
  next = closeBids(next, listing.id, 'cancelled');
  for (const bid of bidders) {
    next = notify(
      next,
      bid.bidderSectionId,
      'bid-cancelled',
      `賣方已下架：${partLabel(part)}`,
      `編號 ${part.serial}・你們的出價已取消。`,
      now,
    );
  }
  return next;
}

/**
 * Called when the inventory system reports that a part was taken for use.
 * The part can no longer be traded: an open listing closes and every bidder is told.
 */
export function consumePart(
  state: AuctionState,
  input: { serial: string },
  now: string,
): AuctionState {
  const part = partBySerial(state, input.serial);
  if (part.consumedAt) return state;
  let next: AuctionState = {
    ...state,
    parts: state.parts.map((p) => (p.serial === part.serial ? { ...p, consumedAt: now } : p)),
  };
  const listing = activeListingForSerial(next, part.serial);
  if (!listing) return next;

  const bidders = next.bids.filter((b) => b.listingId === listing.id && b.status === 'active');
  next = {
    ...next,
    listings: replace(next.listings, { ...listing, status: 'consumed', closedAt: now }),
  };
  next = closeBids(next, listing.id, 'cancelled');
  const cancelled = bidders.length
    ? `${bidders.map((b) => sectionPath(next, b.bidderSectionId)).join('、')} 的出價已取消並通知對方。`
    : '目前沒有出價。';
  next = notify(
    next,
    listing.sellerSectionId,
    'auto-delisted',
    `自動下架：${partLabel(part)}`,
    `編號 ${part.serial} 已被領用，拍賣自動下架。${cancelled}`,
    now,
  );
  for (const bid of bidders) {
    next = notify(
      next,
      bid.bidderSectionId,
      'auto-delisted',
      `零件已被領用：${partLabel(part)}`,
      `編號 ${part.serial}・賣方已領用這個零件，你們的出價已取消。`,
      now,
    );
  }
  return next;
}

export function markNoticesRead(state: AuctionState, sectionId: string): AuctionState {
  return {
    ...state,
    notices: state.notices.map((n) => (n.sectionId === sectionId ? { ...n, read: true } : n)),
  };
}
