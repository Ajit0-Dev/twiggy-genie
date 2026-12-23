import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/server/db";

export async function GET() {
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
    return NextResponse.json({
      status: "ok",
      service: "twiggy-genie",
      mcpEndpoint: "/mcp",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    const cause =
      err instanceof Error && "cause" in err && err.cause instanceof Error
        ? err.cause.message
        : undefined;
    const hasDbEnv = Boolean(process.env.DATABASE_URL?.trim());
    return NextResponse.json(
      {
        status: "degraded",
        hasDatabaseUrl: hasDbEnv,
        error: err instanceof Error ? err.message : "Database unreachable",
        ...(cause ? { cause } : {}),
      },
      { status: 503 }
    );
  }
}
