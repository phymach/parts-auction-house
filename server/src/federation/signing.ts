import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
  type KeyObject,
} from 'node:crypto';

/**
 * Every request between nodes is signed with the sending node's Ed25519 key.
 * Deploy behind mutual TLS as well; the signature still proves which node sent a message
 * even when a proxy terminates TLS in between.
 */

export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

export interface SignedHeaders {
  'x-node-id': string;
  'x-timestamp': string;
  'x-signature': string;
}

export function generateKeyPair(): { privateKey: string; publicKey: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };
}

function canonical(method: string, path: string, timestamp: string, body: string): Buffer {
  const digest = createHash('sha256').update(body).digest('hex');
  return Buffer.from(`${method.toUpperCase()}\n${path}\n${timestamp}\n${digest}`);
}

export class Signer {
  private readonly key: KeyObject;

  constructor(
    readonly nodeId: string,
    privateKeyPem: string,
  ) {
    this.key = createPrivateKey(privateKeyPem);
  }

  headers(method: string, path: string, body: string, now = new Date()): SignedHeaders {
    const timestamp = now.toISOString();
    const signature = sign(null, canonical(method, path, timestamp, body), this.key).toString(
      'base64',
    );
    return { 'x-node-id': this.nodeId, 'x-timestamp': timestamp, 'x-signature': signature };
  }

  signText(text: string): string {
    return sign(null, Buffer.from(text), this.key).toString('base64');
  }
}

export class Verifier {
  private readonly keys = new Map<string, KeyObject>();

  constructor(peers: Array<{ nodeId: string; publicKey: string }>) {
    for (const p of peers) this.keys.set(p.nodeId, createPublicKey(p.publicKey));
  }

  knows(nodeId: string): boolean {
    return this.keys.has(nodeId);
  }

  /** Returns the sending node's id, or throws with a reason. */
  check(
    method: string,
    path: string,
    body: string,
    headers: Record<string, unknown>,
    now = new Date(),
  ): string {
    const nodeId = String(headers['x-node-id'] ?? '');
    const timestamp = String(headers['x-timestamp'] ?? '');
    const signature = String(headers['x-signature'] ?? '');
    const key = this.keys.get(nodeId);
    if (!key) throw new Error(`unknown node "${nodeId}"`);
    const ts = Date.parse(timestamp);
    if (!Number.isFinite(ts) || Math.abs(now.getTime() - ts) > MAX_CLOCK_SKEW_MS)
      throw new Error('timestamp missing or too far off');
    if (
      !verify(null, canonical(method, path, timestamp, body), key, Buffer.from(signature, 'base64'))
    ) {
      throw new Error('bad signature');
    }
    return nodeId;
  }

  checkText(nodeId: string, text: string, signature: string): boolean {
    const key = this.keys.get(nodeId);
    return !!key && verify(null, Buffer.from(text), key, Buffer.from(signature, 'base64'));
  }
}
