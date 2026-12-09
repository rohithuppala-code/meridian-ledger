import { asc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ledgerAccounts } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { newId } from "@/lib/crypto";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { appendAuditLog } from "@/services/audit";
import { getTrialBalance } from "@/services/ledger";

export const dynamic = "force-dynamic";

const createAccountSchema = z.object({
  code: z
    .string()
    .min(3)
    .max(32)
    .regex(/^[A-Z0-9-]+$/, "Code must contain uppercase letters, numbers, and hyphens."),
  name: z.string().min(2).max(80),
  category: z.enum(["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"]),
  currency: z.string().length(3).default("USD"),
  allowNegative: z.boolean().default(false),
  description: z.string().max(240).default(""),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "ledger:read");
    const db = await ensureDatabaseReady();

    const [accounts, trialBalance] = await Promise.all([
      db
        .select()
        .from(ledgerAccounts)
        .where(eq(ledgerAccounts.organizationId, auth.organizationId))
        .orderBy(asc(ledgerAccounts.code)),
      getTrialBalance(db, auth.organizationId),
    ]);

    return NextResponse.json({ accounts, trialBalance });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "accounts:write");
    const body = createAccountSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const normalBalance =
      body.category === "ASSET" || body.category === "EXPENSE" ? "DEBIT" : "CREDIT";

    const id = newId("acct");
    const createdAt = new Date().toISOString();

    await db.insert(ledgerAccounts).values({
      id,
      organizationId: auth.organizationId,
      code: body.code.toUpperCase(),
      name: body.name,
      category: body.category,
      normalBalance,
      currency: body.currency.toUpperCase(),
      allowNegative: body.allowNegative,
      availableCents: 0,
      pendingCents: 0,
      description: body.description,
      createdAt,
    });

    await appendAuditLog(db, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      action: "account.created",
      resourceType: "ledger_account",
      resourceId: id,
      metadata: { code: body.code, category: body.category, normalBalance },
      createdAt,
    });

    const [created] = await db
      .select()
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.id, id))
      .limit(1);

    return NextResponse.json({ account: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
