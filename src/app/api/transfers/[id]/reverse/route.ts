import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { reverseJournalEntry } from "@/services/ledger";

const reverseSchema = z.object({
  reason: z.string().min(3).max(200),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(request, "ledger:reverse");
    const { id } = await context.params;
    const body = reverseSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const reversal = await reverseJournalEntry(db, {
      organizationId: auth.organizationId,
      entryId: id,
      reason: body.reason,
      actor: {
        id: auth.userId,
        email: auth.email,
        role: auth.role,
      },
    });

    return NextResponse.json({ reversal }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
