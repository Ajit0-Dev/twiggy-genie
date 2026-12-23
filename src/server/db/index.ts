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

export function getDb(): AppDb {
  if (globalThis.__twiggyDb) return globalThis.__twiggyDb;

  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not configured. Copy .env.example to .env.local and set your Postgres connection string."
    );
  }

  const pool =
    globalThis.__twiggyPgPool ??
    new Pool({
      connectionString: url,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });

  globalThis.__twiggyPgPool = pool;
  const db = drizzle(pool, { schema }) as unknown as AppDb;
  globalThis.__twiggyDb = db;
  return db;
}

export { schema };
