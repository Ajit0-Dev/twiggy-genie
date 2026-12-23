import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import * as schema from "./schema";

export type AppDb = PgDatabase<PgQueryResultHKT, typeof schema>;

declare global {
  // eslint-disable-next-line no-var
  var __twiggyPgPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __twiggyDb: AppDb | undefined;
}

function normalizeDatabaseUrl(raw: string): string {
  let clean = raw.trim().replace(/^['"]|['"]$/g, "");
  clean = clean.replace(/^psql\s+/i, "").replace(/^['"]|['"]$/g, "");
  clean = clean.replace(/^postgresql:postgresql:\/\//i, "postgresql://");
  clean = clean.replace(/^postgres:postgres:\/\//i, "postgres://");
  // Node `pg` on serverless Linux can choke on libpq's channel_binding parameter
  try {
    const u = new URL(clean);
    if (u.searchParams.has("channel_binding")) {
      u.searchParams.delete("channel_binding");
    }
    return u.toString();
  } catch {
    return clean;
  }
}

export function getDb(): AppDb {
  if (globalThis.__twiggyDb) return globalThis.__twiggyDb;

  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) {
    throw new Error(
      "DATABASE_URL is not configured. Copy .env.example to .env.local and set your Postgres connection string."
    );
  }

  const url = normalizeDatabaseUrl(rawUrl);
  const needsSsl =
    url.includes("neon.tech") ||
    url.includes("supabase.") ||
    url.includes("sslmode=require");

  const pool =
    globalThis.__twiggyPgPool ??
    new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
      ...(needsSsl && !url.includes("sslmode=") ? { ssl: true } : {}),
    });

  globalThis.__twiggyPgPool = pool;
  const db = drizzle(pool, { schema }) as unknown as AppDb;
  globalThis.__twiggyDb = db;
  return db;
}

export { schema };
