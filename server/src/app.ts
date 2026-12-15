import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ApiError, CreateListingRequest, UpdateListingRequest } from '../../shared/api';
import type { User } from '../../shared/models';
import { Views } from './api/views';
import type { NodeConfig, PeerConfig } from './config';
import { type Db, one, openDb } from './db';
import { Auction, AuctionError } from './domain/auction';
import { PeerClient, PeerError } from './federation/client';
import {
  type OfferRequest,
  type OfferUpdate,
  type OfferWithdraw,
  PROTOCOL_VERSION,
  type SignedNodeInfo,
} from './federation/protocol';
import { Signer, Verifier } from './federation/signing';
import { Sync } from './federation/sync';

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: string;
    peerNodeId?: string;
    user?: User;
  }
}

export interface AuctionNode {
  app: FastifyInstance;
  auction: Auction;
  sync: Sync;
  db: Db;
  close(): Promise<void>;
}

export interface NodeOptions {
  clock?: () => Date;
  logger?: boolean;
  /** Start the background sync loop. Tests drive sync by hand instead. */
  startSync?: boolean;
}

export async function createNode(
  config: NodeConfig,
  options: NodeOptions = {},
): Promise<AuctionNode> {
  const db = openDb(config.database);
  const auction = new Auction(db, config.nodeId, config.rates, options.clock);
  auction.seed(config);
  auction.refreshAllCross();

  const signer = new Signer(config.nodeId, config.privateKey);
  const verifier = new Verifier(config.peers);
  const client = new PeerClient(
    signer,
    new Map<string, PeerConfig>(config.peers.map((p) => [p.nodeId, p])),
  );
  const log = (msg: string) => app.log.info(msg);
  const sync = new Sync(auction, client, verifier, log);
  const views = new Views(
    auction,
    config.tariffs,
    config.peers.map((p) => p.nodeId),
  );

  const app = Fastify({ logger: options.logger ?? false });

  // Keep the exact request body: node-to-node signatures cover it byte for byte.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    req.rawBody = body as string;
    try {
      done(null, body ? JSON.parse(body as string) : {});
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof AuctionError) {
      return reply.status(err.status).send({ error: err.code, message: err.message, ...err.extra });
    }
    if (err instanceof PeerError) {
      const message = err.status === 0 ? '暫時無法連線到賣方的節點，請稍後再試。' : err.message;
      return reply.status(502).send({ error: 'peer', message } satisfies ApiError);
    }
    app.log.error(err);
    const e = err as { statusCode?: number; message?: string };
    return reply
      .status(e.statusCode && e.statusCode < 500 ? e.statusCode : 500)
      .send({ error: 'internal', message: e.message ?? '系統錯誤' } satisfies ApiError);
  });

  // ------------------------------------------------------------------ node-to-node API
  //
  // Only other nodes' backends call these, and only with a valid signature from a configured peer.

  app.register(async (fed) => {
    fed.addHook('preHandler', async (req: FastifyRequest, reply: FastifyReply) => {
      try {
        req.peerNodeId = verifier.check(req.method, req.url, req.rawBody ?? '', req.headers);
      } catch (err) {
        return reply.status(401).send({ error: 'unauthorized', message: (err as Error).message });
      }
    });

    fed.get('/federation/info', async (): Promise<SignedNodeInfo> => {
      const info = {
        protocol: PROTOCOL_VERSION,
        nodeId: config.nodeId,
        databaseId: auction.databaseId,
        fabs: auction.fabs(),
        issuedAt: auction.now(),
      };
      return { info, signature: signer.signText(JSON.stringify(info)) };
    });

    fed.get<{ Querystring: { after?: string; limit?: string } }>(
      '/federation/events',
      async (req) => {
        const after = Math.max(0, Number(req.query.after ?? 0) || 0);
        const limit = Math.min(500, Math.max(1, Number(req.query.limit ?? 200) || 200));
        return auction.feed(after, limit);
      },
    );

    fed.post<{ Body: OfferRequest }>('/federation/offers', async (req) =>
      auction.receiveOffer(req.peerNodeId!, req.body),
    );

    fed.post<{ Body: OfferWithdraw }>('/federation/offers/withdraw', async (req) => {
      auction.receiveWithdraw(req.peerNodeId!, req.body.requestId);
      return { ok: true };
    });

    fed.post<{ Body: OfferUpdate }>('/federation/offer-updates', async (req) => {
      auction.applyOfferUpdate(req.peerNodeId!, req.body);
      return { ok: true };
    });
  });

  // ------------------------------------------------------------------ API for this node's own frontend
  //
  // DEMO SIGN-IN: the user is picked with the X-Demo-User header. Replace this hook with the
  // company's SSO; everything below only relies on req.user.sectionId.

  app.register(async (api) => {
    api.addHook('preHandler', async (req: FastifyRequest, reply: FastifyReply) => {
      const wanted = String(req.headers['x-demo-user'] ?? '');
      const user =
        (wanted &&
          one<User>(db, 'select id, name, section_id sectionId from users where id = ?', wanted)) ||
        one<User>(
          db,
          'select id, name, section_id sectionId from users where id = ?',
          config.users[0]?.id ?? '',
        );
      if (!user)
        return reply
          .status(401)
          .send({ error: 'unauthorized', message: '請先登入。' } satisfies ApiError);
      req.user = user;
    });

    const me = (req: FastifyRequest) => req.user!.sectionId;
    const done = { ok: true };

    api.get('/api/session', async (req) => views.session(req.user!));
    api.get('/api/listings', async (req) => views.listings(me(req)));
    api.get('/api/mine', async (req) => views.mine(me(req)));

    api.post<{ Body: CreateListingRequest }>('/api/listings', async (req) => {
      const l = auction.createListing(me(req), req.body);
      return { id: l.id };
    });
    api.post<{ Params: { id: string }; Body: UpdateListingRequest }>(
      '/api/listings/:id',
      async (req) => {
        auction.updateListing(me(req), req.params.id, req.body);
        return done;
      },
    );
    api.post<{ Params: { id: string } }>(
      '/api/listings/:id/delist',
      async (req) => (auction.delist(me(req), req.params.id), done),
    );
    api.post<{ Params: { id: string }; Body: { amount: number } }>(
      '/api/listings/:id/bids',
      async (req) => (auction.placeBid(me(req), req.params.id, Number(req.body.amount)), done),
    );
    api.post<{ Params: { id: string } }>(
      '/api/listings/:id/buyout',
      async (req) => (auction.buyout(me(req), req.params.id), done),
    );
    api.post<{ Params: { id: string } }>(
      '/api/listings/:id/accept-bid',
      async (req) => (auction.acceptBid(me(req), req.params.id), done),
    );
    api.post<{ Params: { id: string } }>(
      '/api/bids/:id/withdraw',
      async (req) => (auction.withdrawBid(me(req), req.params.id), done),
    );
    api.post<{ Params: { id: string } }>(
      '/api/offers/:id/accept',
      async (req) => (auction.acceptOffer(me(req), req.params.id), done),
    );
    api.post<{ Params: { id: string } }>(
      '/api/offers/:id/reject',
      async (req) => (auction.rejectOffer(me(req), req.params.id), done),
    );
    api.post('/api/notices/read', async (req) => (auction.markNoticesRead(me(req)), done));

    /** Cross-border purchase: our backend forwards it to the seller's backend and waits for the answer. */
    api.post<{ Params: { nodeId: string; listingId: string } }>(
      '/api/cross/:nodeId/:listingId/offer',
      async (req, reply) => {
        const { row, request } = auction.startOutgoingOffer(
          me(req),
          req.params.nodeId,
          req.params.listingId,
        );
        try {
          const answer = await client.post<{ offerId: string }>(
            req.params.nodeId,
            '/federation/offers',
            request,
          );
          auction.finishOutgoingOffer(row.id, { ok: true, offerId: answer.offerId });
          return { id: row.id, status: 'pending' };
        } catch (err) {
          const pe = err as PeerError;
          const message = pe.status === 0 ? '暫時無法連線到賣方的節點，請稍後再試。' : pe.message;
          auction.finishOutgoingOffer(row.id, {
            ok: false,
            message,
            code: pe.body?.error ?? 'peer',
            price: pe.body?.price,
          });
          return reply
            .status(pe.status === 0 ? 502 : pe.status)
            .send({ error: pe.body?.error ?? 'peer', message } satisfies ApiError);
        }
      },
    );
    api.post<{ Params: { id: string } }>('/api/outgoing-offers/:id/withdraw', async (req) => {
      auction.withdrawOutgoing(me(req), req.params.id);
      await sync.deliverDue();
      return done;
    });

    // DEMO ONLY: stand-ins for the inventory system and the daily scheduler.
    api.post<{ Body: { serial: string } }>(
      '/api/demo/consume',
      async (req) => (auction.consumePart(String(req.body.serial)), done),
    );
    api.post('/api/demo/refresh', async () => ({ changed: auction.refreshAllCross() }));
    api.post('/api/demo/sync', async () => (await sync.runOnce(), done));
  });

  // ------------------------------------------------------------------ the built frontend, if present

  if (config.staticDir && existsSync(join(config.staticDir, 'index.html'))) {
    // Serve files as they are on disk now, so rebuilding the frontend needs no restart.
    await app.register(fastifyStatic, { root: config.staticDir });
    app.setNotFoundHandler((req, reply) => {
      if (
        req.method === 'GET' &&
        !req.url.startsWith('/api/') &&
        !req.url.startsWith('/federation/')
      ) {
        return reply.sendFile('index.html');
      }
      return reply
        .status(404)
        .send({ error: 'not-found', message: '找不到這個網址。' } satisfies ApiError);
    });
  }

  if (options.startSync) sync.start(config.syncIntervalMs);
  const daily = options.startSync
    ? setInterval(() => auction.refreshAllCross(), 60 * 60 * 1000)
    : undefined;

  return {
    app,
    auction,
    sync,
    db,
    async close() {
      sync.stop();
      if (daily) clearInterval(daily);
      await app.close();
      db.close();
    },
  };
}
