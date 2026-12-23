import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { PublicUser } from "@/lib/types";
import { getDb } from "@/server/db";
import { authenticateToken, SESSION_COOKIE_NAME } from "@/server/domain/auth";
import { DomainError, isDomainError } from "@/server/domain/errors";

export function isSecureRequest(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim().toLowerCase() === "https";
  return req.url.startsWith("https://");
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.get("authorization") ?? req.headers.get("Authorization");
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export async function getAuthenticatedUser(req: Request): Promise<PublicUser | null> {
  const db = getDb();
  const bearer = extractBearerToken(req);
  if (bearer) {
    return authenticateToken(db, bearer);
  }

  const cookieStore = await cookies();
  const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (cookieToken) {
    return authenticateToken(db, cookieToken);
  }

  return null;
}

export async function requireAuthenticatedUser(req: Request): Promise<{
  user: PublicUser;
  token: string;
}> {
  const db = getDb();
  const bearer = extractBearerToken(req);
  if (bearer) {
    const user = await authenticateToken(db, bearer);
    if (user) return { user, token: bearer };
    throw new DomainError("UNAUTHORIZED", "Invalid or expired bearer token.", 401);
  }

  const cookieStore = await cookies();
  const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (cookieToken) {
    const user = await authenticateToken(db, cookieToken);
    if (user) return { user, token: cookieToken };
  }

  throw new DomainError("UNAUTHORIZED", "Authentication required.", 401);
}

export function jsonError(err: unknown): NextResponse {
  if (isDomainError(err)) {
    return NextResponse.json(err.toJSON(), { status: err.status });
  }
  console.error("[API Error]", err);
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred.",
      },
    },
    { status: 500 }
  );
}
