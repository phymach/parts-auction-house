import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type {
  Department,
  DepreciationBasis,
  Fab,
  PartCategory,
  PartCondition,
  Section,
  User,
} from '../../shared/models';
import {
  DEFAULT_RATES,
  DEFAULT_TARIFFS,
  type ExchangeRates,
  type TariffTable,
} from '../../shared/money';

export interface PeerConfig {
  nodeId: string;
  /** Base URL of the peer's backend, e.g. https://auction.fab21.example */
  url: string;
  /** The peer's Ed25519 public key, PEM. */
  publicKey: string;
}

export interface SeedPart extends DepreciationBasis {
  serial: string;
  partNumber: string;
  name: string;
  category: PartCategory;
  condition: PartCondition;
  ownerSectionId: string;
}

export interface SeedListing {
  serial: string;
  startPrice?: number;
  buyoutPrice: number;
  floorPrice?: number;
  note?: string;
}

export interface NodeConfig {
  nodeId: string;
  port: number;
  host: string;
  database: string;
  /** Ed25519 private key, PEM. */
  privateKey: string;
  peers: PeerConfig[];
  /** The fabs this backend serves. Other backends sharing the database may serve more. */
  fabs: Fab[];
  departments: Department[];
  sections: Section[];
  /** Demo accounts. In production the user and their section come from the company directory / SSO. */
  users: User[];
  seedParts: SeedPart[];
  seedListings: SeedListing[];
  rates: ExchangeRates;
  tariffs: TariffTable;
  /** How often to pull peers' event feeds and retry deliveries. */
  syncIntervalMs: number;
  /** Built Angular app to serve, if any. */
  staticDir?: string;
}

type RawConfig = Omit<Partial<NodeConfig>, 'peers'> & {
  privateKeyFile?: string;
  peers?: Array<Partial<PeerConfig> & { publicKeyFile?: string }>;
};

export function loadConfig(file: string): NodeConfig {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as RawConfig;
  const base = dirname(resolve(file));
  const at = (p: string) => resolve(base, p);
  const need = <K extends keyof RawConfig>(k: K): NonNullable<RawConfig[K]> => {
    const v = raw[k];
    if (v === undefined || v === null) throw new Error(`${file}: "${String(k)}" is required`);
    return v as NonNullable<RawConfig[K]>;
  };

  return {
    nodeId: need('nodeId'),
    port: raw.port ?? 4100,
    host: raw.host ?? '127.0.0.1',
    database: raw.database === ':memory:' ? ':memory:' : at(need('database')),
    privateKey: raw.privateKey ?? readFileSync(at(need('privateKeyFile')), 'utf8'),
    peers: (raw.peers ?? []).map((p, i) => {
      if (!p.nodeId || !p.url) throw new Error(`${file}: peers[${i}] needs nodeId and url`);
      const publicKey =
        p.publicKey ?? (p.publicKeyFile ? readFileSync(at(p.publicKeyFile), 'utf8') : undefined);
      if (!publicKey) throw new Error(`${file}: peers[${i}] needs publicKey or publicKeyFile`);
      return { nodeId: p.nodeId, url: p.url.replace(/\/$/, ''), publicKey };
    }),
    fabs: need('fabs'),
    departments: need('departments'),
    sections: need('sections'),
    users: need('users'),
    seedParts: raw.seedParts ?? [],
    seedListings: raw.seedListings ?? [],
    rates: raw.rates ?? DEFAULT_RATES,
    tariffs: raw.tariffs ?? DEFAULT_TARIFFS,
    syncIntervalMs: raw.syncIntervalMs ?? 3000,
    staticDir: raw.staticDir ? at(raw.staticDir) : undefined,
  };
}
