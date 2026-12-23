import { createHash, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt, isNull } from "drizzle-orm";
import {
  CITY_CENTERS,
  normalizeAllergens,
  normalizeCity,
  normalizeDiet,
  type City,
  type Diet,
} from "@/lib/constants";
import type { PublicUser } from "@/lib/types";
import { schema, type AppDb } from "@/server/db";
import { DomainError } from "./errors";

export const SESSION_COOKIE_NAME = "twiggy_token";

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function generateOpaqueToken(prefix = "twg"): string {
  return `${prefix}_${randomBytes(24).toString("base64url")}`;
}

export function toPublicUser(row: typeof schema.users.$inferSelect): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: normalizeCity(row.city),
    addressText: row.addressText,
    lat: row.lat,
    lng: row.lng,
    diet: normalizeDiet(row.diet),
    allergens: row.allergens ?? [],
    defaultBudget: row.defaultBudget,
    isEvalUser: row.isEvalUser,
  };
}

export async function issueTokenForUser(
  db: AppDb,
  userId: string,
  label = "session"
): Promise<{ token: string; expiresAt: Date }> {
  const ttlDays = Number(process.env.TOKEN_TTL_DAYS ?? 45);
  const rawToken = generateOpaqueToken(label === "eval" ? "twg_eval" : "twg");
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  await db.insert(schema.apiTokens).values({
    userId,
    tokenHash: hashToken(rawToken),
    label,
    expiresAt,
  });

  return { token: rawToken, expiresAt };
}

export async function signupUser(
  db: AppDb,
  input: {
    email: string;
    password: string;
    name: string;
    city?: string;
    addressText?: string;
    diet?: string;
    allergens?: string[];
    defaultBudget?: number;
  }
): Promise<{ user: PublicUser; token: string; expiresAt: Date }> {
  const email = input.email.trim().toLowerCase();
  const existing = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, email))
    .limit(1);

  if (existing.length > 0) {
    throw new DomainError("EMAIL_EXISTS", "An account with this email already exists.", 409);
  }

  const city = normalizeCity(input.city);
  const center = CITY_CENTERS[city];
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens ?? []);
  const passwordHash = await bcrypt.hash(input.password, 10);

  const [created] = await db
    .insert(schema.users)
    .values({
      email,
      passwordHash,
      name: input.name.trim(),
      city,
      addressText: input.addressText?.trim() || center.defaultAddress,
      lat: center.lat,
      lng: center.lng,
      diet,
      allergens,
      defaultBudget: input.defaultBudget ?? 500,
      isEvalUser: false,
    })
    .returning();

  const { token, expiresAt } = await issueTokenForUser(db, created.id, "web");
  return { user: toPublicUser(created), token, expiresAt };
}

export async function loginUser(
  db: AppDb,
  emailRaw: string,
  password: string
): Promise<{ user: PublicUser; token: string; expiresAt: Date }> {
  const email = emailRaw.trim().toLowerCase();
  const [userRow] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, email))
    .limit(1);

  if (!userRow) {
    throw new DomainError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }

  const ok = await bcrypt.compare(password, userRow.passwordHash);
  if (!ok) {
    throw new DomainError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }

  const { token, expiresAt } = await issueTokenForUser(db, userRow.id, "web");
  return { user: toPublicUser(userRow), token, expiresAt };
}

/**
 * Required automated eval contract:
 * Creates a brand new isolated user with the requested profile and returns an MCP bearer token.
 */
export async function createEvalUserAndToken(
  db: AppDb,
  input: {
    diet: Diet;
    allergens?: string[];
    city?: string;
    budget?: number;
  }
): Promise<{ user: PublicUser; token: string; expiresAt: Date }> {
  const city: City = normalizeCity(input.city);
  const center = CITY_CENTERS[city];
  const diet: Diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens ?? []);
  const budget =
    typeof input.budget === "number" && Number.isFinite(input.budget) && input.budget > 0
      ? Math.round(input.budget)
      : 500;

  const uniqueSuffix = randomUUID().slice(0, 8);
  const randomPassword = await bcrypt.hash(randomBytes(16).toString("hex"), 6);

  const [created] = await db
    .insert(schema.users)
    .values({
      email: `eval-${uniqueSuffix}@twiggy.local`,
      passwordHash: randomPassword,
      name: `Eval User (${diet}, ${city})`,
      city,
      addressText: center.defaultAddress,
      lat: center.lat,
      lng: center.lng,
      diet,
      allergens,
      defaultBudget: budget,
      isEvalUser: true,
    })
    .returning();

  const { token, expiresAt } = await issueTokenForUser(db, created.id, "eval");
  return { user: toPublicUser(created), token, expiresAt };
}

export async function authenticateToken(db: AppDb, rawToken: string): Promise<PublicUser | null> {
  if (!rawToken || rawToken.trim().length < 10) return null;
  const digest = hashToken(rawToken.trim());
  const now = new Date();

  const rows = await db
    .select({ user: schema.users })
    .from(schema.apiTokens)
    .innerJoin(schema.users, eq(schema.apiTokens.userId, schema.users.id))
    .where(
      and(
        eq(schema.apiTokens.tokenHash, digest),
        isNull(schema.apiTokens.revokedAt),
        gt(schema.apiTokens.expiresAt, now)
      )
    )
    .limit(1);

  if (rows.length === 0) return null;
  return toPublicUser(rows[0].user);
}

export async function revokeToken(db: AppDb, rawToken: string): Promise<void> {
  if (!rawToken) return;
  await db
    .update(schema.apiTokens)
    .set({ revokedAt: new Date() })
    .where(eq(schema.apiTokens.tokenHash, hashToken(rawToken.trim())));
}

export async function updateUserProfile(
  db: AppDb,
  userId: string,
  updates: {
    name?: string;
    city?: string;
    addressText?: string;
    diet?: string;
    allergens?: string[];
    defaultBudget?: number;
  }
): Promise<PublicUser> {
  const [current] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);

  if (!current) {
    throw new DomainError("USER_NOT_FOUND", "User not found.", 404);
  }

  const nextCity = updates.city ? normalizeCity(updates.city) : normalizeCity(current.city);
  const cityChanged = nextCity !== current.city;
  const center = CITY_CENTERS[nextCity];

  const [updated] = await db
    .update(schema.users)
    .set({
      name: updates.name?.trim() || current.name,
      city: nextCity,
      addressText: updates.addressText?.trim() || (cityChanged ? center.defaultAddress : current.addressText),
      lat: cityChanged ? center.lat : current.lat,
      lng: cityChanged ? center.lng : current.lng,
      diet: updates.diet ? normalizeDiet(updates.diet) : current.diet,
      allergens:
        updates.allergens !== undefined
          ? normalizeAllergens(updates.allergens)
          : current.allergens,
      defaultBudget:
        typeof updates.defaultBudget === "number" && updates.defaultBudget > 0
          ? Math.round(updates.defaultBudget)
          : current.defaultBudget,
      updatedAt: new Date(),
    })
    .where(eq(schema.users.id, userId))
    .returning();

  await db
    .update(schema.confirmationTokens)
    .set({ invalidatedReason: "PROFILE_CHANGED" })
    .where(
      and(
        eq(schema.confirmationTokens.userId, userId),
        isNull(schema.confirmationTokens.usedAt),
        isNull(schema.confirmationTokens.invalidatedReason)
      )
    );

  return toPublicUser(updated);
}
