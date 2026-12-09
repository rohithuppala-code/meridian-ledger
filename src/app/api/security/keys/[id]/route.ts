import { and, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { apiKeys } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { appendAuditLog } from "@/services/audit";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(request, "security:manage");
    const { id } = await context.params;
    const db = await ensureDatabaseReady();

    const revokedAt = new Date().toISOString();
    await db
      .update(apiKeys)
      .set({ revokedAt })
      .where(and(eq(apiKeys.id, id), eq(apiKeys.organizationId, auth.organizationId)));

    await appendAuditLog(db, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      action: "api_key.revoked",
      resourceType: "api_key",
      resourceId: id,
      createdAt: revokedAt,
    });

    return NextResponse.json({ revoked: true, revokedAt });
  } catch (err) {
    return handleApiError(err);
  }
}
