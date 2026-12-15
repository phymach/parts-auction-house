import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { all, one, openDb, run } from '../src/db';
import { Auction, AuctionError } from '../src/domain/auction';
import type { OfferRequest } from '../src/federation/protocol';
import { generateKeyPair } from '../src/federation/signing';
import { DEMO_NODES, FABS, demoConfig } from '../demo/demo-org';
import { TODAY } from './helpers';

/** One node (台南 Fab 18 on its own database) driven directly, without HTTP. */
let clock = TODAY;
let a: Auction;

const tw18 = DEMO_NODES.find((n) => n.nodeId === 'tw18')!;
const WANG = 'F18-ETCH-DRY';
const LIN = 'F18-TF-CVD';

beforeEach(() => {
  clock = TODAY;
  const config = demoConfig(tw18, {
    databaseFile: ':memory:',
    privateKey: generateKeyPair().privateKey,
    publicKeys: {},
    urlOf: () => 'http://x',
  });
  config.peers = [{ nodeId: 'us', url: 'http://us', publicKey: generateKeyPair().publicKey }];
  config.seedListings = [];
  a = new Auction(openDb(':memory:'), 'tw18', config.rates, () => clock);
  a.seed(config);
});

afterEach(() => a.db.close());

const events = () =>
  all<{ type: string; payload_json: string }>(
    a.db,
    'select type, payload_json from events order by seq',
  );
const offerFromUs = (listingId: string, price: number, requestId = 'R-1'): OfferRequest => ({
  requestId,
  listingId,
  price,
  buyer: {
    sectionId: 'F21-ETCH-DRY',
    label: '亞利桑那 Fab 21 › 蝕刻工程部 › 乾蝕刻設備課',
    fab: FABS.F21,
  },
});

describe('domestic trading (same database)', () => {
  it('prices in the fab currency, no fees, no expiry', () => {
    const l = a.createListing(WANG, { serial: 'T18-003356', buyoutPrice: 195000 });
    expect(l.currency).toBe('TWD');
    expect(Object.keys(l)).not.toContain('expires_at');
  });

  it('only the owning section can list, and one listing per part', () => {
    expect(() => a.createListing(LIN, { serial: 'T18-003356', buyoutPrice: 1 })).toThrow(
      AuctionError,
    );
    a.createListing(WANG, { serial: 'T18-003356', buyoutPrice: 195000 });
    expect(() => a.createListing(WANG, { serial: 'T18-003356', buyoutPrice: 195000 })).toThrow(
      /已經在拍賣中/,
    );
  });

  it('bids must rise, cannot reach the buyout, and buyout moves the part', () => {
    const l = a.createListing(WANG, {
      serial: 'T18-003356',
      startPrice: 150000,
      buyoutPrice: 195000,
    });
    expect(() => a.placeBid(LIN, l.id, 100)).toThrow(/至少/);
    a.placeBid(LIN, l.id, 150000);
    expect(() => a.placeBid(LIN, l.id, 195000)).toThrow(/直購/);
    expect(() => a.placeBid(WANG, l.id, 160000)).toThrow(/自己/);
    a.buyout(LIN, l.id);
    expect(
      one<{ owner_section_id: string }>(
        a.db,
        "select owner_section_id from parts where serial = 'T18-003356'",
      )?.owner_section_id,
    ).toBe(LIN);
  });

  it('consuming a listed part delists it and tells the bidders', () => {
    const l = a.createListing(WANG, {
      serial: 'T18-003356',
      startPrice: 150000,
      buyoutPrice: 195000,
    });
    a.placeBid(LIN, l.id, 160000);
    a.consumePart('T18-003356');
    expect(
      one<{ status: string }>(a.db, 'select status from listings where id = ?', l.id)?.status,
    ).toBe('consumed');
    expect(
      all<{ kind: string }>(a.db, 'select kind from notices where section_id = ?', LIN).map(
        (n) => n.kind,
      ),
    ).toContain('bid-cancelled');
  });
});

describe('cross-border visibility', () => {
  it('is off without a floor price, and nothing is published', () => {
    a.createListing(WANG, { serial: 'T18-003356', buyoutPrice: 195000 });
    expect(events()).toHaveLength(0);
  });

  it('publishes the depreciated price, never the floor', () => {
    const l = a.createListing(WANG, {
      serial: 'T18-003356',
      buyoutPrice: 195000,
      floorPrice: 140000,
    });
    // 300,000 over 72 months, 33 months used (2024-03 → 2026-12)
    expect(l.cross_price).toBe(162500);
    const [e] = events();
    expect(e.type).toBe('listing.upsert');
    expect(JSON.parse(e.payload_json).price).toBe(162500);
    expect(e.payload_json).not.toContain('140000');
    expect(e.payload_json).not.toMatch(/floor|195000/);
  });

  it('stays hidden when the value is already below the floor', () => {
    const l = a.createListing(WANG, {
      serial: 'T18-006041',
      buyoutPrice: 22000,
      floorPrice: 12000,
    });
    expect(l.cross_visible).toBe(0);
    expect(events()).toHaveLength(0);
  });

  it('hides itself once depreciation drops the value below the floor', () => {
    a.createListing(WANG, { serial: 'T18-003356', buyoutPrice: 195000, floorPrice: 140000 });
    // 39 of 72 months used → 137,500, below the 140,000 floor
    clock = new Date('2027-06-02T00:00:00Z');
    a.refreshAllCross();
    expect(events().map((e) => e.type)).toEqual(['listing.upsert', 'listing.remove']);
    expect(
      all<{ kind: string }>(a.db, 'select kind from notices where section_id = ?', WANG).map(
        (n) => n.kind,
      ),
    ).toContain('cross-hidden');
  });
});

