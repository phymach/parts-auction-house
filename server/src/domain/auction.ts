import type { NodeConfig } from '../config';
import { all, type Db, getMeta, newId, one, run, tx } from '../db';
import type { CreateListingRequest, UpdateListingRequest } from '../../../shared/api';
import type { CurrencyCode, DepreciationBasis, Fab } from '../../../shared/models';
import { convert, depreciatedValue, formatMoney, type ExchangeRates } from '../../../shared/money';
import type {
  FeedEvent,
  OfferAccepted,
  OfferRequest,
  OfferUpdate,
  PublishedListing,
  RemoveReason,
} from '../federation/protocol';

/** A rule was broken. `message` is shown to the user as is. */
export class AuctionError extends Error {
  constructor(
    message: string,
    readonly code: string = 'rule',
    readonly status: number = 409,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

// ------------------------------------------------------------------ rows

export interface PartRow {
  serial: string;
  part_number: string;
  name: string;
  category: PublishedListing['category'];
  condition: PublishedListing['condition'];
  owner_section_id: string | null;
  acquisition_cost: number;
  acquired_at: string;
  useful_life_months: number;
  consumed_at: string | null;
  transferred_to: string | null;
  received_from: string | null;
}

export interface ListingRow {
  id: string;
  serial: string;
  seller_section_id: string;
  currency: CurrencyCode;
  start_price: number | null;
  buyout_price: number;
  floor_price: number | null;
  note: string;
  status: 'active' | 'sold' | 'delisted' | 'consumed';
  created_at: string;
  closed_at: string | null;
  buyer_section_id: string | null;
  buyer_node_id: string | null;
  buyer_label: string | null;
  final_price: number | null;
  cross_price: number;
  cross_visible: number;
}

export interface BidRow {
  id: string;
  listing_id: string;
  bidder_section_id: string;
  amount: number;
  status: 'active' | 'outbid' | 'withdrawn' | 'won' | 'cancelled';
  created_at: string;
}

export interface OfferRow {
  id: string;
  request_id: string;
  listing_id: string;
  buyer_node_id: string;
  buyer_section_id: string;
  buyer_label: string;
  price: number;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'withdrawn';
  created_at: string;
  decided_at: string | null;
}

export interface OutgoingRow {
  id: string;
  node_id: string;
  listing_id: string;
  remote_offer_id: string | null;
  buyer_section_id: string;
  price: number;
  currency: CurrencyCode;
  status: 'sending' | 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'withdrawn' | 'failed';
  reason: string | null;
  listing_json: string;
  created_at: string;
  updated_at: string;
}

export function basisOf(part: PartRow): DepreciationBasis {
  return {
    acquisitionCost: part.acquisition_cost,
    acquiredAt: part.acquired_at,
    usefulLifeMonths: part.useful_life_months,
  };
}

const money = (n: number, c: CurrencyCode) => formatMoney(n, c);

/**
 * The rules one node enforces on its own database.
 *
 * Domestic trades (everyone whose fab is in this database) bid and buy out here directly.
 * Cross-border buyers never touch this database: their node sends an offer, and this node,
 * as the only owner of the listing, decides.
 */
export class Auction {
  readonly databaseId: string;

  constructor(
    readonly db: Db,
    readonly nodeId: string,
    readonly rates: ExchangeRates,
    readonly clock: () => Date = () => new Date(),
  ) {
    this.databaseId = getMeta(db, 'database_id')!;
  }

  now(): string {
    return this.clock().toISOString();
  }

  // ---------------------------------------------------------------- organisation

  fabs(): Fab[] {
    return all<Fab>(this.db, 'select id, name, country, currency from fabs order by id');
  }

  fabOfSection(sectionId: string): Fab {
    const fab = one<Fab>(
      this.db,
      `select f.id, f.name, f.country, f.currency from sections s
       join departments d on d.id = s.department_id join fabs f on f.id = d.fab_id where s.id = ?`,
      sectionId,
    );
    if (!fab) throw new AuctionError(`找不到 Section ${sectionId}`, 'not-found', 404);
    return fab;
  }

  /** "台南 Fab 18 › 蝕刻工程部 › 乾蝕刻設備課" */
  sectionLabel(sectionId: string): string {
    const row = one<{ fab: string; dept: string; section: string }>(
      this.db,
      `select f.name fab, d.name dept, s.name section from sections s
       join departments d on d.id = s.department_id join fabs f on f.id = d.fab_id where s.id = ?`,
      sectionId,
    );
    if (!row) throw new AuctionError(`找不到 Section ${sectionId}`, 'not-found', 404);
    return `${row.fab} › ${row.dept} › ${row.section}`;
  }

  isLocalFab(fabId: string): boolean {
    return !!one(this.db, 'select 1 from fabs where id = ?', fabId);
  }

  // ---------------------------------------------------------------- setup

  /** Loads the organisation and demo data from config. Safe to run on every start. */
  seed(config: NodeConfig): void {
    tx(this.db, () => {
      for (const f of config.fabs) {
        run(
          this.db,
          'insert into fabs (id, name, country, currency) values (?, ?, ?, ?) on conflict(id) do update set name = excluded.name, country = excluded.country, currency = excluded.currency',
          f.id,
          f.name,
          f.country,
          f.currency,
        );
      }
      for (const d of config.departments) {
        run(
          this.db,
          'insert into departments (id, fab_id, name) values (?, ?, ?) on conflict(id) do update set name = excluded.name',
          d.id,
          d.fabId,
          d.name,
        );
      }
      for (const s of config.sections) {
        run(
          this.db,
          'insert into sections (id, department_id, name) values (?, ?, ?) on conflict(id) do update set name = excluded.name',
          s.id,
          s.departmentId,
          s.name,
        );
      }
      for (const u of config.users) {
        run(
          this.db,
          'insert into users (id, name, section_id) values (?, ?, ?) on conflict(id) do update set name = excluded.name, section_id = excluded.section_id',
          u.id,
          u.name,
          u.sectionId,
        );
      }
      for (const p of config.seedParts) {
        run(
          this.db,
          `insert into parts (serial, part_number, name, category, condition, owner_section_id, acquisition_cost, acquired_at, useful_life_months)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict(serial) do nothing`,
          p.serial,
          p.partNumber,
          p.name,
          p.category,
          p.condition,
          p.ownerSectionId,
          p.acquisitionCost,
          p.acquiredAt,
          p.usefulLifeMonths,
        );
      }
      for (const peer of config.peers) {
        run(
          this.db,
          'insert into peers (node_id, url) values (?, ?) on conflict(node_id) do update set url = excluded.url',
          peer.nodeId,
          peer.url,
        );
      }
    });
    for (const l of config.seedListings) {
      const part = one<PartRow>(this.db, 'select * from parts where serial = ?', l.serial);
      const seen = one(this.db, 'select 1 from listings where serial = ?', l.serial);
      if (part?.owner_section_id && !seen) {
        this.createListing(part.owner_section_id, l);
      }
    }
  }

  // ---------------------------------------------------------------- helpers

  private part(serial: string): PartRow {
    const part = one<PartRow>(this.db, 'select * from parts where serial = ?', serial);
    if (!part) throw new AuctionError(`找不到零件編號 ${serial}`, 'not-found', 404);
    return part;
  }

  private listing(id: string): ListingRow {
    const listing = one<ListingRow>(this.db, 'select * from listings where id = ?', id);
    if (!listing) throw new AuctionError('找不到這筆拍賣。', 'not-found', 404);
    return listing;
  }

  private activeListing(id: string): ListingRow {
    const listing = this.listing(id);
    if (listing.status !== 'active') throw new AuctionError('這筆拍賣已經結束。');
    return listing;
  }

  private requireSeller(listing: ListingRow, sectionId: string): void {
    if (listing.seller_section_id !== sectionId)
      throw new AuctionError('只有上架的 Section 可以做這個操作。', 'forbidden', 403);
  }

  topBid(listingId: string): BidRow | undefined {
    return one<BidRow>(
      this.db,
      "select * from bids where listing_id = ? and status = 'active' order by amount desc limit 1",
      listingId,
    );
  }

  minimumBid(listing: ListingRow): number {
    const top = this.topBid(listing.id);
    return top ? Math.floor(top.amount) + 1 : (listing.start_price ?? 1);
  }

  private notify(sectionId: string, kind: string, title: string, body: string): void {
    run(
      this.db,
      'insert into notices (id, section_id, kind, title, body, created_at) values (?, ?, ?, ?, ?, ?)',
      newId('N'),
      sectionId,
      kind,
      title,
      body,
      this.now(),
    );
  }

  private emit(event: Omit<FeedEvent, 'seq'>): void {
    run(
      this.db,
      'insert into events (type, listing_id, payload_json, created_at) values (?, ?, ?, ?)',
      event.type,
      event.listingId,
      JSON.stringify(event.payload),
      this.now(),
    );
  }

  /** Queues a message to a peer; the sync loop sends it and retries until the peer confirms. */
  private deliver(peerNodeId: string, path: string, body: unknown): void {
    // Several backends may share this database; each sends only the messages it created, signed with its own key.
    run(
      this.db,
      'insert into deliveries (sender_node_id, peer_node_id, path, body_json, next_at) values (?, ?, ?, ?, ?)',
      this.nodeId,
      peerNodeId,
      path,
      JSON.stringify(body),
      this.now(),
    );
  }

  published(listing: ListingRow, part: PartRow): PublishedListing {
    return {
      listingId: listing.id,
      serial: part.serial,
      partNumber: part.part_number,
      name: part.name,
      category: part.category,
      condition: part.condition,
      note: listing.note,
      sellerLabel: this.sectionLabel(listing.seller_section_id),
      sellerFab: this.fabOfSection(listing.seller_section_id),
      currency: listing.currency,
      price: listing.cross_price,
      basis: basisOf(part),
    };
  }

  /**
   * Recomputes the depreciated price and whether other databases may see the listing.
   * Publishes the change on the event feed. The floor price itself never leaves this database.
   */
  private refreshCross(listing: ListingRow, at: Date): ListingRow {
    const part = this.part(listing.serial);
    const price = depreciatedValue(basisOf(part), at);
    const visible =
      listing.status === 'active' && listing.floor_price !== null && price >= listing.floor_price;
    const wasVisible = listing.cross_visible === 1;
    if (price === listing.cross_price && visible === wasVisible) return listing;

    run(
      this.db,
      'update listings set cross_price = ?, cross_visible = ? where id = ?',
      price,
      visible ? 1 : 0,
      listing.id,
    );
    const updated = { ...listing, cross_price: price, cross_visible: visible ? 1 : 0 };
    if (visible) {
      this.emit({
        type: 'listing.upsert',
        listingId: listing.id,
        payload: this.published(updated, part),
      });
    } else if (wasVisible) {
      this.emit({ type: 'listing.remove', listingId: listing.id, payload: { reason: 'hidden' } });
      this.notify(
        listing.seller_section_id,
        'cross-hidden',
        `已對跨國隱藏：${part.name}`,
        `${part.serial}・折舊值 ${money(price, listing.currency)} 低於你們設定的最低價${listing.floor_price === null ? '' : ` ${money(listing.floor_price, listing.currency)}`}，跨國買方已看不到。國內仍在架。`,
      );
    }
    return updated;
  }

  /** Daily job: depreciation moves every month, so listings appear and disappear for other databases. */
  refreshAllCross(): number {
    const at = this.clock();
    return tx(this.db, () => {
      let changed = 0;
      for (const l of all<ListingRow>(this.db, "select * from listings where status = 'active'")) {
        if (this.refreshCross(l, at) !== l) changed++;
      }
      return changed;
    });
  }

  /** Ends a listing and tidies up every bid and offer on it. */
  private close(
    listing: ListingRow,
    status: 'sold' | 'delisted' | 'consumed',
    opts: {
      buyerSectionId?: string;
      buyerNodeId?: string;
      buyerLabel?: string;
      finalPrice?: number;
      winningBidId?: string;
      acceptedOfferId?: string;
    } = {},
  ): void {
    const now = this.now();
    const part = this.part(listing.serial);
    run(
      this.db,
      `update listings set status = ?, closed_at = ?, buyer_section_id = ?, buyer_node_id = ?, buyer_label = ?, final_price = ?, cross_visible = 0 where id = ?`,
      status,
      now,
      opts.buyerSectionId ?? null,
      opts.buyerNodeId ?? null,
      opts.buyerLabel ?? null,
      opts.finalPrice ?? null,
      listing.id,
    );

    const why =
      status === 'sold' ? '已由他人買走' : status === 'consumed' ? '零件已被領用' : '賣方已下架';
    for (const bid of all<BidRow>(
      this.db,
      "select * from bids where listing_id = ? and status in ('active', 'outbid')",
      listing.id,
    )) {
      const won = bid.id === opts.winningBidId;
      run(this.db, 'update bids set status = ? where id = ?', won ? 'won' : 'cancelled', bid.id);
      if (!won && bid.status === 'active') {
        this.notify(
          bid.bidder_section_id,
          'bid-cancelled',
          `${why}：${part.name}`,
          `${part.serial}・你們的出價已取消。`,
        );
      }
    }
    for (const offer of all<OfferRow>(
      this.db,
      "select * from offers where listing_id = ? and status = 'pending'",
      listing.id,
    )) {
      if (offer.id === opts.acceptedOfferId) continue;
      run(
        this.db,
        "update offers set status = 'cancelled', decided_at = ? where id = ?",
        now,
        offer.id,
      );
      const update: OfferUpdate = {
        requestId: offer.request_id,
        offerId: offer.id,
        status: 'cancelled',
        reason: why,
      };
      this.deliver(offer.buyer_node_id, '/federation/offer-updates', update);
    }
    if (listing.cross_visible === 1) {
      const reason: RemoveReason = status;
      this.emit({ type: 'listing.remove', listingId: listing.id, payload: { reason } });
    }
  }

  // ---------------------------------------------------------------- seller commands

  createListing(sectionId: string, req: CreateListingRequest): ListingRow {
    return tx(this.db, () => {
      const part = this.part(req.serial);
      if (part.owner_section_id !== sectionId)
        throw new AuctionError('只能上架自己 Section 名下的零件。', 'forbidden', 403);
      if (part.consumed_at) throw new AuctionError('這個零件已經被領用，不能上架。');
      if (
        one(this.db, "select 1 from listings where serial = ? and status = 'active'", part.serial)
      ) {
        throw new AuctionError('這個零件已經在拍賣中。');
      }
      checkPrices(req.buyoutPrice, req.startPrice ?? null, req.floorPrice ?? null);

      const id = newId('L');
      const currency = this.fabOfSection(sectionId).currency;
      run(
        this.db,
        `insert into listings (id, serial, seller_section_id, currency, start_price, buyout_price, floor_price, note, status, created_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
        id,
        part.serial,
        sectionId,
        currency,
        req.startPrice ?? null,
        req.buyoutPrice,
        req.floorPrice ?? null,
        (req.note ?? '').trim(),
        this.now(),
      );
      const listing = this.refreshCross(this.listing(id), this.clock());
      this.notify(
        sectionId,
        'listed',
        `已上架：${part.name}`,
        `${part.serial}・直購價 ${money(req.buyoutPrice, currency)}。`,
      );
      return listing;
    });
  }

  updateListing(sectionId: string, id: string, req: UpdateListingRequest): void {
    tx(this.db, () => {
      const listing = this.activeListing(id);
      this.requireSeller(listing, sectionId);
      checkPrices(req.buyoutPrice, req.startPrice ?? null, req.floorPrice ?? null);
      const top = this.topBid(id);
      if (top && req.buyoutPrice <= top.amount) {
        throw new AuctionError(
          `直購價必須高於目前最高出價 ${money(top.amount, listing.currency)}。`,
        );
      }
      run(
        this.db,
        'update listings set start_price = ?, buyout_price = ?, floor_price = ? where id = ?',
        req.startPrice ?? null,
        req.buyoutPrice,
        req.floorPrice ?? null,
        id,
      );
      this.refreshCross(this.listing(id), this.clock());
    });
  }

  delist(sectionId: string, id: string): void {
    tx(this.db, () => {
      const listing = this.activeListing(id);
      this.requireSeller(listing, sectionId);
      this.close(listing, 'delisted');
    });
  }

  acceptBid(sectionId: string, id: string): void {
    tx(this.db, () => {
      const listing = this.activeListing(id);
      this.requireSeller(listing, sectionId);
      const top = this.topBid(id);
      if (!top) throw new AuctionError('目前沒有出價可以接受。');
      this.sellDomestic(listing, top.bidder_section_id, top.amount, top.id);
    });
  }

  private sellDomestic(
    listing: ListingRow,
    buyerSectionId: string,
    price: number,
    winningBidId?: string,
  ): void {
    const part = this.part(listing.serial);
    this.close(listing, 'sold', {
      buyerSectionId,
      buyerLabel: this.sectionLabel(buyerSectionId),
      finalPrice: price,
      winningBidId,
    });
    run(
      this.db,
      'update parts set owner_section_id = ? where serial = ?',
      buyerSectionId,
      part.serial,
    );
    const m = money(price, listing.currency);
    this.notify(
      listing.seller_section_id,
      'sold',
      `成交：${part.name}`,
      `${part.serial}・賣給 ${this.sectionLabel(buyerSectionId)}，${m}。`,
    );
    this.notify(
      buyerSectionId,
      'won',
      `買到：${part.name}`,
      `${part.serial}・向 ${this.sectionLabel(listing.seller_section_id)} 購得，${m}。零件已轉到你們 Section 名下。`,
    );
  }

  acceptOffer(sectionId: string, offerId: string): void {
    tx(this.db, () => {
      const offer = one<OfferRow>(this.db, 'select * from offers where id = ?', offerId);
      if (!offer) throw new AuctionError('找不到這筆購買請求。', 'not-found', 404);
      if (offer.status !== 'pending') throw new AuctionError('這筆購買請求已經處理過了。');
      const listing = this.activeListing(offer.listing_id);
      this.requireSeller(listing, sectionId);
      const part = this.part(listing.serial);

      this.close(listing, 'sold', {
        buyerSectionId: offer.buyer_section_id,
        buyerNodeId: offer.buyer_node_id,
        buyerLabel: offer.buyer_label,
        finalPrice: offer.price,
        acceptedOfferId: offer.id,
      });
      run(
        this.db,
        "update offers set status = 'accepted', decided_at = ? where id = ?",
        this.now(),
        offer.id,
      );
      run(
        this.db,
        'update parts set owner_section_id = null, transferred_to = ? where serial = ?',
        `${offer.buyer_node_id}:${offer.buyer_section_id}`,
        part.serial,
      );
      const update: OfferUpdate = {
        requestId: offer.request_id,
        offerId: offer.id,
        status: 'accepted',
        finalPrice: offer.price,
      };
      this.deliver(offer.buyer_node_id, '/federation/offer-updates', update);
      this.notify(
        sectionId,
        'sold',
        `跨國成交：${part.name}`,
        `${part.serial}・賣給 ${offer.buyer_label}，${money(offer.price, listing.currency)}。`,
      );
    });
  }

  rejectOffer(sectionId: string, offerId: string): void {
    tx(this.db, () => {
      const offer = one<OfferRow>(this.db, 'select * from offers where id = ?', offerId);
      if (!offer) throw new AuctionError('找不到這筆購買請求。', 'not-found', 404);
      if (offer.status !== 'pending') throw new AuctionError('這筆購買請求已經處理過了。');
      this.requireSeller(this.listing(offer.listing_id), sectionId);
      run(
        this.db,
        "update offers set status = 'rejected', decided_at = ? where id = ?",
        this.now(),
        offer.id,
      );
      const update: OfferUpdate = {
        requestId: offer.request_id,
        offerId: offer.id,
        status: 'rejected',
      };
      this.deliver(offer.buyer_node_id, '/federation/offer-updates', update);
    });
  }

  /** Called when the inventory system reports a part was taken for use. */
  consumePart(serial: string): void {
    tx(this.db, () => {
      const part = this.part(serial);
      if (part.consumed_at) return;
      run(this.db, 'update parts set consumed_at = ? where serial = ?', this.now(), serial);
      const listing = one<ListingRow>(
        this.db,
        "select * from listings where serial = ? and status = 'active'",
        serial,
      );
      if (!listing) return;
      const bidders = all<BidRow>(
        this.db,
        "select * from bids where listing_id = ? and status = 'active'",
        listing.id,
      );
      const offers = all<OfferRow>(
        this.db,
        "select * from offers where listing_id = ? and status = 'pending'",
        listing.id,
      );
      this.close(listing, 'consumed');
      const cancelled = [
        ...bidders.map((b) => this.sectionLabel(b.bidder_section_id)),
        ...offers.map((o) => o.buyer_label),
      ];
      this.notify(
        listing.seller_section_id,
        'auto-delisted',
        `自動下架：${part.name}`,
        `${part.serial} 已被領用，拍賣自動下架。${cancelled.length ? `${cancelled.join('、')} 的出價或購買請求已取消並通知對方。` : ''}`,
      );
    });
  }

  // ---------------------------------------------------------------- domestic buyer commands

  placeBid(sectionId: string, listingId: string, amount: number): void {
    tx(this.db, () => {
      const listing = this.activeListing(listingId);
      if (listing.seller_section_id === sectionId)
        throw new AuctionError('不能對自己 Section 上架的零件出價。');
      if (!Number.isFinite(amount) || amount <= 0)
        throw new AuctionError('出價必須大於 0。', 'bad-request', 400);
      const minimum = this.minimumBid(listing);
      if (amount < minimum)
        throw new AuctionError(`出價至少要 ${money(minimum, listing.currency)}。`);
      if (amount >= listing.buyout_price) throw new AuctionError('出價已達直購價，請直接直購。');

      const previous = this.topBid(listingId);
      const part = this.part(listing.serial);
      run(
        this.db,
        "update bids set status = 'outbid' where listing_id = ? and status = 'active'",
        listingId,
      );
      run(
        this.db,
        "insert into bids (id, listing_id, bidder_section_id, amount, status, created_at) values (?, ?, ?, ?, 'active', ?)",
        newId('B'),
        listingId,
        sectionId,
        amount,
        this.now(),
      );
      const m = money(amount, listing.currency);
      this.notify(
        listing.seller_section_id,
        'new-bid',
        `新出價：${part.name}`,
        `${part.serial}・${this.sectionLabel(sectionId)} 出價 ${m}。`,
      );
      if (previous && previous.bidder_section_id !== sectionId) {
        this.notify(
          previous.bidder_section_id,
          'outbid',
          `出價被超過：${part.name}`,
          `${part.serial}・目前最高出價 ${m}。`,
        );
      }
    });
  }

  withdrawBid(sectionId: string, bidId: string): void {
    tx(this.db, () => {
      const bid = one<BidRow>(this.db, 'select * from bids where id = ?', bidId);
      if (!bid) throw new AuctionError('找不到這筆出價。', 'not-found', 404);
      if (bid.bidder_section_id !== sectionId)
        throw new AuctionError('只能撤回自己 Section 的出價。', 'forbidden', 403);
      if (bid.status !== 'active') throw new AuctionError('這筆出價已經不是最高出價，不需要撤回。');
      this.activeListing(bid.listing_id);
      run(this.db, "update bids set status = 'withdrawn' where id = ?", bidId);
    });
  }

  buyout(sectionId: string, listingId: string): void {
    tx(this.db, () => {
      const listing = this.activeListing(listingId);
      if (listing.seller_section_id === sectionId)
        throw new AuctionError('不能購買自己 Section 上架的零件。');
      this.sellDomestic(listing, sectionId, listing.buyout_price);
    });
  }

  // ---------------------------------------------------------------- seller side of federation

  /** Another database's buyer asks to buy at the depreciated price. */
  receiveOffer(fromNodeId: string, req: OfferRequest): OfferAccepted {
    return tx(this.db, () => {
      const existing = one<OfferRow>(
        this.db,
        'select * from offers where request_id = ?',
        req.requestId,
      );
      if (existing) {
        if (existing.buyer_node_id !== fromNodeId)
          throw new AuctionError('請求編號重複。', 'bad-request', 400);
        const l = this.listing(existing.listing_id);
        return {
          offerId: existing.id,
          status: 'pending',
          price: existing.price,
          currency: l.currency,
        };
      }
      if (this.isLocalFab(req.buyer.fab.id)) {
        throw new AuctionError('同一個資料庫的廠區應直接在本節點交易。', 'bad-request', 400);
      }
      const found = one<ListingRow>(this.db, 'select * from listings where id = ?', req.listingId);
      if (!found || found.status !== 'active')
        throw new AuctionError('這件零件已經不在架上。', 'not-available', 410);
      const listing = this.refreshCross(found, this.clock());
      if (listing.cross_visible !== 1)
        throw new AuctionError('這件零件目前不開放跨國購買。', 'not-available', 410);
      if (req.price !== listing.cross_price) {
        throw new AuctionError(
          `折舊價已更新為 ${money(listing.cross_price, listing.currency)}，請重新確認。`,
          'price-changed',
          409,
          {
            price: listing.cross_price,
          },
        );
      }
      const part = this.part(listing.serial);
      const id = newId('O');
      run(
        this.db,
        `insert into offers (id, request_id, listing_id, buyer_node_id, buyer_section_id, buyer_label, price, status, created_at)
         values (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        id,
        req.requestId,
        listing.id,
        fromNodeId,
        req.buyer.sectionId,
        req.buyer.label,
        listing.cross_price,
        this.now(),
      );
      this.notify(
        listing.seller_section_id,
        'offer',
        `新的跨國購買請求：${part.name}`,
        `${part.serial}・${req.buyer.label} 以折舊價 ${money(listing.cross_price, listing.currency)} 提出購買。`,
      );
      return {
        offerId: id,
        status: 'pending',
        price: listing.cross_price,
        currency: listing.currency,
      };
    });
  }

  receiveWithdraw(fromNodeId: string, requestId: string): void {
    tx(this.db, () => {
      const offer = one<OfferRow>(this.db, 'select * from offers where request_id = ?', requestId);
      if (!offer || offer.buyer_node_id !== fromNodeId)
        throw new AuctionError('找不到這筆購買請求。', 'not-found', 404);
      if (offer.status !== 'pending') return;
      run(
        this.db,
        "update offers set status = 'withdrawn', decided_at = ? where id = ?",
        this.now(),
        offer.id,
      );
      const listing = this.listing(offer.listing_id);
      const part = this.part(listing.serial);
      this.notify(
        listing.seller_section_id,
        'offer-withdrawn',
        `對方撤回購買請求：${part.name}`,
        `${part.serial}・${offer.buyer_label} 已撤回。`,
      );
    });
  }

  /** The event feed other nodes pull. */
  feed(after: number, limit: number): { events: FeedEvent[]; last: number } {
    const rows = all<{
      seq: number;
      type: FeedEvent['type'];
      listing_id: string;
      payload_json: string;
    }>(
      this.db,
      'select seq, type, listing_id, payload_json from events where seq > ? order by seq limit ?',
      after,
      limit,
    );
    const last = one<{ seq: number | null }>(this.db, 'select max(seq) seq from events')?.seq ?? 0;
    return {
      events: rows.map(
        (r) =>
          ({
            seq: r.seq,
            type: r.type,
            listingId: r.listing_id,
            payload: JSON.parse(r.payload_json),
          }) as FeedEvent,
      ),
      last,
    };
  }

  // ---------------------------------------------------------------- buyer side of federation

  /** Records the offer locally first, so a crash between here and the seller's answer is recoverable. */
  startOutgoingOffer(
    sectionId: string,
    nodeId: string,
    listingId: string,
  ): { row: OutgoingRow; request: OfferRequest } {
    return tx(this.db, () => {
      const remote = one<{ data_json: string }>(
        this.db,
        'select r.data_json from remote_listings r where r.node_id = ? and r.listing_id = ?',
        nodeId,
        listingId,
      );
      if (!remote) throw new AuctionError('這件零件已經不在架上。', 'not-available', 410);
      const open = one(
        this.db,
        "select 1 from outgoing_offers where node_id = ? and listing_id = ? and buyer_section_id = ? and status in ('sending', 'pending')",
        nodeId,
        listingId,
        sectionId,
      );
      if (open) throw new AuctionError('你們已經對這件零件提出購買請求，請等待賣方回覆。');
      const published = JSON.parse(remote.data_json) as PublishedListing;
      const id = newId('R');
      const now = this.now();
      run(
        this.db,
        `insert into outgoing_offers (id, node_id, listing_id, buyer_section_id, price, currency, status, listing_json, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, 'sending', ?, ?, ?)`,
        id,
        nodeId,
        listingId,
        sectionId,
        published.price,
        published.currency,
        remote.data_json,
        now,
        now,
      );
      const request: OfferRequest = {
        requestId: id,
        listingId,
        price: published.price,
        buyer: {
          sectionId,
          label: this.sectionLabel(sectionId),
          fab: this.fabOfSection(sectionId),
        },
      };
      return {
        row: one<OutgoingRow>(this.db, 'select * from outgoing_offers where id = ?', id)!,
        request,
      };
    });
  }

  finishOutgoingOffer(
    id: string,
    result:
      { ok: true; offerId: string } | { ok: false; message: string; code: string; price?: number },
  ): void {
    tx(this.db, () => {
      const now = this.now();
      if (result.ok) {
        run(
          this.db,
          "update outgoing_offers set status = 'pending', remote_offer_id = ?, updated_at = ? where id = ? and status = 'sending'",
          result.offerId,
          now,
          id,
        );
        return;
      }
      run(
        this.db,
        "update outgoing_offers set status = 'failed', reason = ?, updated_at = ? where id = ?",
        result.message,
        now,
        id,
      );
      const row = one<OutgoingRow>(this.db, 'select * from outgoing_offers where id = ?', id);
      if (!row) return;
      if (result.code === 'not-available') {
        run(
          this.db,
          'delete from remote_listings where database_id = (select database_id from peers where node_id = ?) and listing_id = ?',
          row.node_id,
          row.listing_id,
        );
      } else if (result.code === 'price-changed' && result.price !== undefined) {
        const data = JSON.parse(row.listing_json) as PublishedListing;
        run(
          this.db,
          'update remote_listings set data_json = ? where database_id = (select database_id from peers where node_id = ?) and listing_id = ?',
          JSON.stringify({ ...data, price: result.price }),
          row.node_id,
          row.listing_id,
        );
      }
    });
  }

  withdrawOutgoing(sectionId: string, id: string): void {
    tx(this.db, () => {
      const row = one<OutgoingRow>(this.db, 'select * from outgoing_offers where id = ?', id);
      if (!row || row.buyer_section_id !== sectionId)
        throw new AuctionError('找不到這筆購買請求。', 'not-found', 404);
      if (row.status !== 'pending' && row.status !== 'sending')
        throw new AuctionError('這筆購買請求已經結束，不能撤回。');
      run(
        this.db,
        "update outgoing_offers set status = 'withdrawn', updated_at = ? where id = ?",
        this.now(),
        id,
      );
      this.deliver(row.node_id, '/federation/offers/withdraw', { requestId: row.id });
    });
  }

  /** The seller's node tells us how our offer ended. Safe to receive twice. */
  applyOfferUpdate(fromNodeId: string, update: OfferUpdate): void {
    tx(this.db, () => {
      const row = one<OutgoingRow>(
        this.db,
        'select * from outgoing_offers where id = ?',
        update.requestId,
      );
      if (!row || row.node_id !== fromNodeId)
        throw new AuctionError('找不到這筆購買請求。', 'not-found', 404);
      if (row.status === update.status) return;
      if (
        row.status !== 'pending' &&
        row.status !== 'sending' &&
        !(row.status === 'withdrawn' && update.status === 'accepted')
      )
        return;

      const listing = JSON.parse(row.listing_json) as PublishedListing;
      run(
        this.db,
        'update outgoing_offers set status = ?, reason = ?, remote_offer_id = ?, updated_at = ? where id = ?',
        update.status,
        update.reason ?? null,
        update.offerId,
        this.now(),
        row.id,
      );

      if (update.status === 'accepted') {
        const buyerFab = this.fabOfSection(row.buyer_section_id);
        const cost = Math.round(
          convert(listing.basis.acquisitionCost, listing.currency, buyerFab.currency, this.rates),
        );
        run(
          this.db,
          `insert into parts (serial, part_number, name, category, condition, owner_section_id, acquisition_cost, acquired_at, useful_life_months, received_from)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           on conflict(serial) do update set owner_section_id = excluded.owner_section_id, consumed_at = null, transferred_to = null, received_from = excluded.received_from`,
          listing.serial,
          listing.partNumber,
          listing.name,
          listing.category,
          listing.condition,
          row.buyer_section_id,
          cost,
          listing.basis.acquiredAt,
          listing.basis.usefulLifeMonths,
          `${fromNodeId}:${listing.listingId}`,
        );
        run(
          this.db,
          'delete from remote_listings where database_id = (select database_id from peers where node_id = ?) and listing_id = ?',
          fromNodeId,
          listing.listingId,
        );
        this.notify(
          row.buyer_section_id,
          'won',
          `跨國購買成交：${listing.name}`,
          `${listing.serial}・${listing.sellerLabel} 接受了你們的購買請求，${money(update.finalPrice ?? row.price, row.currency)}。零件已轉到你們 Section 名下。`,
        );
      } else if (update.status === 'rejected') {
        this.notify(
          row.buyer_section_id,
          'offer-rejected',
          `購買請求被拒絕：${listing.name}`,
          `${listing.serial}・${listing.sellerLabel} 拒絕了你們的購買請求。`,
        );
      } else {
        this.notify(
          row.buyer_section_id,
          'offer-cancelled',
          `購買請求已取消：${listing.name}`,
          `${listing.serial}・${update.reason ?? '賣方已結束這筆拍賣'}。`,
        );
      }
    });
  }

  /**
   * Applies a page of a peer's event feed to our read-only copy of its listings.
   * The feed belongs to the peer's database, so progress is recorded for every backend of that database.
   */
  applyFeed(fromNodeId: string, databaseId: string, events: FeedEvent[]): void {
    if (!events.length) return;
    tx(this.db, () => {
      const now = this.now();
      for (const e of events) {
        if (e.type === 'listing.upsert') {
          run(
            this.db,
            `insert into remote_listings (database_id, listing_id, node_id, data_json, synced_at) values (?, ?, ?, ?, ?)
             on conflict(database_id, listing_id) do update set node_id = excluded.node_id, data_json = excluded.data_json, synced_at = excluded.synced_at`,
            databaseId,
            e.listingId,
            fromNodeId,
            JSON.stringify(e.payload),
            now,
          );
        } else {
          run(
            this.db,
            'delete from remote_listings where database_id = ? and listing_id = ?',
            databaseId,
            e.listingId,
          );
        }
      }
      run(
        this.db,
        'update peers set last_seq = ? where database_id = ?',
        events[events.length - 1].seq,
        databaseId,
      );
    });
  }

  markNoticesRead(sectionId: string): void {
    run(this.db, 'update notices set read = 1 where section_id = ?', sectionId);
  }
}

function checkPrices(buyout: number, start: number | null, floor: number | null): void {
  const ok = (n: number) => Number.isFinite(n) && n > 0;
  if (!ok(buyout)) throw new AuctionError('直購價必須大於 0。', 'bad-request', 400);
  if (start !== null && !ok(start))
    throw new AuctionError('起標價必須大於 0。', 'bad-request', 400);
  if (floor !== null && !ok(floor))
    throw new AuctionError('最低可接受價格必須大於 0。', 'bad-request', 400);
  if (start !== null && start >= buyout)
    throw new AuctionError('起標價必須低於直購價。', 'bad-request', 400);
}
