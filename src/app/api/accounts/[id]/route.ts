import { and, desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { journalEntries, journalLegs, ledgerAccounts } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(request, "ledger:read");
    const { id } = await context.params;
    const db = await ensureDatabaseReady();

    const rows = await db
      .select()
      .from(ledgerAccounts)
      .where(and(eq(ledgerAccounts.id, id), eq(ledgerAccounts.organizationId, auth.organizationId)))
      .limit(1);

    const account = rows[0];
    if (!account) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    const legs = await db
      .select({
        legId: journalLegs.id,
        journalEntryId: journalLegs.journalEntryId,
        direction: journalLegs.direction,
        amountCents: journalLegs.amountCents,
        balanceAfterCents: journalLegs.balanceAfterCents,
        createdAt: journalLegs.createdAt,
        reference: journalEntries.reference,
        description: journalEntries.description,
        status: journalEntries.status,
        counterparty: journalEntries.counterparty,
        corridor: journalEntries.corridor,
      })
      .from(journalLegs)
      .innerJoin(journalEntries, eq(journalLegs.journalEntryId, journalEntries.id))
      .where(eq(journalLegs.accountId, account.id))
      .orderBy(desc(journalLegs.createdAt))
      .limit(40);

    return NextResponse.json({ account, legs });
  } catch (err) {
    return handleApiError(err);
  }
}
