import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db";
import { SESSION_COOKIE_NAME, signupUser } from "@/server/domain/auth";
import { isSecureRequest, jsonError } from "@/server/http/auth-guard";

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(80),
  city: z.string().optional(),
  addressText: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().positive().max(100000).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid signup fields.", details: parsed.error.flatten() } },
        { status: 400 }
      );
    }

    const { user, token, expiresAt } = await signupUser(getDb(), parsed.data);
    const res = NextResponse.json({ user, token }, { status: 201 });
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
