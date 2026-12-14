import {
  AuctionError,
  AuctionState,
  acceptHighestBid,
  buyout,
  consumePart,
  createListing,
  delist,
  highestBid,
  placeBid,
  updatePrices,
  withdrawBid,
} from './auction-engine';
import { DEPARTMENTS, FABS, SECTIONS } from './seed';

const NOW = '2026-12-14T06:00:00.000Z';
const TAINAN = 'F18-ETCH-DRY';
const HSINCHU = 'F12-TF-CVD';
const ARIZONA = 'F21-ETCH-DRY';
const KUMAMOTO = 'F23-DIFF-FUR';

function blank(): AuctionState {
  return {
    fabs: FABS,
    departments: DEPARTMENTS,
    sections: SECTIONS,
    parts: [
      {
        serial: 'T-1',
        partNumber: 'DVP-600',
        name: '乾式真空幫浦',
        category: 'vacuum',
        condition: 'new',
        ownerSectionId: TAINAN,
      },
      {
        serial: 'A-1',
        partNumber: 'MFC-1',
        name: '質量流量控制器',
        category: 'gas',
        condition: 'new',
        ownerSectionId: ARIZONA,
      },
    ],
    listings: [],
    bids: [],
    notices: [],
    seq: 1,
  };
}

function listed(): AuctionState {
  return createListing(
    blank(),
    { serial: 'T-1', sellerSectionId: TAINAN, startPrice: 100, buyoutPrice: 200 },
    NOW,
  );
}

const L = (s: AuctionState) => s.listings[0].id;
const noticesFor = (s: AuctionState, section: string) =>
  s.notices.filter((n) => n.sectionId === section);

describe('createListing', () => {
  it('prices the listing in the seller fab currency', () => {
    const s = createListing(
      blank(),
      { serial: 'A-1', sellerSectionId: ARIZONA, buyoutPrice: 1400 },
      NOW,
    );
    expect(s.listings[0].currency).toBe('USD');
    expect(listed().listings[0].currency).toBe('TWD');
  });

  it('only lets the owning section list a part', () => {
    expect(() =>
      createListing(blank(), { serial: 'T-1', sellerSectionId: HSINCHU, buyoutPrice: 200 }, NOW),
    ).toThrow(AuctionError);
  });

  it('allows one active listing per serial', () => {
    expect(() =>
      createListing(listed(), { serial: 'T-1', sellerSectionId: TAINAN, buyoutPrice: 300 }, NOW),
    ).toThrow(/已經在拍賣中/);
  });

  it('refuses a consumed part', () => {
    const s = consumePart(blank(), { serial: 'T-1' }, NOW);
    expect(() =>
      createListing(s, { serial: 'T-1', sellerSectionId: TAINAN, buyoutPrice: 200 }, NOW),
    ).toThrow(/領用/);
  });

  it('requires the start price to be below the buyout', () => {
    expect(() =>
      createListing(
        blank(),
        { serial: 'T-1', sellerSectionId: TAINAN, startPrice: 200, buyoutPrice: 200 },
        NOW,
      ),
    ).toThrow();
  });

  it('has no expiry and charges no fee', () => {
    const l = listed().listings[0];
    expect(Object.keys(l)).not.toContain('expiresAt');
    expect(Object.keys(l)).not.toContain('deposit');
  });
});

describe('placeBid', () => {
  it('needs at least the start price, then more than the top bid', () => {
    let s = listed();
    expect(() =>
      placeBid(s, { listingId: L(s), bidderSectionId: HSINCHU, amount: 99 }, NOW),
    ).toThrow();
    s = placeBid(s, { listingId: L(s), bidderSectionId: HSINCHU, amount: 100 }, NOW);
    expect(() =>
      placeBid(s, { listingId: L(s), bidderSectionId: ARIZONA, amount: 100 }, NOW),
    ).toThrow();
    s = placeBid(s, { listingId: L(s), bidderSectionId: ARIZONA, amount: 120 }, NOW);
    expect(highestBid(s, L(s))?.bidderSectionId).toBe(ARIZONA);
  });

  it('tells the seller and the outbid section', () => {
    let s = listed();
    s = placeBid(s, { listingId: L(s), bidderSectionId: HSINCHU, amount: 100 }, NOW);
    s = placeBid(s, { listingId: L(s), bidderSectionId: ARIZONA, amount: 150 }, NOW);
    expect(noticesFor(s, HSINCHU).map((n) => n.kind)).toEqual(['outbid']);
    expect(noticesFor(s, TAINAN).filter((n) => n.kind === 'new-bid')).toHaveLength(2);
  });

  it('rejects bids from the seller section and bids at the buyout price', () => {
    const s = listed();
    expect(() =>
      placeBid(s, { listingId: L(s), bidderSectionId: TAINAN, amount: 150 }, NOW),
    ).toThrow(/自己/);
    expect(() =>
      placeBid(s, { listingId: L(s), bidderSectionId: HSINCHU, amount: 200 }, NOW),
    ).toThrow(/直購/);
  });

  it('lets a section withdraw its top bid', () => {
    let s = listed();
    s = placeBid(s, { listingId: L(s), bidderSectionId: HSINCHU, amount: 100 }, NOW);
    s = withdrawBid(s, { bidId: s.bids[0].id, sectionId: HSINCHU }, NOW);
    expect(highestBid(s, L(s))).toBeUndefined();
  });
});

