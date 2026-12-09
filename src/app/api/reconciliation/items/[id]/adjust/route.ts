import { NextResponse, type NextRequest } from "next/server";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { adjustReconciliationItem } from "@/services/reconciliation";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(request, "reconciliation:write");
    const { id } = await context.params;
    const db = await ensureDatabaseReady();

    const result = await adjustReconciliationItem(db, {
      organizationId: auth.organizationId,
      itemId: id,
      actor: {
        id: auth.userId,
        email: auth.email,
        role: auth.role,
      },
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
