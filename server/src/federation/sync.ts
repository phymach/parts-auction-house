import { all, one, run } from '../db';
import type { Auction } from '../domain/auction';
import type { PeerClient } from './client';
import type { FeedPage, SignedNodeInfo } from './protocol';
import type { Verifier } from './signing';

const PAGE = 200;

interface PeerRow {
  node_id: string;
  database_id: string | null;
  same_database: number;
  last_seq: number;
}

/**
 * Background work that keeps this node in step with its peers, without any central service:
 *  - pull each peer's event feed into our read-only copy of its listings;
 *  - deliver queued messages (offer outcomes, withdrawals) until the peer confirms.
 */
export class Sync {
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly auction: Auction,
    private readonly client: PeerClient,
    private readonly verifier: Verifier,
    private readonly log: (msg: string) => void = () => {},
  ) {}

  start(intervalMs: number): void {
    const tick = async () => {
      await this.runOnce();
      this.timer = setTimeout(tick, intervalMs);
    };
    this.timer = setTimeout(tick, 200);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
  }

  async runOnce(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      // The peers table belongs to the database, which other backends may share: use only our own configured peers.
      const peers = all<PeerRow>(
        this.auction.db,
        'select node_id, database_id, same_database, last_seq from peers',
      ).filter((p) => p.node_id !== this.auction.nodeId && this.client.has(p.node_id));
      // Pull each other database once per round, from the first of its backends that answers.
      for (const p of peers.filter((x) => !x.database_id)) {
        try {
          await this.identify(p.node_id);
        } catch (err) {
          run(
            this.auction.db,
            'update peers set last_error = ? where node_id = ?',
            (err as Error).message,
            p.node_id,
          );
        }
      }
      const known = all<PeerRow>(
        this.auction.db,
        'select node_id, database_id, same_database, last_seq from peers where database_id is not null',
      ).filter((p) => p.node_id !== this.auction.nodeId && this.client.has(p.node_id));
      const byDatabase = new Map<string, PeerRow[]>();
      for (const p of known)
        byDatabase.set(p.database_id!, [...(byDatabase.get(p.database_id!) ?? []), p]);
      await Promise.all(
        [...byDatabase.values()].map(async (backends) => {
          for (const b of backends) if (await this.pullPeer(b)) break;
        }),
      );
      await this.deliverDue();
    } finally {
      this.running = false;
    }
  }

  /** Learns who the peer is. If it reports our own database id, it is the same database: nothing to sync. */
  async identify(nodeId: string): Promise<PeerRow> {
    const signed = await this.client.get<SignedNodeInfo>(nodeId, '/federation/info');
    if (
      signed.info.nodeId !== nodeId ||
      !this.verifier.checkText(nodeId, JSON.stringify(signed.info), signed.signature)
    ) {
      throw new Error(`${nodeId} sent node info that is not signed by its key`);
    }
    const same = signed.info.databaseId === this.auction.databaseId ? 1 : 0;
    run(
      this.auction.db,
      'update peers set database_id = ?, same_database = ? where node_id = ?',
      signed.info.databaseId,
      same,
      nodeId,
    );
    if (same)
      this.log(
        `${nodeId} uses the same database (${signed.info.databaseId}); its fabs trade as domestic`,
      );
    return one<PeerRow>(
      this.auction.db,
      'select node_id, database_id, same_database, last_seq from peers where node_id = ?',
      nodeId,
    )!;
  }

  /** Returns true when the peer answered. */
  private async pullPeer(row: PeerRow): Promise<boolean> {
    try {
      const peer = row;
      if (peer.same_database) {
        this.ok(row.node_id);
        return true;
      }
      const databaseId = peer.database_id!;
      let after = peer.last_seq;
      for (;;) {
        const page = await this.client.get<FeedPage>(
          row.node_id,
          `/federation/events?after=${after}&limit=${PAGE}`,
        );
        if (page.last < after) {
          // The peer's database was reset; start over from scratch.
          run(this.auction.db, 'delete from remote_listings where database_id = ?', databaseId);
          run(this.auction.db, 'update peers set last_seq = 0 where database_id = ?', databaseId);
          after = 0;
          continue;
        }
        this.auction.applyFeed(row.node_id, databaseId, page.events);
        if (page.events.length < PAGE) break;
        after = page.events[page.events.length - 1].seq;
      }
      this.ok(row.node_id);
      return true;
    } catch (err) {
      run(
        this.auction.db,
        'update peers set last_error = ? where node_id = ?',
        (err as Error).message,
        row.node_id,
      );
      return false;
    }
  }

  private ok(nodeId: string): void {
    run(
      this.auction.db,
      'update peers set last_ok_at = ?, last_error = null where node_id = ?',
      this.auction.now(),
      nodeId,
    );
  }

  async deliverDue(): Promise<void> {
    const due = all<{
      id: number;
      peer_node_id: string;
      path: string;
      body_json: string;
      attempts: number;
    }>(
      this.auction.db,
      'select id, peer_node_id, path, body_json, attempts from deliveries where sender_node_id = ? and delivered_at is null and next_at <= ? order by id limit 50',
      this.auction.nodeId,
      this.auction.now(),
    );
    for (const d of due) {
      try {
        await this.client.post(d.peer_node_id, d.path, JSON.parse(d.body_json));
        run(
          this.auction.db,
          'update deliveries set delivered_at = ?, attempts = attempts + 1 where id = ?',
          this.auction.now(),
          d.id,
        );
      } catch (err) {
        const wait = Math.min(60_000 * 30, 2000 * 2 ** d.attempts);
        const next = new Date(this.auction.clock().getTime() + wait).toISOString();
        run(
          this.auction.db,
          'update deliveries set attempts = attempts + 1, next_at = ?, last_error = ? where id = ?',
          next,
          (err as Error).message,
          d.id,
        );
      }
    }
  }
}
