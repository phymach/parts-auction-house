import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ListingsResponse, MineResponse, SessionView } from '../../shared/api';
import { all, one } from '../src/db';
import { api, type Cluster, startCluster } from './helpers';

/** Five backends, four databases, real HTTP between them, no central service. */
let c: Cluster;

beforeAll(async () => {
  c = await startCluster();
  await c.settle();
}, 30_000);

afterAll(async () => c?.close());

const listingsFor = async (node: string, user: string) =>
  (await api<ListingsResponse>(c.url[node], user, 'GET', '/api/listings')).body;
const mineFor = async (node: string, user: string) =>
  (await api<MineResponse>(c.url[node], user, 'GET', '/api/mine')).body;

describe('same database detection', () => {
  it('two backends on one database recognise each other and trade as domestic', async () => {
    const session = (await api<SessionView>(c.url.tw18, 'wang', 'GET', '/api/session')).body;
    expect(session.database.fabs.map((f) => f.id).sort()).toEqual(['F12', 'F18']);
    expect(session.peers.find((p) => p.nodeId === 'tw12')?.sameDatabase).toBe(true);
    expect(session.peers.filter((p) => p.sameDatabase)).toHaveLength(1);

    const { domestic, cross } = await listingsFor('tw18', 'wang');
    expect(domestic.map((l) => l.serial)).toContain('H12-007731');
    expect(cross.map((l) => l.serial)).not.toContain('H12-007731');
  });

  it('a different database in the same country is cross-border, but with no duty', async () => {
    const { cross } = await listingsFor('tw18', 'wang');
    const taichung = cross.find((l) => l.serial === 'C15-002031')!;
    expect(taichung.cost.rate).toBe(0);
    const arizona = cross.find((l) => l.serial === 'A21-004817')!;
    expect(arizona.cost.rate).toBe(0.05);
    expect(arizona.price).toBe(900);
    expect(arizona.cost.total).toBeCloseTo(900 * 32 * 1.05);
  });
});

describe('what other databases can see', () => {
  it('only listings whose depreciated value is at or above the floor', async () => {
    const serials = (await listingsFor('tw18', 'wang')).cross.map((l) => l.serial).sort();
    expect(serials).toContain('A21-004817');
    expect(serials).not.toContain('A21-004818'); // value 30 < floor 900
    expect(serials).not.toContain('T18-006041'); // own database anyway
  });

  it('never the floor price, the domestic prices or the bids', () => {
    const copies = all<{ data_json: string }>(
      c.nodes.tw18.db,
      'select data_json from remote_listings',
    );
    expect(copies.length).toBeGreaterThan(0);
    for (const row of copies) expect(row.data_json).not.toMatch(/floor|buyout|startPrice|bid/i);
  });

  it('a database served by two backends shows each listing once', async () => {
    const serials = (await listingsFor('us', 'mlee')).cross.map((l) => l.serial);
    expect(serials.filter((s) => s === 'T18-003356')).toHaveLength(1);
    expect(serials).toContain('H12-007731');
  });

  it('peers without a valid signature are turned away', async () => {
    const res = await fetch(`${c.url.us}/federation/events?after=0`, {
      headers: {
        'x-node-id': 'tw18',
        'x-timestamp': new Date().toISOString(),
        'x-signature': 'AAAA',
      },
    });
    expect(res.status).toBe(401);
    const anon = await fetch(`${c.url.us}/federation/events?after=0`);
    expect(anon.status).toBe(401);
  });
});

