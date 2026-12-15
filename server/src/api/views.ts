import type {
  CrossListingView,
  DomesticListingView,
  IncomingOfferView,
  ListablePartView,
  ListingsResponse,
  MineResponse,
  MyBidView,
  MyListingView,
  NoticeView,
  OutgoingOfferView,
  PeerStatus,
  SessionView,
} from '../../../shared/api';
import type { User } from '../../../shared/models';
import {
  depreciatedValue,
  landedCost,
  monthFallingBelow,
  type TariffTable,
} from '../../../shared/money';
import { all, one } from '../db';
import {
  basisOf,
  type Auction,
  type BidRow,
  type ListingRow,
  type OfferRow,
  type OutgoingRow,
  type PartRow,
} from '../domain/auction';
import type { PublishedListing } from '../federation/protocol';

/** Builds what the frontend shows for one signed-in section. Reads only this node's database. */
export class Views {
  constructor(
    private readonly auction: Auction,
    private readonly tariffs: TariffTable,
    private readonly peerIds: string[],
  ) {}

  private get db() {
    return this.auction.db;
  }

  session(user: User): SessionView {
    const users = all<User>(
      this.db,
      'select id, name, section_id sectionId from users order by id',
    );
    const peers = all<{
      node_id: string;
      url: string;
      same_database: number;
      last_seq: number;
      last_ok_at: string | null;
      last_error: string | null;
    }>(
      this.db,
      'select node_id, url, same_database, last_seq, last_ok_at, last_error from peers order by node_id',
    );
    const mine = peers.filter((p) => this.peerIds.includes(p.node_id));
    return {
      nodeId: this.auction.nodeId,
      user,
      sectionLabel: this.auction.sectionLabel(user.sectionId),
      fab: this.auction.fabOfSection(user.sectionId),
      database: { id: this.auction.databaseId, fabs: this.auction.fabs() },
      users: users.map((u) => ({ ...u, label: this.auction.sectionLabel(u.sectionId) })),
      rates: this.auction.rates,
      tariffs: this.tariffs,
      peers: mine.map<PeerStatus>((p) => ({
        nodeId: p.node_id,
        url: p.url,
        sameDatabase: p.same_database === 1,
        lastSeq: p.last_seq,
        lastOkAt: p.last_ok_at,
        lastError: p.last_error,
      })),
    };
  }

  listings(sectionId: string): ListingsResponse {
    const at = this.auction.clock();
    const viewerFab = this.auction.fabOfSection(sectionId);

    const rows = all<ListingRow & PartRow>(
      this.db,
      "select l.*, p.part_number, p.name, p.category, p.condition, p.acquisition_cost, p.acquired_at, p.useful_life_months from listings l join parts p on p.serial = l.serial where l.status = 'active' order by l.created_at desc",
    );
    const domestic = rows.map<DomesticListingView>((r) => {
      const top = this.auction.topBid(r.id);
      return {
        kind: 'domestic',
        id: r.id,
        serial: r.serial,
        partNumber: r.part_number,
        name: r.name,
        category: r.category,
        condition: r.condition,
        note: r.note,
        sellerLabel: this.auction.sectionLabel(r.seller_section_id),
        sellerFab: this.auction.fabOfSection(r.seller_section_id),
        mine: r.seller_section_id === sectionId,
        currency: r.currency,
        startPrice: r.start_price,
        buyoutPrice: r.buyout_price,
        topBid: top
          ? {
              amount: top.amount,
              bidderLabel: this.auction.sectionLabel(top.bidder_section_id),
              mine: top.bidder_section_id === sectionId,
            }
          : null,
        minimumBid: this.auction.minimumBid(r),
        depreciation: depreciatedValue(basisOf(r), at),
        createdAt: r.created_at,
      };
    });

    const remote = all<{
      node_id: string;
      listing_id: string;
      data_json: string;
      synced_at: string;
    }>(
      this.db,
      "select r.* from remote_listings r where r.database_id <> (select value from meta where key = 'database_id')",
    );
    const open = all<{
      id: string;
      node_id: string;
      listing_id: string;
      status: OutgoingRow['status'];
    }>(
      this.db,
      "select id, node_id, listing_id, status from outgoing_offers where buyer_section_id = ? and status in ('sending', 'pending')",
      sectionId,
    );
    const cross = remote.map<CrossListingView>((r) => {
      const p = JSON.parse(r.data_json) as PublishedListing;
      const mine = open.find((o) => o.node_id === r.node_id && o.listing_id === r.listing_id);
      return {
        kind: 'cross',
        nodeId: r.node_id,
        listingId: p.listingId,
        serial: p.serial,
        partNumber: p.partNumber,
        name: p.name,
        category: p.category,
        condition: p.condition,
        note: p.note,
        sellerLabel: p.sellerLabel,
        sellerFab: p.sellerFab,
        currency: p.currency,
        price: p.price,
        basis: p.basis,
        cost: landedCost(
          p.price,
          p.sellerFab,
          viewerFab,
          p.category,
          this.auction.rates,
          this.tariffs,
        ),
        myOffer: mine ? { id: mine.id, status: mine.status } : null,
        syncedAt: r.synced_at,
      };
    });
    return { domestic, cross };
  }

