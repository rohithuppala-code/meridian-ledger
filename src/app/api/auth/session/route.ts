import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { organizations, users } from "@/db/schema";
import { ensureDatabaseReady, DEMO_ORG_ID } from "@/db/seed";
import { ROLE_PERMISSIONS } from "@/lib/auth";
import { handleApiError, resolveAuthContext } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const db = await ensureDatabaseReady();
    const auth = await resolveAuthContext(request);

    const orgRows = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, auth?.organizationId ?? DEMO_ORG_ID))
      .limit(1);

    const teamUsers = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        avatarInitials: users.avatarInitials,
      })
      .from(users)
      .where(eq(users.organizationId, auth?.organizationId ?? DEMO_ORG_ID));

    return NextResponse.json({
      authenticated: Boolean(auth),
      session: auth
        ? {
            ...auth,
            permissions: auth.scopes ?? ROLE_PERMISSIONS[auth.role],
          }
        : null,
      organization: orgRows[0] ?? null,
      demoIdentities: teamUsers,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
