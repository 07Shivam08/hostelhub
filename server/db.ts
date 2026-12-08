// Postgres access. HostelHub keeps everything in its own `hostelhub` schema so it never touches
// other apps that share this Supabase project. Tables have RLS on with no policies: the browser
// can't read them through the Data API; only this server (direct connection) can.
import pg from "pg";
import { COLLECTIONS, type CollectionName } from "../src/lib/engine";
import { env } from "./env";

// On Supabase Edge Functions SUPABASE_DB_URL is provided automatically.
const databaseUrl = env("DATABASE_URL") ?? env("SUPABASE_DB_URL");
if (!databaseUrl) throw new Error("DATABASE_URL is missing from .env");

export const pool = new pg.Pool({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
  max: env("SUPABASE_DB_URL") && !env("DATABASE_URL") ? 2 : 8,
  idleTimeoutMillis: 30_000,
});
pool.on("error", (e) => console.error("[db] idle client error", e.message));

export const S = "hostelhub";

export const tableOf = (c: CollectionName) => `${S}.${c.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)}`;

export async function migrate() {
  const statements = [
    `create schema if not exists ${S}`,
    `create table if not exists ${S}.hostels (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      join_code text not null unique,
      settings jsonb not null,
      meta jsonb not null default '{}'::jsonb,
      version bigint not null default 0,
      created_by uuid not null,
      created_at timestamptz not null default now()
    )`,
    `alter table ${S}.hostels enable row level security`,
    `create table if not exists ${S}.invites (
      code text primary key,
      hostel_id uuid not null references ${S}.hostels(id) on delete cascade,
      role text not null check (role in ('warden', 'manager')),
      title text,
      block_ids text[] not null default '{}',
      created_by uuid not null,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null,
      used_by uuid,
      used_at timestamptz
    )`,
    `alter table ${S}.invites enable row level security`,
    // Razorpay orders, so payments whose window was closed early can still be matched later.
    `create table if not exists ${S}.pay_orders (
      order_id text primary key,
      hostel_id uuid not null references ${S}.hostels(id) on delete cascade,
      invoice_id text not null,
      student_id text not null,
      created_at timestamptz not null default now(),
      recorded_at timestamptz
    )`,
    `alter table ${S}.pay_orders enable row level security`,
    ...COLLECTIONS.flatMap((c) => [
      `create table if not exists ${tableOf(c)} (
        hostel_id uuid not null references ${S}.hostels(id) on delete cascade,
        id text not null,
        data jsonb not null,
        seq bigint generated always as identity,
        updated_at timestamptz not null default now(),
        primary key (hostel_id, id)
      )`,
      `alter table ${tableOf(c)} enable row level security`,
    ]),
    // One hostel per account.
    `create unique index if not exists users_one_hostel on ${tableOf("users")} (id)`,
    // Parent links are looked up by token from a public page.
    `create index if not exists leaves_parent_token on ${tableOf("leaves")} ((data->>'parentToken')) where data ? 'parentToken'`,
  ];
  const client = await pool.connect();
  try {
    await client.query("begin");
    for (const sql of statements) await client.query(sql);
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}
