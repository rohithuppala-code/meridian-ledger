import { and, eq, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { apiKeys, users } from "@/db/schema";
import { ensureDatabaseReady, DEMO_ORG_ID } from "@/db/seed";
import {
  hasPermission,
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type Permission,
  type SessionClaims,
  type UserRole,
} from "@/lib/auth";
import { sha256Hex } from "@/lib/crypto";

export const LOGGED_OUT_COOKIE_NAME = "meridian_logged_out";

export interface AuthContext {
  userId: string;
  organizationId: string;
  email: string;
  name: string;
  role: UserRole;
  authMethod: "jwt_cookie" | "api_key" | "demo_default";
  scopes?: string[];
}

export class UnauthorizedError extends Error {
  status = 401;
}

export class ForbiddenError extends Error {
  status = 403;
}

export async function resolveAuthContext(request?: NextRequest): Promise<AuthContext | null> {
  const db = await ensureDatabaseReady();

  // 1. Bearer API Key check
  const authHeader = request?.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const rawKey = authHeader.slice("Bearer ".length).trim();
    const keyHash = sha256Hex(rawKey);
    const keyRows = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)))
      .limit(1);

    const keyRow = keyRows[0];
    if (!keyRow) {
      throw new UnauthorizedError("Invalid or revoked API key.");
    }

    await db
      .update(apiKeys)
      .set({ lastUsedAt: new Date().toISOString() })
      .where(eq(apiKeys.id, keyRow.id));

    const scopes = JSON.parse(keyRow.scopesJson) as string[];
    return {
      userId: keyRow.createdByUserId,
      organizationId: keyRow.organizationId,
      email: `api-key:${keyRow.keyPrefix}...${keyRow.lastFour}`,
      name: keyRow.name,
      role: "FINANCE_ADMIN",
      authMethod: "api_key",
      scopes,
    };
  }

  // 2. HTTP-only JWT Cookie
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const claims: SessionClaims | null = await verifySessionToken(token);
    if (claims) {
      return {
        ...claims,
        authMethod: "jwt_cookie",
      };
    }
  }

  // 3. Explicit sign-out flag check
  if (cookieStore.get(LOGGED_OUT_COOKIE_NAME)?.value === "1") {
    return null;
  }

  // 4. Instant sandbox demo fallback (first-time visitor convenience)
  const ownerRows = await db
    .select()
    .from(users)
    .where(and(eq(users.organizationId, DEMO_ORG_ID), eq(users.role, "OWNER")))
    .limit(1);

  const owner = ownerRows[0];
  if (!owner) return null;

  return {
    userId: owner.id,
    organizationId: owner.organizationId,
    email: owner.email,
    name: owner.name,
    role: owner.role,
    authMethod: "demo_default",
  };
}

export async function requireAuth(
  request: NextRequest,
  permission: Permission,
): Promise<AuthContext> {
  const ctx = await resolveAuthContext(request);
  if (!ctx) {
    throw new UnauthorizedError("Authentication required. Please sign in.");
  }

  if (ctx.authMethod === "api_key") {
    if (!ctx.scopes?.includes(permission)) {
      throw new ForbiddenError(`API key lacks required scope: "${permission}".`);
    }
    return ctx;
  }

  if (!hasPermission(ctx.role, permission)) {
    throw new ForbiddenError(
      `Role ${ctx.role} does not have "${permission}" permission. Switch to an authorized role.`,
    );
  }

  return ctx;
}

export function handleApiError(err: unknown) {
  if (err instanceof UnauthorizedError) {
    return NextResponse.json({ error: err.message }, { status: 401 });
  }
  if (err instanceof ForbiddenError) {
    return NextResponse.json({ error: err.message }, { status: 403 });
  }
  if (
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    typeof (err as { status: unknown }).status === "number"
  ) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: (err as { status: number }).status },
    );
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  return NextResponse.json({ error: message }, { status: 400 });
}
