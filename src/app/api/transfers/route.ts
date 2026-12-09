import { desc, eq, inArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { journalEntries, journalLegs, ledgerAccounts } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { postJournalEntry } from "@/services/ledger";

export const dynamic = "force-dynamic";

const legSchema = z.object({
  accountId: z.string().min(1),
  direction: z.enum(["DEBIT", "CREDIT"]),
  amountCents: z.number().int().positive(),
});

const createTransferSchema = z.object({
  reference: z.string().max(48).optional(),
  description: z.string().min(3).max(200),
  corridor: z
    .enum(["DOMESTIC_ACH", "WIRE_SWIFT", "SEPA_INSTANT", "INTERNAL_POOL", "CARD_SETTLEMENT"])
    .default("DOMESTIC_ACH"),
  counterparty: z.string().min(2).max(120),
  currency: z.string().length(3).default("USD"),
  idempotencyKey: z.string().max(120).optional(),
  legs: z.array(legSchema).min(2),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "ledger:read");
    const db = await ensureDatabaseReady();

    const statusFilter = request.nextUrl.searchParams.get("status");
    const search = request.nextUrl.searchParams.get("q")?.trim().toLowerCase() ?? "";

    const [accounts, allEntries] = await Promise.all([
      db
        .select()
        .from(ledgerAccounts)
        .where(eq(ledgerAccounts.organizationId, auth.organizationId)),
      db
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.organizationId, auth.organizationId))
        .orderBy(desc(journalEntries.createdAt)),
    ]);

    const filtered = allEntries.filter((entry) => {
      if (statusFilter && statusFilter !== "ALL" && entry.status !== statusFilter) {
        return false;
      }
      if (!search) return true;
      return (
        entry.reference.toLowerCase().includes(search) ||
        entry.description.toLowerCase().includes(search) ||
        entry.counterparty.toLowerCase().includes(search) ||
        (entry.idempotencyKey?.toLowerCase().includes(search) ?? false)
      );
    });

    const entryIds = filtered.map((e) => e.id);
    const legs =
      entryIds.length > 0
        ? await db.select().from(journalLegs).where(inArray(journalLegs.journalEntryId, entryIds))
        : [];

    const accountMap = new Map(accounts.map((a) => [a.id, a]));
    const legsByEntry = new Map<string, Array<Record<string, unknown>>>();

    for (const leg of legs) {
      const acct = accountMap.get(leg.accountId);
      const list = legsByEntry.get(leg.journalEntryId) ?? [];
      list.push({
        ...leg,
        accountCode: acct?.code ?? leg.accountId,
        accountName: acct?.name ?? "Unknown Account",
        accountCategory: acct?.category ?? "ASSET",
      });
      legsByEntry.set(leg.journalEntryId, list);
    }

    return NextResponse.json({
      entries: filtered.map((entry) => ({
        ...entry,
        riskFactors: JSON.parse(entry.riskFactorsJson || "[]"),
        legs: legsByEntry.get(entry.id) ?? [],
      })),
      accounts,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "ledger:write");
    const body = createTransferSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const headerKey = request.headers.get("idempotency-key")?.trim();
    const idempotencyKey = body.idempotencyKey?.trim() || headerKey || undefined;

    const result = await postJournalEntry(db, {
      organizationId: auth.organizationId,
      reference: body.reference,
      description: body.description,
      corridor: body.corridor,
      counterparty: body.counterparty,
      currency: body.currency,
      idempotencyKey,
      legs: body.legs,
      actor: {
        id: auth.userId,
        email: auth.email,
        role: auth.role,
      },
    });

    return NextResponse.json(
      {
        idempotentReplay: result.idempotentReplay,
        entry: result.entry,
      },
      {
        status: result.idempotentReplay ? 200 : 201,
        headers: {
          "X-Idempotent-Replay": result.idempotentReplay ? "true" : "false",
        },
      },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
