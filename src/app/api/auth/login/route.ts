import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { users } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { ROLE_PERMISSIONS, SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth";
import { verifyPassword } from "@/lib/crypto";
import { handleApiError, LOGGED_OUT_COOKIE_NAME } from "@/lib/server-auth";
import { appendAuditLog } from "@/services/audit";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: NextRequest) {
  try {
    const body = loginSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, body.email.toLowerCase().trim()))
      .limit(1);

    const user = rows[0];
    if (!user || !verifyPassword(body.password, user.passwordHash)) {
      return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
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
      action: "auth.login",
      resourceType: "user",
      resourceId: user.id,
      metadata: { method: "password" },
    });

    const response = NextResponse.json({
      user: {
        userId: user.id,
        organizationId: user.organizationId,
        email: user.email,
        name: user.name,
        role: user.role,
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
