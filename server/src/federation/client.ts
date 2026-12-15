import type { PeerConfig } from '../config';
import type { FederationError } from './protocol';
import type { Signer } from './signing';

export class PeerError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: FederationError,
  ) {
    super(message);
  }
}

/** Calls other nodes' backends. The only outbound path from this node to another. */
export class PeerClient {
  constructor(
    private readonly signer: Signer,
    private readonly peers: Map<string, PeerConfig>,
    private readonly timeoutMs = 8000,
  ) {}

  has(nodeId: string): boolean {
    return this.peers.has(nodeId);
  }

  peer(nodeId: string): PeerConfig {
    const peer = this.peers.get(nodeId);
    if (!peer) throw new PeerError(`unknown peer ${nodeId}`, 0);
    return peer;
  }

  async get<T>(nodeId: string, path: string): Promise<T> {
    return this.call<T>(nodeId, 'GET', path, '');
  }

  async post<T>(nodeId: string, path: string, body: unknown): Promise<T> {
    return this.call<T>(nodeId, 'POST', path, JSON.stringify(body));
  }

  private async call<T>(
    nodeId: string,
    method: 'GET' | 'POST',
    path: string,
    body: string,
  ): Promise<T> {
    const peer = this.peer(nodeId);
    const headers: Record<string, string> = { ...this.signer.headers(method, path, body) };
    if (method === 'POST') headers['content-type'] = 'application/json';
    let res: Response;
    try {
      res = await fetch(peer.url + path, {
        method,
        headers,
        body: method === 'POST' ? body : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new PeerError(`cannot reach ${nodeId}: ${(err as Error).message}`, 0);
    }
    const text = await res.text();
    const json = text ? (JSON.parse(text) as unknown) : undefined;
    if (!res.ok) {
      const fe = json as FederationError | undefined;
      throw new PeerError(fe?.message ?? `${nodeId} answered ${res.status}`, res.status, fe);
    }
    return json as T;
  }
}
