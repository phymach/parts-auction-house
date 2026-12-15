import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Each node owns one database. Several backend processes may share the same database file;
 * they then form one node (same database = domestic trade) and see each other's data directly.
 *
 * SQLite keeps the prototype self-contained. Every write runs in `BEGIN IMMEDIATE`, so commands
 * are serialised even across processes sharing the file. Moving to PostgreSQL means porting this
 * file and using `SELECT ... FOR UPDATE` on the listing row inside the same transactions.
 */
export type Db = DatabaseSync;

const SCHEMA = `
create table if not exists meta (key text primary key, value text not null);

create table if not exists fabs (id text primary key, name text not null, country text not null, currency text not null);
create table if not exists departments (id text primary key, fab_id text not null references fabs(id), name text not null);
create table if not exists sections (id text primary key, department_id text not null references departments(id), name text not null);
create table if not exists users (id text primary key, name text not null, section_id text not null references sections(id));

create table if not exists parts (
  serial text primary key,
  part_number text not null,
  name text not null,
  category text not null,
  condition text not null,
  owner_section_id text references sections(id),
  acquisition_cost real not null,
  acquired_at text not null,
  useful_life_months integer not null,
  consumed_at text,
  transferred_to text,
  received_from text
);
create index if not exists parts_owner on parts(owner_section_id);
create index if not exists parts_number on parts(part_number);

create table if not exists listings (
  id text primary key,
  serial text not null references parts(serial),
  seller_section_id text not null references sections(id),
  currency text not null,
  start_price real,
  buyout_price real not null,
  floor_price real,
  note text not null default '',
  status text not null,
  created_at text not null,
  closed_at text,
  buyer_section_id text,
  buyer_node_id text,
  buyer_label text,
  final_price real,
  cross_price real not null default 0,
  cross_visible integer not null default 0
);
create unique index if not exists listings_one_active on listings(serial) where status = 'active';

create table if not exists bids (
  id text primary key,
  listing_id text not null references listings(id),
  bidder_section_id text not null references sections(id),
  amount real not null,
  status text not null,
  created_at text not null
);
create index if not exists bids_listing on bids(listing_id);

create table if not exists offers (
  id text primary key,
  request_id text not null unique,
  listing_id text not null references listings(id),
  buyer_node_id text not null,
  buyer_section_id text not null,
  buyer_label text not null,
  price real not null,
  status text not null,
  created_at text not null,
  decided_at text
);
create index if not exists offers_listing on offers(listing_id);

create table if not exists outgoing_offers (
  id text primary key,
  node_id text not null,
  listing_id text not null,
  remote_offer_id text,
  buyer_section_id text not null references sections(id),
  price real not null,
  currency text not null,
  status text not null,
  reason text,
  listing_json text not null,
  created_at text not null,
  updated_at text not null
);

-- Read-only copies of other databases' cross-border listings. Keyed by database: several backends
-- may serve one database, and we must show each listing once. node_id is the backend we last heard it from.
create table if not exists remote_listings (
  database_id text not null,
  listing_id text not null,
  node_id text not null,
  data_json text not null,
  synced_at text not null,
  primary key (database_id, listing_id)
);

create table if not exists peers (
  node_id text primary key,
  url text not null,
  database_id text,
  same_database integer not null default 0,
  last_seq integer not null default 0,
  last_ok_at text,
  last_error text
);

create table if not exists events (
  seq integer primary key autoincrement,
  type text not null,
  listing_id text not null,
  payload_json text not null,
  created_at text not null
);

create table if not exists deliveries (
  id integer primary key autoincrement,
  sender_node_id text not null,
  peer_node_id text not null,
  path text not null,
  body_json text not null,
  attempts integer not null default 0,
  next_at text not null,
  delivered_at text,
  last_error text
);
create index if not exists deliveries_due on deliveries(delivered_at, next_at);

create table if not exists notices (
  id text primary key,
  section_id text not null,
  kind text not null,
  title text not null,
  body text not null,
  created_at text not null,
  read integer not null default 0
);
create index if not exists notices_section on notices(section_id, created_at);
`;

export function openDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('pragma journal_mode = wal; pragma busy_timeout = 5000; pragma foreign_keys = on;');
  db.exec(SCHEMA);
  if (!getMeta(db, 'database_id')) setMeta(db, 'database_id', randomUUID());
  return db;
}

export function getMeta(db: Db, key: string): string | undefined {
  const row = db.prepare('select value from meta where key = ?').get(key) as
    { value: string } | undefined;
  return row?.value;
}

export function setMeta(db: Db, key: string, value: string): void {
  db.prepare(
    'insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value',
  ).run(key, value);
}

/** Runs `fn` in one write transaction. Throwing rolls everything back. */
export function tx<T>(db: Db, fn: () => T): T {
  db.exec('begin immediate');
  try {
    const result = fn();
    db.exec('commit');
    return result;
  } catch (err) {
    db.exec('rollback');
    throw err;
  }
}

export function newId(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

/** Typed helpers so the rest of the code reads cleanly. */
export function all<T>(db: Db, sql: string, ...params: SqlValue[]): T[] {
  return db.prepare(sql).all(...params) as T[];
}

export function one<T>(db: Db, sql: string, ...params: SqlValue[]): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

export function run(db: Db, sql: string, ...params: SqlValue[]): void {
  db.prepare(sql).run(...params);
}

export type SqlValue = string | number | null;
