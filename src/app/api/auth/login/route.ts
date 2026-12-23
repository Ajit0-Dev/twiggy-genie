import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db";
import { loginUser, SESSION_COOKIE_NAME } from "@/server/domain/auth";
import { isSecureRequest, jsonError } from "@/server/http/auth-guard";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Please provide valid email and password." } },
        { status: 400 }
      );
    }

    const { user, token, expiresAt } = await loginUser(
      getDb(),
      parsed.data.email,
      parsed.data.password
    );

    const res = NextResponse.json({ user, token });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureRequest(req),
      path: "/",
      expires: expiresAt,
    });
    return res;
  } catch (err) {
    return jsonError(err);
  }
}
