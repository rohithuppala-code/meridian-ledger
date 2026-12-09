import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { reviewHeldJournalEntry } from "@/services/ledger";

const decisionSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ entryId: string }> },
) {
  try {
    const auth = await requireAuth(request, "risk:review");
    const { entryId } = await context.params;
    const body = decisionSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const entry = await reviewHeldJournalEntry(db, {
      organizationId: auth.organizationId,
      entryId,
      decision: body.decision,
      actor: {
        id: auth.userId,
        email: auth.email,
        role: auth.role,
      },
    });

    return NextResponse.json({ entry });
  } catch (err) {
    return handleApiError(err);
  }
}
