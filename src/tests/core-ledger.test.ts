import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDatabase } from "@/db/client";
import { auditLogs, ledgerAccounts } from "@/db/schema";
import { DEMO_ORG_ID, ensureDatabaseReady } from "@/db/seed";
import { canonicalJson, hashPassword, verifyPassword } from "@/lib/crypto";
import { verifyAuditChain } from "@/services/audit";
import {
  getTrialBalance,
  IdempotencyConflictError,
  InsufficientFundsError,
  LedgerValidationError,
  postJournalEntry,
  reverseJournalEntry,
} from "@/services/ledger";

async function setupIsolatedDb() {
  const { db, client } = createDatabase("file::memory:");
  await ensureDatabaseReady(db, client);
  return { db, client };
}

const actor = {
  id: "usr_owner_aarav",
  email: "owner@meridianledger.dev",
  role: "OWNER",
};

describe("Double-Entry Ledger & Audit Chain", () => {
  it("seeds a mathematically balanced chart of accounts and unbroken audit chain", async () => {
    const { db } = await setupIsolatedDb();
    const trial = await getTrialBalance(db, DEMO_ORG_ID);

    expect(trial.balanced).toBe(true);
    expect(trial.equationImbalanceCents).toBe(0);
    expect(trial.legImbalanceCents).toBe(0);
    expect(trial.totalPendingCents).toBeGreaterThan(0);

    const chain = await verifyAuditChain(db, DEMO_ORG_ID);
    expect(chain.valid).toBe(true);
    expect(chain.checkedCount).toBeGreaterThanOrEqual(10);
    expect(chain.brokenAtSeq).toBeNull();
  });

  it("rejects unbalanced legs and insufficient funds when allowNegative is false", async () => {
    const { db } = await setupIsolatedDb();

    await expect(
      postJournalEntry(db, {
        organizationId: DEMO_ORG_ID,
        description: "Unbalanced entry",
        corridor: "DOMESTIC_ACH",
        counterparty: "Test Vendor",
        skipRiskCheck: true,
        legs: [
          { accountId: "acct_1010_treasury", direction: "DEBIT", amountCents: 10000 },
          { accountId: "acct_2010_payable", direction: "CREDIT", amountCents: 9500 },
        ],
        actor,
      }),
    ).rejects.toBeInstanceOf(LedgerValidationError);

    await expect(
      postJournalEntry(db, {
        organizationId: DEMO_ORG_ID,
        description: "Overdraft attempt",
        corridor: "DOMESTIC_ACH",
        counterparty: "Test Vendor",
        skipRiskCheck: true,
        legs: [
          { accountId: "acct_2010_payable", direction: "DEBIT", amountCents: 999_999_999 },
          { accountId: "acct_1010_treasury", direction: "CREDIT", amountCents: 999_999_999 },
        ],
        actor,
      }),
    ).rejects.toBeInstanceOf(InsufficientFundsError);
  });

  it("enforces Stripe-grade idempotency replay and 409 payload conflict detection", async () => {
    const { db } = await setupIsolatedDb();
    const idempotencyKey = "idem_test_transfer_001";

    const first = await postJournalEntry(db, {
      organizationId: DEMO_ORG_ID,
      description: "Idempotent supplier payout",
      corridor: "DOMESTIC_ACH",
      counterparty: "Helios Robotics Corp",
      idempotencyKey,
      legs: [
        { accountId: "acct_2010_payable", direction: "DEBIT", amountCents: 250_000 },
        { accountId: "acct_1010_treasury", direction: "CREDIT", amountCents: 250_000 },
      ],
      actor,
    });

    expect(first.idempotentReplay).toBe(false);
    expect(first.entry.status).toBe("POSTED");

    const [treasuryAfterFirst] = await db
      .select()
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.id, "acct_1010_treasury"));

    // Identical replay
    const replay = await postJournalEntry(db, {
      organizationId: DEMO_ORG_ID,
      description: "Idempotent supplier payout",
      corridor: "DOMESTIC_ACH",
      counterparty: "Helios Robotics Corp",
      idempotencyKey,
      legs: [
        { accountId: "acct_2010_payable", direction: "DEBIT", amountCents: 250_000 },
        { accountId: "acct_1010_treasury", direction: "CREDIT", amountCents: 250_000 },
      ],
      actor,
    });

    expect(replay.idempotentReplay).toBe(true);
    expect(replay.entry.id).toBe(first.entry.id);

    const [treasuryAfterReplay] = await db
      .select()
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.id, "acct_1010_treasury"));
    expect(treasuryAfterReplay.availableCents).toBe(treasuryAfterFirst.availableCents);

    // Mutated payload with same key -> 409 conflict
    await expect(
      postJournalEntry(db, {
        organizationId: DEMO_ORG_ID,
        description: "Idempotent supplier payout",
        corridor: "DOMESTIC_ACH",
        counterparty: "Helios Robotics Corp",
        idempotencyKey,
        legs: [
          { accountId: "acct_2010_payable", direction: "DEBIT", amountCents: 260_000 },
          { accountId: "acct_1010_treasury", direction: "CREDIT", amountCents: 260_000 },
        ],
        actor,
      }),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it("reverses a posted entry cleanly and detects audit log tampering", async () => {
    const { db } = await setupIsolatedDb();

    const posted = await postJournalEntry(db, {
      organizationId: DEMO_ORG_ID,
      description: "Reversible wire disbursement",
      corridor: "DOMESTIC_ACH",
      counterparty: "Apex Cloud Commerce",
      legs: [
        { accountId: "acct_2010_payable", direction: "DEBIT", amountCents: 300_000 },
        { accountId: "acct_1010_treasury", direction: "CREDIT", amountCents: 300_000 },
      ],
      actor,
    });

    const reversal = await reverseJournalEntry(db, {
      organizationId: DEMO_ORG_ID,
      entryId: posted.entry.id,
      reason: "Unit test reversal verification",
      actor,
    });

    expect(reversal.reversedEntryId).toBe(posted.entry.id);

    const trial = await getTrialBalance(db, DEMO_ORG_ID);
    expect(trial.balanced).toBe(true);

    // Verify chain passes before tampering
    const beforeTamper = await verifyAuditChain(db, DEMO_ORG_ID);
    expect(beforeTamper.valid).toBe(true);

    // Simulate direct SQL tampering of an audit row
    const rows = await db.select().from(auditLogs).limit(1);
    await db
      .update(auditLogs)
      .set({ action: "tampered.action" })
      .where(eq(auditLogs.seq, rows[0].seq));

    const afterTamper = await verifyAuditChain(db, DEMO_ORG_ID);
    expect(afterTamper.valid).toBe(false);
    expect(afterTamper.brokenAtSeq).toBe(rows[0].seq);
  });

  it("verifies scrypt passwords and deterministic canonical JSON hashing", () => {
    const hash = hashPassword("Meridian@2026");
    expect(verifyPassword("Meridian@2026", hash)).toBe(true);
    expect(verifyPassword("WrongPass!", hash)).toBe(false);

    expect(canonicalJson({ b: 2, a: { d: 4, c: 3 } })).toBe(
      canonicalJson({ a: { c: 3, d: 4 }, b: 2 }),
    );
  });
});