describe('offers from another database', () => {
  it('must match the current depreciated price', () => {
    const l = a.createListing(WANG, {
      serial: 'T18-003356',
      buyoutPrice: 195000,
      floorPrice: 140000,
    });
    try {
      a.receiveOffer('us', offerFromUs(l.id, 100));
      expect.unreachable();
    } catch (err) {
      expect((err as AuctionError).code).toBe('price-changed');
      expect((err as AuctionError).extra.price).toBe(162500);
    }
  });

  it('are refused when the listing is not open cross-border', () => {
    const l = a.createListing(WANG, { serial: 'T18-003356', buyoutPrice: 195000 });
    expect(() => a.receiveOffer('us', offerFromUs(l.id, 162500))).toThrow(/不開放跨國/);
  });

  it('are idempotent by request id', () => {
    const l = a.createListing(WANG, {
      serial: 'T18-003356',
      buyoutPrice: 195000,
      floorPrice: 140000,
    });
    const first = a.receiveOffer('us', offerFromUs(l.id, 162500));
    const again = a.receiveOffer('us', offerFromUs(l.id, 162500));
    expect(again.offerId).toBe(first.offerId);
  });

  it('reject a buyer that claims a fab of this database', () => {
    const l = a.createListing(WANG, {
      serial: 'T18-003356',
      buyoutPrice: 195000,
      floorPrice: 140000,
    });
    const req = {
      ...offerFromUs(l.id, 162500),
      buyer: { sectionId: LIN, label: 'x', fab: FABS.F18 },
    };
    expect(() => a.receiveOffer('us', req)).toThrow(/同一個資料庫/);
  });

  it('accepting one sells the part out, cancels bids and other offers, and queues the answers', () => {
    const l = a.createListing(WANG, {
      serial: 'T18-003356',
      startPrice: 150000,
      buyoutPrice: 195000,
      floorPrice: 140000,
    });
    a.placeBid(LIN, l.id, 170000);
    const o1 = a.receiveOffer('us', offerFromUs(l.id, 162500, 'R-1'));
    a.receiveOffer('us', offerFromUs(l.id, 162500, 'R-2'));
    a.acceptOffer(WANG, o1.offerId);

    const listing = one<{ status: string; buyer_node_id: string; final_price: number }>(
      a.db,
      'select * from listings where id = ?',
      l.id,
    )!;
    expect(listing).toMatchObject({ status: 'sold', buyer_node_id: 'us', final_price: 162500 });
    expect(
      one<{ owner_section_id: string | null; transferred_to: string }>(
        a.db,
        "select * from parts where serial = 'T18-003356'",
      ),
    ).toMatchObject({
      owner_section_id: null,
      transferred_to: 'us:F21-ETCH-DRY',
    });
    const queued = all<{ body_json: string }>(a.db, 'select body_json from deliveries').map((d) =>
      JSON.parse(d.body_json),
    );
    expect(queued.map((q) => [q.requestId, q.status]).sort()).toEqual([
      ['R-1', 'accepted'],
      ['R-2', 'cancelled'],
    ]);
    expect(events().at(-1)?.type).toBe('listing.remove');
    expect(
      all<{ kind: string }>(a.db, 'select kind from notices where section_id = ?', LIN).map(
        (n) => n.kind,
      ),
    ).toContain('bid-cancelled');
  });
});

describe('buyer side', () => {
  it('receiving an accepted offer adds the part, cost converted to our currency', () => {
    run(
      a.db,
      "insert into remote_listings (database_id, node_id, listing_id, data_json, synced_at) values ('db-us', 'us', 'L-x', ?, ?)",
      JSON.stringify({
        listingId: 'L-x',
        serial: 'A21-1',
        partNumber: 'MFC',
        name: '質量流量控制器',
        category: 'gas',
        condition: 'new',
        note: '',
        sellerLabel: 'Arizona',
        sellerFab: FABS.F21,
        currency: 'USD',
        price: 900,
        basis: { acquisitionCost: 1800, acquiredAt: '2024-06-01', usefulLifeMonths: 60 },
      }),
      TODAY.toISOString(),
    );
    const { row } = a.startOutgoingOffer(WANG, 'us', 'L-x');
    a.finishOutgoingOffer(row.id, { ok: true, offerId: 'O-1' });
    a.applyOfferUpdate('us', {
      requestId: row.id,
      offerId: 'O-1',
      status: 'accepted',
      finalPrice: 900,
    });
    a.applyOfferUpdate('us', {
      requestId: row.id,
      offerId: 'O-1',
      status: 'accepted',
      finalPrice: 900,
    });

    const part = one<{ owner_section_id: string; acquisition_cost: number }>(
      a.db,
      "select * from parts where serial = 'A21-1'",
    )!;
    expect(part).toMatchObject({ owner_section_id: WANG, acquisition_cost: 57600 });
    expect(all(a.db, "select * from notices where kind = 'won'")).toHaveLength(1);
  });

  it('only the seller node may answer an offer', () => {
    run(
      a.db,
      "insert into remote_listings (database_id, node_id, listing_id, data_json, synced_at) values ('db-us', 'us', 'L-y', ?, '')",
      JSON.stringify({ price: 1, currency: 'USD' }),
    );
    const { row } = a.startOutgoingOffer(WANG, 'us', 'L-y');
    expect(() =>
      a.applyOfferUpdate('jp', { requestId: row.id, offerId: 'O', status: 'accepted' }),
    ).toThrow();
  });
});
