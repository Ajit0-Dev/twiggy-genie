import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db";
import { issueTokenForUser, updateUserProfile } from "@/server/domain/auth";
import { getUserPreferenceSummary } from "@/server/domain/orders";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

const updateProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.string().optional(),
  addressText: z.string().min(3).max(200).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().positive().max(100000).optional(),
});

export async function GET(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const preferences = await getUserPreferenceSummary(getDb(), user.id);
    return NextResponse.json({ user, preferences });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const body = await req.json();
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid profile updates.", details: parsed.error.flatten() } },
        { status: 400 }
      );
    }

    const updated = await updateUserProfile(getDb(), user.id, parsed.data);
    return NextResponse.json({ user: updated });
  } catch (err) {
    return jsonError(err);
  }
}

// Mint a dedicated personal MCP bearer token for Claude Desktop / Cursor / MCP Inspector
export async function POST(req: Request) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const { token, expiresAt } = await issueTokenForUser(getDb(), user.id, "mcp-client");
    return NextResponse.json(
      { token, expiresAt: expiresAt.toISOString(), mcpUrl: `${new URL(req.url).origin}/mcp` },
      { status: 201 }
    );
  } catch (err) {
    return jsonError(err);
  }
}
