import { desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { auditLogs } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { verifyAuditChain } from "@/services/audit";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "audit:read");
    const db = await ensureDatabaseReady();

    const [logs, verification] = await Promise.all([
      db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.organizationId, auth.organizationId))
        .orderBy(desc(auditLogs.seq))
        .limit(80),
      verifyAuditChain(db, auth.organizationId),
    ]);

    return NextResponse.json({ logs, verification });
  } catch (err) {
    return handleApiError(err);
  }
}