describe('closing a listing', () => {
  it('accepting the top bid sells to that section and moves the part', () => {
    let s = listed();
    s = placeBid(s, { listingId: L(s), bidderSectionId: HSINCHU, amount: 100 }, NOW);
    s = placeBid(s, { listingId: L(s), bidderSectionId: KUMAMOTO, amount: 150 }, NOW);
    s = acceptHighestBid(s, { listingId: L(s), sectionId: TAINAN }, NOW);
    expect(s.listings[0]).toMatchObject({
      status: 'sold',
      buyerSectionId: KUMAMOTO,
      finalPrice: 150,
    });
    expect(s.parts.find((p) => p.serial === 'T-1')?.ownerSectionId).toBe(KUMAMOTO);
    expect(s.bids.map((b) => b.status)).toEqual(['cancelled', 'won']);
  });

  it('only the seller can accept, reprice or delist', () => {
    let s = listed();
    s = placeBid(s, { listingId: L(s), bidderSectionId: HSINCHU, amount: 100 }, NOW);
    expect(() => acceptHighestBid(s, { listingId: L(s), sectionId: HSINCHU }, NOW)).toThrow();
    expect(() =>
      updatePrices(s, { listingId: L(s), sectionId: HSINCHU, buyoutPrice: 300 }, NOW),
    ).toThrow();
    expect(() => delist(s, { listingId: L(s), sectionId: HSINCHU }, NOW)).toThrow();
  });

  it('buyout sells at once and cancels other bids with a notice', () => {
    let s = listed();
    s = placeBid(s, { listingId: L(s), bidderSectionId: HSINCHU, amount: 100 }, NOW);
    s = buyout(s, { listingId: L(s), buyerSectionId: ARIZONA }, NOW);
    expect(s.listings[0]).toMatchObject({
      status: 'sold',
      buyerSectionId: ARIZONA,
      finalPrice: 200,
    });
    expect(noticesFor(s, HSINCHU)[0].kind).toBe('bid-cancelled');
    expect(() =>
      placeBid(s, { listingId: L(s), bidderSectionId: KUMAMOTO, amount: 150 }, NOW),
    ).toThrow(/結束/);
  });

  it('a new buyout price must stay above the top bid', () => {
    let s = listed();
    s = placeBid(s, { listingId: L(s), bidderSectionId: HSINCHU, amount: 150 }, NOW);
    expect(() =>
      updatePrices(s, { listingId: L(s), sectionId: TAINAN, buyoutPrice: 150 }, NOW),
    ).toThrow();
    s = updatePrices(s, { listingId: L(s), sectionId: TAINAN, buyoutPrice: 180 }, NOW);
    expect(s.listings[0].buyoutPrice).toBe(180);
  });
});

describe('consumePart', () => {
  it('auto-delists the listing, cancels bids and tells everyone', () => {
    let s = listed();
    s = placeBid(s, { listingId: L(s), bidderSectionId: HSINCHU, amount: 100 }, NOW);
    s = consumePart(s, { serial: 'T-1' }, NOW);
    expect(s.listings[0].status).toBe('consumed');
    expect(s.bids[0].status).toBe('cancelled');
    expect(noticesFor(s, TAINAN)[0].kind).toBe('auto-delisted');
    expect(noticesFor(s, HSINCHU)[0].kind).toBe('auto-delisted');
  });

  it('works on a part that is not listed, and only once', () => {
    const s = consumePart(blank(), { serial: 'A-1' }, NOW);
    expect(s.parts.find((p) => p.serial === 'A-1')?.consumedAt).toBe(NOW);
    expect(consumePart(s, { serial: 'A-1' }, NOW)).toBe(s);
  });
});