describe('a cross-border purchase, end to end', () => {
  it('tw18 offers on an Arizona part, Arizona accepts, the part moves to Tainan', async () => {
    const target = (await listingsFor('tw18', 'wang')).cross.find(
      (l) => l.serial === 'A21-004817',
    )!;

    const sent = await api<{ id: string; status: string }>(
      c.url.tw18,
      'wang',
      'POST',
      `/api/cross/${target.nodeId}/${target.listingId}/offer`,
      {},
    );
    expect(sent.status).toBe(200);
    expect(sent.body.status).toBe('pending');

    const again = await api(
      c.url.tw18,
      'wang',
      'POST',
      `/api/cross/${target.nodeId}/${target.listingId}/offer`,
      {},
    );
    expect(again.status).toBe(409);

    const seller = await mineFor('us', 'mlee');
    const incoming = seller.incomingOffers.find((o) => o.serial === 'A21-004817')!;
    expect(incoming.buyerLabel).toBe('台南 Fab 18 › 蝕刻工程部 › 乾蝕刻設備課');
    expect(incoming.price).toBe(900);

    expect(
      (await api(c.url.us, 'mlee', 'POST', `/api/offers/${incoming.id}/accept`, {})).status,
    ).toBe(200);
    await c.settle();

    const buyer = await mineFor('tw18', 'wang');
    expect(buyer.outgoingOffers.find((o) => o.serial === 'A21-004817')?.status).toBe('accepted');
    expect(buyer.listableParts.map((p) => p.serial)).toContain('A21-004817');
    expect(buyer.notices.map((n) => n.kind)).toContain('won');
    expect((await listingsFor('tw18', 'wang')).cross.map((l) => l.serial)).not.toContain(
      'A21-004817',
    );
    expect(
      one(c.nodes.us.db, "select owner_section_id from parts where serial = 'A21-004817'"),
    ).toEqual({ owner_section_id: null });
  });

  it('the seller rejecting tells the buyer', async () => {
    const target = (await listingsFor('tw18', 'wang')).cross.find(
      (l) => l.serial === 'C15-001204',
    )!;
    await api(
      c.url.tw18,
      'wang',
      'POST',
      `/api/cross/${target.nodeId}/${target.listingId}/offer`,
      {},
    );
    const incoming = (await mineFor('tw2', 'huang')).incomingOffers.find(
      (o) => o.serial === 'C15-001204',
    )!;
    await api(c.url.tw2, 'huang', 'POST', `/api/offers/${incoming.id}/reject`, {});
    await c.settle();
    expect(
      (await mineFor('tw18', 'wang')).outgoingOffers.find((o) => o.serial === 'C15-001204')?.status,
    ).toBe('rejected');
  });

  it('the part being used at the seller cancels the offer and removes the listing', async () => {
    const target = (await listingsFor('tw18', 'wang')).cross.find(
      (l) => l.serial === 'J23-000377',
    )!;
    await api(
      c.url.tw18,
      'wang',
      'POST',
      `/api/cross/${target.nodeId}/${target.listingId}/offer`,
      {},
    );
    await api(c.url.jp, 'sato', 'POST', '/api/demo/consume', { serial: 'J23-000377' });
    await c.settle();
    const buyer = await mineFor('tw18', 'wang');
    expect(buyer.outgoingOffers.find((o) => o.serial === 'J23-000377')?.status).toBe('cancelled');
    expect((await listingsFor('tw18', 'wang')).cross.map((l) => l.serial)).not.toContain(
      'J23-000377',
    );
  });

  it('a buyer can withdraw, and the seller sees it', async () => {
    const target = (await listingsFor('us', 'mlee')).cross.find((l) => l.serial === 'J23-000145')!;
    const sent = await api<{ id: string }>(
      c.url.us,
      'mlee',
      'POST',
      `/api/cross/${target.nodeId}/${target.listingId}/offer`,
      {},
    );
    await api(c.url.us, 'mlee', 'POST', `/api/outgoing-offers/${sent.body.id}/withdraw`, {});
    await c.settle();
    expect((await mineFor('jp', 'suzuki')).incomingOffers.map((o) => o.serial)).not.toContain(
      'J23-000145',
    );
  });

  it('a seller node that is down only blocks its own listings', async () => {
    const target = (await listingsFor('tw18', 'wang')).cross.find((l) => l.nodeId === 'tw2')!;
    await c.nodes.tw2.app.close();
    const res = await api<{ message: string }>(
      c.url.tw18,
      'wang',
      'POST',
      `/api/cross/${target.nodeId}/${target.listingId}/offer`,
      {},
    );
    expect(res.status).toBe(502);
    expect(res.body.message).toMatch(/暫時無法連線/);
    expect((await listingsFor('tw18', 'wang')).cross.some((l) => l.nodeId === 'jp')).toBe(true);
  });
});
