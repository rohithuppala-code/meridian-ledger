import { and, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { users } from "@/db/schema";
import { DEMO_ORG_ID, ensureDatabaseReady } from "@/db/seed";
import { ROLE_PERMISSIONS, SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth";
import { handleApiError, LOGGED_OUT_COOKIE_NAME } from "@/lib/server-auth";
import { appendAuditLog } from "@/services/audit";

const switchSchema = z.object({
  role: z.enum(["OWNER", "FINANCE_ADMIN", "RISK_ANALYST", "AUDITOR"]),
});

export async function POST(request: NextRequest) {
  try {
    const body = switchSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const rows = await db
      .select()
      .from(users)
      .where(and(eq(users.organizationId, DEMO_ORG_ID), eq(users.role, body.role)))
      .limit(1);

    const user = rows[0];
    if (!user) {
      return NextResponse.json({ error: "Demo identity for role not found." }, { status: 404 });
    }

    const token = await signSessionToken({
      userId: user.id,
      organizationId: user.organizationId,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    await appendAuditLog(db, {
      organizationId: user.organizationId,
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: "auth.role_switched",
      resourceType: "user",
      resourceId: user.id,
      metadata: { switchedToRole: user.role },
    });

    const response = NextResponse.json({
      session: {
        userId: user.id,
        organizationId: user.organizationId,
        email: user.email,
        name: user.name,
        role: user.role,
        authMethod: "jwt_cookie",
        permissions: ROLE_PERMISSIONS[user.role],
      },
    });

    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    response.cookies.delete(LOGGED_OUT_COOKIE_NAME);
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
