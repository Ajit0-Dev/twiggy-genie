import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db";
import { createEvalUserAndToken } from "@/server/domain/auth";
import { jsonError } from "@/server/http/auth-guard";

const ALLOWED_DIETS = new Map<string, "veg" | "jain" | "eggetarian" | "nonveg">([
  ["veg", "veg"],
  ["vegetarian", "veg"],
  ["jain", "jain"],
  ["eggetarian", "eggetarian"],
  ["egg", "eggetarian"],
  ["ovo", "eggetarian"],
  ["nonveg", "nonveg"],
  ["non-veg", "nonveg"],
  ["non_veg", "nonveg"],
  ["nonvegetarian", "nonveg"],
  ["non-vegetarian", "nonveg"],
]);

const evalTokenSchema = z.object({
  diet: z
    .string()
    .optional()
    .default("veg")
    .transform((v, ctx) => {
      const normalized = ALLOWED_DIETS.get(v.trim().toLowerCase().replace(/\s+/g, ""));
      if (!normalized) {
        ctx.addIssue({
          code: "custom",
          message: "diet must be one of: veg, jain, eggetarian, nonveg",
        });
        return z.NEVER;
      }
      return normalized;
    }),
  allergens: z.array(z.string()).nullish().transform((v) => v ?? []),
  city: z.string().nullish().transform((v) => v?.trim() || "Bengaluru"),
  budget: z.preprocess(
    (v) => (v === null || v === undefined || v === "" ? 500 : Number(v)),
    z.number().finite().positive()
  ),
});

export async function POST(req: Request) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const parsed = evalTokenSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_EVAL_PROFILE",
            message: "Invalid eval user profile payload.",
            details: parsed.error.flatten(),
          },
        },
        { status: 400 }
      );
    }

    const db = getDb();
    const { token, user, expiresAt } = await createEvalUserAndToken(db, parsed.data);

    return NextResponse.json(
      {
        token,
        expiresAt: expiresAt.toISOString(),
        profile: {
          diet: user.diet,
          allergens: user.allergens,
          city: user.city,
          budget: user.defaultBudget,
          address: user.addressText,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return jsonError(err);
  }
}
