import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type AuctionNode, createNode } from '../src/app';
import { generateKeyPair } from '../src/federation/signing';
import { DEMO_NODES, type DemoNode, demoConfig } from '../demo/demo-org';

/** All tests run on this date so depreciated values are fixed. */
export const TODAY = new Date('2026-12-15T04:00:00Z');

process.removeAllListeners('warning');

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as { port: number }).port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

export interface Cluster {
  nodes: Record<string, AuctionNode>;
  url: Record<string, string>;
  /** Pulls every feed and delivers every queued message, twice, so changes settle everywhere. */
  settle(): Promise<void>;
  close(): Promise<void>;
}

/** Starts the demo nodes in this process, each listening on a real port with its own database. */
export async function startCluster(
  clock: () => Date = () => TODAY,
  only?: string[],
): Promise<Cluster> {
  const dir = mkdtempSync(join(tmpdir(), 'auction-'));
  const chosen = DEMO_NODES.filter((n) => !only || only.includes(n.nodeId));
  const keys = Object.fromEntries(chosen.map((n) => [n.nodeId, generateKeyPair()]));
  const ports = Object.fromEntries(
    await Promise.all(chosen.map(async (n) => [n.nodeId, await freePort()] as const)),
  );
  const urlOf = (n: DemoNode) => `http://127.0.0.1:${ports[n.nodeId] ?? 1}`;
  const publicKeys = Object.fromEntries(Object.entries(keys).map(([id, k]) => [id, k.publicKey]));

  const nodes: Record<string, AuctionNode> = {};
  const url: Record<string, string> = {};
  for (const n of chosen) {
    const config = demoConfig(n, {
      databaseFile: join(dir, `${n.database}.sqlite`),
      privateKey: keys[n.nodeId].privateKey,
      publicKeys,
      urlOf,
    });
    config.peers = config.peers.filter((p) => publicKeys[p.nodeId]);
    nodes[n.nodeId] = await createNode(config, { clock });
    await nodes[n.nodeId].app.listen({ port: ports[n.nodeId], host: '127.0.0.1' });
    url[n.nodeId] = urlOf(n);
  }
  return {
    nodes,
    url,
    async settle() {
      for (let i = 0; i < 2; i++) {
        for (const node of Object.values(nodes)) await node.sync.runOnce();
      }
    },
    async close() {
      for (const node of Object.values(nodes)) await node.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Calls a node's frontend API as a demo user, the way the Angular app does. */
export async function api<T = unknown>(
  base: string,
  user: string,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<{ status: number; body: T }> {
  const res = await fetch(base + path, {
    method,
    headers: {
      'x-demo-user': user,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as T };
}