  mine(sectionId: string): MineResponse {
    const at = this.auction.clock();
    const viewerFab = this.auction.fabOfSection(sectionId);

    const listings = all<ListingRow & PartRow>(
      this.db,
      `select l.*, p.part_number, p.name, p.category, p.condition, p.acquisition_cost, p.acquired_at, p.useful_life_months
       from listings l join parts p on p.serial = l.serial where l.seller_section_id = ?
       order by case l.status when 'active' then 0 else 1 end, coalesce(l.closed_at, l.created_at) desc limit 100`,
      sectionId,
    ).map<MyListingView>((r) => {
      const top = r.status === 'active' ? this.auction.topBid(r.id) : undefined;
      const pending =
        one<{ n: number }>(
          this.db,
          "select count(*) n from offers where listing_id = ? and status = 'pending'",
          r.id,
        )?.n ?? 0;
      return {
        id: r.id,
        serial: r.serial,
        partNumber: r.part_number,
        name: r.name,
        category: r.category,
        condition: r.condition,
        status: r.status,
        currency: r.currency,
        startPrice: r.start_price,
        buyoutPrice: r.buyout_price,
        floorPrice: r.floor_price,
        topBid: top
          ? { amount: top.amount, bidderLabel: this.auction.sectionLabel(top.bidder_section_id) }
          : null,
        crossPrice: r.status === 'active' ? depreciatedValue(basisOf(r), at) : r.cross_price,
        crossVisible: r.cross_visible === 1,
        crossHiddenFrom:
          r.status === 'active' && r.cross_visible === 1 && r.floor_price !== null
            ? monthFallingBelow(basisOf(r), r.floor_price, at)
            : null,
        pendingOffers: pending,
        closedAt: r.closed_at,
        buyerLabel: r.buyer_label,
        finalPrice: r.final_price,
      };
    });

    const incomingOffers = all<
      OfferRow & { serial: string; name: string; currency: ListingRow['currency'] }
    >(
      this.db,
      `select o.*, l.serial, p.name, l.currency from offers o join listings l on l.id = o.listing_id join parts p on p.serial = l.serial
       where l.seller_section_id = ? and o.status = 'pending' and l.status = 'active' order by o.created_at desc`,
      sectionId,
    ).map<IncomingOfferView>((o) => ({
      id: o.id,
      listingId: o.listing_id,
      serial: o.serial,
      name: o.name,
      buyerLabel: o.buyer_label,
      price: o.price,
      currency: o.currency,
      createdAt: o.created_at,
      topBidAmount: this.auction.topBid(o.listing_id)?.amount ?? null,
    }));

    const bidRows = all<BidRow>(
      this.db,
      `select b.* from bids b join listings l on l.id = b.listing_id
       where b.bidder_section_id = ? and b.status in ('active', 'outbid') and l.status = 'active' order by b.created_at desc`,
      sectionId,
    );
    const seen = new Set<string>();
    const bids: MyBidView[] = [];
    for (const b of bidRows) {
      if (seen.has(b.listing_id)) continue;
      seen.add(b.listing_id);
      const l = one<ListingRow & PartRow>(
        this.db,
        'select l.*, p.part_number, p.name from listings l join parts p on p.serial = l.serial where l.id = ?',
        b.listing_id,
      )!;
      bids.push({
        id: b.id,
        listingId: l.id,
        serial: l.serial,
        partNumber: l.part_number,
        name: l.name,
        sellerLabel: this.auction.sectionLabel(l.seller_section_id),
        amount: b.amount,
        currency: l.currency,
        status: b.status === 'active' ? 'active' : 'outbid',
        topAmount: this.auction.topBid(l.id)?.amount ?? b.amount,
        minimumBid: this.auction.minimumBid(l),
      });
    }

    const outgoingOffers = all<OutgoingRow>(
      this.db,
      'select * from outgoing_offers where buyer_section_id = ? order by updated_at desc limit 50',
      sectionId,
    ).map<OutgoingOfferView>((o) => {
      const p = JSON.parse(o.listing_json) as PublishedListing;
      return {
        id: o.id,
        nodeId: o.node_id,
        listingId: o.listing_id,
        serial: p.serial,
        partNumber: p.partNumber,
        name: p.name,
        category: p.category,
        condition: p.condition,
        sellerLabel: p.sellerLabel,
        price: o.price,
        currency: o.currency,
        cost: landedCost(
          o.price,
          p.sellerFab,
          viewerFab,
          p.category,
          this.auction.rates,
          this.tariffs,
        ),
        status: o.status,
        reason: o.reason,
        updatedAt: o.updated_at,
      };
    });

    const listableParts = all<PartRow>(
      this.db,
      `select * from parts p where owner_section_id = ? and consumed_at is null
       and not exists (select 1 from listings l where l.serial = p.serial and l.status = 'active') order by part_number, serial`,
      sectionId,
    ).map<ListablePartView>((p) => ({
      serial: p.serial,
      partNumber: p.part_number,
      name: p.name,
      category: p.category,
      condition: p.condition,
      currency: viewerFab.currency,
      basis: basisOf(p),
      depreciation: depreciatedValue(basisOf(p), at),
    }));

    const notices = all<{
      id: string;
      kind: string;
      title: string;
      body: string;
      created_at: string;
      read: number;
    }>(
      this.db,
      'select * from notices where section_id = ? order by created_at desc limit 50',
      sectionId,
    ).map<NoticeView>((n) => ({
      id: n.id,
      kind: n.kind,
      title: n.title,
      body: n.body,
      createdAt: n.created_at,
      read: n.read === 1,
    }));

    return { listings, incomingOffers, bids, outgoingOffers, listableParts, notices };
  }
}
