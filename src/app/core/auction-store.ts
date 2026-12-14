import { Injectable, computed, signal } from '@angular/core';
import * as engine from './auction-engine';
import { AuctionError, AuctionState } from './auction-engine';
import { Bid, Fab, Listing, Part, Section, User } from './models';
import {
  DEFAULT_RATES,
  DEFAULT_TARIFFS,
  ExchangeRates,
  LandedCost,
  TariffTable,
  landedCost,
} from './money';
import { USERS, seedState } from './seed';

/** A listing joined with everything the screens show about it. */
export interface ListingView {
  listing: Listing;
  part: Part;
  sellerFab: Fab;
  sellerPath: string;
  sellerDeptSection: string;
  topBid?: Bid;
  minimumBid: number;
  /** The buyout price as it would cost the signed-in section. */
  buyoutCost: LandedCost;
  /** The top bid as it would cost the signed-in section, if there is one. */
  topBidCost?: LandedCost;
}

export type Result = { ok: true } | { ok: false; message: string };

/**
 * Holds the auction state in a signal and runs the engine's commands on it.
 * Data lives in memory only. To connect a real backend, replace `run` with HTTP calls.
 */
@Injectable({ providedIn: 'root' })
export class AuctionStore {
  readonly users = USERS;
  readonly state = signal<AuctionState>(seedState());
  readonly rates = signal<ExchangeRates>(DEFAULT_RATES);
  readonly tariffs = signal<TariffTable>(DEFAULT_TARIFFS);
  readonly currentUser = signal<User>(USERS[0]);

  readonly mySectionId = computed(() => this.currentUser().sectionId);
  readonly mySection = computed<Section>(() =>
    engine.sectionById(this.state(), this.mySectionId()),
  );
  readonly myFab = computed<Fab>(() => engine.fabOf(this.state(), this.mySectionId()));
  readonly myPath = computed(() => engine.sectionPath(this.state(), this.mySectionId()));

  readonly activeListings = computed<ListingView[]>(() =>
    this.state()
      .listings.filter((l) => l.status === 'active')
      .map((l) => this.view(l)),
  );

  readonly myListings = computed<ListingView[]>(() =>
    this.state()
      .listings.filter((l) => l.sellerSectionId === this.mySectionId())
      .sort((a, b) => order(a) - order(b) || b.createdAt.localeCompare(a.createdAt))
      .map((l) => this.view(l)),
  );

  /** My section's most recent bid on each listing, newest first. */
  readonly myBids = computed(() => {
    const state = this.state();
    const mine = state.bids.filter((b) => b.bidderSectionId === this.mySectionId());
    const latest = new Map<string, Bid>();
    for (const bid of mine) {
      const seen = latest.get(bid.listingId);
      if (!seen || bid.createdAt >= seen.createdAt) latest.set(bid.listingId, bid);
    }
    return [...latest.values()]
      .filter((b) => b.status === 'active' || b.status === 'outbid')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((bid) => {
        const view = this.view(engine.listingById(state, bid.listingId));
        return { bid, view, cost: this.costFor(view, bid.amount) };
      })
      .filter((x) => x.view.listing.status === 'active');
  });

  /** Parts my section owns that are not consumed and not already listed. */
  readonly myListableParts = computed<Part[]>(() => {
    const state = this.state();
    return state.parts.filter(
      (p) =>
        p.ownerSectionId === this.mySectionId() &&
        !p.consumedAt &&
        !engine.activeListingForSerial(state, p.serial),
    );
  });

  readonly myNotices = computed(() =>
    this.state().notices.filter((n) => n.sectionId === this.mySectionId()),
  );
  readonly unreadCount = computed(() => this.myNotices().filter((n) => !n.read).length);

  readonly partNumbers = computed(() =>
    [...new Set(this.state().parts.map((p) => p.partNumber))].sort(),
  );

  view(listing: Listing): ListingView {
    const state = this.state();
    const part = engine.partBySerial(state, listing.serial);
    const sellerFab = engine.fabOf(state, listing.sellerSectionId);
    const buyerFab = this.myFab();
    const topBid = engine.highestBid(state, listing.id);
    const cost = (price: number) =>
      landedCost(price, sellerFab, buyerFab, part.category, this.rates(), this.tariffs());
    return {
      listing,
      part,
      sellerFab,
      sellerPath: engine.sectionPath(state, listing.sellerSectionId),
      sellerDeptSection: `${engine.departmentOf(state, listing.sellerSectionId).name} › ${engine.sectionById(state, listing.sellerSectionId).name}`,
      topBid,
      minimumBid: listing.status === 'active' ? engine.minimumNextBid(state, listing.id) : 0,
      buyoutCost: cost(listing.buyoutPrice),
      topBidCost: topBid ? cost(topBid.amount) : undefined,
    };
  }

  /** What an amount on this listing costs the signed-in section, with duty. */
  costFor(view: ListingView, amount: number): LandedCost {
    return landedCost(
      amount,
      view.sellerFab,
      this.myFab(),
      view.part.category,
      this.rates(),
      this.tariffs(),
    );
  }

  sectionPath(sectionId: string): string {
    return engine.sectionPath(this.state(), sectionId);
  }

  switchUser(userId: string): void {
    const user = this.users.find((u) => u.id === userId);
    if (user) this.currentUser.set(user);
  }

  // ------------------------------------------------------------ commands

  list(input: Omit<engine.CreateListingInput, 'sellerSectionId'>): Result {
    return this.run((s, now) =>
      engine.createListing(s, { ...input, sellerSectionId: this.mySectionId() }, now),
    );
  }

  bid(listingId: string, amount: number): Result {
    return this.run((s, now) =>
      engine.placeBid(s, { listingId, bidderSectionId: this.mySectionId(), amount }, now),
    );
  }

  buy(listingId: string): Result {
    return this.run((s, now) =>
      engine.buyout(s, { listingId, buyerSectionId: this.mySectionId() }, now),
    );
  }

  withdraw(bidId: string): Result {
    return this.run((s, now) =>
      engine.withdrawBid(s, { bidId, sectionId: this.mySectionId() }, now),
    );
  }

  accept(listingId: string): Result {
    return this.run((s, now) =>
      engine.acceptHighestBid(s, { listingId, sectionId: this.mySectionId() }, now),
    );
  }

  reprice(listingId: string, buyoutPrice: number, startPrice?: number): Result {
    return this.run((s, now) =>
      engine.updatePrices(
        s,
        { listingId, sectionId: this.mySectionId(), buyoutPrice, startPrice },
        now,
      ),
    );
  }

  delist(listingId: string): Result {
    return this.run((s, now) =>
      engine.delist(s, { listingId, sectionId: this.mySectionId() }, now),
    );
  }

  /** Stands in for the inventory system telling us a part was taken for use. */
  consume(serial: string): Result {
    return this.run((s, now) => engine.consumePart(s, { serial }, now));
  }

  markAllRead(): void {
    this.state.update((s) => engine.markNoticesRead(s, this.mySectionId()));
  }

  private run(command: (state: AuctionState, now: string) => AuctionState): Result {
    try {
      this.state.update((s) => command(s, new Date().toISOString()));
      return { ok: true };
    } catch (err) {
      if (err instanceof AuctionError) return { ok: false, message: err.message };
      throw err;
    }
  }
}

function order(l: Listing): number {
  return l.status === 'active' ? 0 : 1;
}
