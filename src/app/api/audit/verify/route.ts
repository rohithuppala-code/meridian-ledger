import { NextResponse, type NextRequest } from "next/server";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { verifyAuditChain } from "@/services/audit";

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "audit:read");
    const db = await ensureDatabaseReady();
    const verification = await verifyAuditChain(db, auth.organizationId);
    return NextResponse.json({ verification });
  } catch (err) {
    return handleApiError(err);
  }
}
