import { SignJWT, jwtVerify } from "jose";

export type UserRole = "OWNER" | "FINANCE_ADMIN" | "RISK_ANALYST" | "AUDITOR";

export type Permission =
  | "ledger:read"
  | "ledger:write"
  | "ledger:reverse"
  | "accounts:write"
  | "risk:read"
  | "risk:review"
  | "risk:rules"
  | "webhooks:read"
  | "webhooks:manage"
  | "reconciliation:read"
  | "reconciliation:write"
  | "audit:read"
  | "security:manage";

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  OWNER: [
    "ledger:read",
    "ledger:write",
    "ledger:reverse",
    "accounts:write",
    "risk:read",
    "risk:review",
    "risk:rules",
    "webhooks:read",
    "webhooks:manage",
    "reconciliation:read",
    "reconciliation:write",
    "audit:read",
    "security:manage",
  ],
  FINANCE_ADMIN: [
    "ledger:read",
    "ledger:write",
    "ledger:reverse",
    "accounts:write",
    "risk:read",
    "webhooks:read",
    "webhooks:manage",
    "reconciliation:read",
    "reconciliation:write",
    "audit:read",
  ],
  RISK_ANALYST: [
    "ledger:read",
    "risk:read",
    "risk:review",
    "risk:rules",
    "webhooks:read",
    "audit:read",
  ],
  AUDITOR: ["ledger:read", "risk:read", "webhooks:read", "reconciliation:read", "audit:read"],
};

export const ALL_PERMISSIONS: readonly Permission[] = ROLE_PERMISSIONS.OWNER;

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export const SESSION_COOKIE_NAME = "meridian_session";

function getSecretKey(): Uint8Array {
  const secret =
    process.env.AUTH_SECRET ?? "meridian-ledger-dev-secret-change-in-production-32chars";
  return new TextEncoder().encode(secret);
}

export interface SessionClaims {
  userId: string;
  organizationId: string;
  email: string;
  name: string;
  role: UserRole;
}

export async function signSessionToken(claims: SessionClaims): Promise<string> {
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (
      typeof payload.userId !== "string" ||
      typeof payload.organizationId !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.name !== "string" ||
      typeof payload.role !== "string"
    ) {
      return null;
    }
    return {
      userId: payload.userId,
      organizationId: payload.organizationId,
      email: payload.email,
      name: payload.name,
      role: payload.role as UserRole,
    };
  } catch {
    return null;
  }
}
