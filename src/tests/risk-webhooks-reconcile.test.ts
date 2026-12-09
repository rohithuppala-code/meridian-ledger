import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDatabase } from "@/db/client";
import { ledgerAccounts, riskRules } from "@/db/schema";
import { DEMO_ORG_ID, ensureDatabaseReady } from "@/db/seed";
import { signWebhookPayload, verifyWebhookSignature } from "@/lib/crypto";
import {
  getTrialBalance,
  postJournalEntry,
  reviewHeldJournalEntry,
} from "@/services/ledger";
import {
  adjustReconciliationItem,
  parseSettlementCsv,
  runReconciliationBatch,
} from "@/services/reconciliation";
import { evaluateRiskRulesPure } from "@/services/risk";
import { dispatchWebhookEvent, replayWebhookDelivery } from "@/services/webhooks";

async function setupIsolatedDb() {
  const { db, client } = createDatabase("file::memory:");
  await ensureDatabaseReady(db, client);
  return { db, client };
}

const actor = {
  id: "usr_risk_vikram",
  email: "risk@meridianledger.dev",
  role: "RISK_ANALYST",
};

describe("Risk Engine, Webhooks & Reconciliation", () => {
  it("evaluates structuring, high-value holds, and sanctioned blocks deterministically", async () => {
    const { db } = await setupIsolatedDb();
    const rules = await db
      .select()
      .from(riskRules)
      .where(eq(riskRules.organizationId, DEMO_ORG_ID));

    const clean = evaluateRiskRulesPure(rules, {
      amountCents: 450_000,
      corridor: "DOMESTIC_ACH",
      counterparty: "Apex Cloud Commerce",
      recentTxCountLastHour: 1,
    });
    expect(clean.decision).toBe("ALLOW");
    expect(clean.score).toBe(0);

    const structuring = evaluateRiskRulesPure(rules, {
      amountCents: 950_000, // $9,500
      corridor: "DOMESTIC_ACH",
      counterparty: "Apex Cloud Commerce",
      recentTxCountLastHour: 1,
    });
    expect(structuring.decision).toBe("HOLD");
    expect(structuring.factors.some((f) => f.ruleType === "STRUCTURING_PATTERN")).toBe(true);

    const blocked = evaluateRiskRulesPure(rules, {
      amountCents: 120_000,
      corridor: "WIRE_SWIFT",
      counterparty: "Offshore Shell Holdings Ltd",
      recentTxCountLastHour: 1,
    });
    expect(blocked.decision).toBe("BLOCK");
    expect(blocked.score).toBeGreaterThanOrEqual(85);
  });

  it("holds high-risk transfer in pendingCents and settles cleanly on approval", async () => {
    const { db } = await setupIsolatedDb();

    const [beforeTreasury] = await db
      .select()
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.id, "acct_1010_treasury"));

    const held = await postJournalEntry(db, {
      organizationId: DEMO_ORG_ID,
      description: "High-value SWIFT disbursement",
      corridor: "WIRE_SWIFT",
      counterparty: "Nordic Marine Corp",
      legs: [
        { accountId: "acct_2010_payable", direction: "DEBIT", amountCents: 3_000_000 },
        { accountId: "acct_1010_treasury", direction: "CREDIT", amountCents: 3_000_000 },
      ],
      actor,
    });

    expect(held.entry.status).toBe("PENDING_REVIEW");

    const [duringHoldTreasury] = await db
      .select()
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.id, "acct_1010_treasury"));
    expect(duringHoldTreasury.availableCents).toBe(beforeTreasury.availableCents);
    expect(duringHoldTreasury.pendingCents).toBe(beforeTreasury.pendingCents + 3_000_000);

    const approved = await reviewHeldJournalEntry(db, {
      organizationId: DEMO_ORG_ID,
      entryId: held.entry.id,
      decision: "APPROVE",
      actor,
    });
    expect(approved.status).toBe("POSTED");

    const [afterApproveTreasury] = await db
      .select()
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.id, "acct_1010_treasury"));
    expect(afterApproveTreasury.availableCents).toBe(beforeTreasury.availableCents - 3_000_000);
    expect(afterApproveTreasury.pendingCents).toBe(beforeTreasury.pendingCents);

    const trial = await getTrialBalance(db, DEMO_ORG_ID);
    expect(trial.balanced).toBe(true);
  });

  it("signs, verifies, fails, and replays HMAC-SHA256 webhooks", async () => {
    const { db } = await setupIsolatedDb();

    const secret = "whsec_test_1234567890";
    const payload = JSON.stringify({ event: "transfer.posted", amountCents: 50000 });
    const header = signWebhookPayload(secret, 1733740000, payload);
    expect(verifyWebhookSignature(secret, header, payload).valid).toBe(true);
    expect(verifyWebhookSignature(secret, header, `${payload} `).valid).toBe(false);

    const deliveries = await dispatchWebhookEvent(
      db,
      DEMO_ORG_ID,
      "transfer.posted",
      { reference: "TXN-FAIL-TEST" },
      { forceSimulateFailure: true },
    );
    expect(deliveries.length).toBeGreaterThan(0);
    expect(deliveries[0].status).toBe("RETRYING");

    const replayed = await replayWebhookDelivery(db, {
      organizationId: DEMO_ORG_ID,
      deliveryId: deliveries[0].id,
      simulateFail: false,
      actor,
    });
    expect(replayed.status).toBe("DELIVERED");
    expect(replayed.attemptCount).toBe(2);
  });

  it("parses settlement CSV, classifies discrepancies, and posts balanced fee adjustments", async () => {
    const { db } = await setupIsolatedDb();

    const csv = [
      "externalRef,counterparty,amountCents,feeCents,settledAt",
      "TXN-2026-1001,Apex Cloud Commerce,18500000,0,2026-12-08",
      "TXN-2026-1002,Northstar Logistics Inc,14180000,20000,2026-12-08",
      "BANK-WIRE-7781,Zenith Aerospace,540000,0,2026-12-08",
    ].join("\n");

    const parsed = parseSettlementCsv(csv);
    expect(parsed).toHaveLength(3);

    const batch = await runReconciliationBatch(db, {
      organizationId: DEMO_ORG_ID,
      filename: "test_settlement.csv",
      csvText: csv,
      actor,
    });

    expect(batch.exactMatches).toBe(1);
    expect(batch.feeVariances).toBe(1);
    expect(batch.unmatchedCount).toBe(1);

    const feeItem = batch.items.find((i) => i.matchStatus === "FEE_VARIANCE")!;
    const adj = await adjustReconciliationItem(db, {
      organizationId: DEMO_ORG_ID,
      itemId: feeItem.id,
      actor,
    });
    expect(adj.adjustmentJournalId).toBeTruthy();

    const trial = await getTrialBalance(db, DEMO_ORG_ID);
    expect(trial.balanced).toBe(true);
  });
});
