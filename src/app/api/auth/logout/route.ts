import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { revokeToken, SESSION_COOKIE_NAME } from "@/server/domain/auth";
import { extractBearerToken } from "@/server/http/auth-guard";

export async function POST(req: Request) {
  try {
    const cookieStore = await cookies();
    const token = extractBearerToken(req) ?? cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      await revokeToken(getDb(), token);
    }
  } catch {
    // Still clear cookie cleanly even if token revocation hits a DB issue
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
