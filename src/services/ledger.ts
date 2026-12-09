import { and, desc, eq, inArray } from "drizzle-orm";
import type { AppDatabase } from "@/db/client";
import {
  idempotencyRecords,
  journalEntries,
  journalLegs,
  ledgerAccounts,
} from "@/db/schema";
import { canonicalJson, newId, sha256Hex } from "@/lib/crypto";
import { publishTelemetryEvent } from "@/lib/events";
import { appendAuditLog } from "@/services/audit";
import { evaluateTransferRisk, type RiskFactor } from "@/services/risk";
import { dispatchWebhookEvent } from "@/services/webhooks";

export class LedgerValidationError extends Error {
  status = 400;
}

export class InsufficientFundsError extends Error {
  status = 422;
}

export class IdempotencyConflictError extends Error {
  status = 409;
}

export interface LegInput {
  accountId: string;
  direction: "DEBIT" | "CREDIT";
  amountCents: number;
}

export function computeBalanceDelta(
  normalBalance: "DEBIT" | "CREDIT",
  direction: "DEBIT" | "CREDIT",
  amountCents: number,
): number {
  return normalBalance === direction ? amountCents : -amountCents;
}

export function validateBalancedLegs(legs: LegInput[]): { totalCents: number } {
  if (legs.length < 2) {
    throw new LedgerValidationError("A double-entry journal requires at least 2 legs.");
  }

  let debitTotal = 0;
  let creditTotal = 0;

  for (const leg of legs) {
    if (!Number.isInteger(leg.amountCents) || leg.amountCents <= 0) {
      throw new LedgerValidationError("Every journal leg amountCents must be a positive integer.");
    }
    if (leg.direction === "DEBIT") {
      debitTotal += leg.amountCents;
    } else {
      creditTotal += leg.amountCents;
    }
  }

  if (debitTotal !== creditTotal || debitTotal <= 0) {
    throw new LedgerValidationError(
      `Unbalanced journal entry: DEBIT (${debitTotal}) must equal CREDIT (${creditTotal}).`,
    );
  }

  return { totalCents: debitTotal };
}

export interface PostJournalEntryInput {
  organizationId: string;
  reference?: string;
  description: string;
  corridor: "DOMESTIC_ACH" | "WIRE_SWIFT" | "SEPA_INSTANT" | "INTERNAL_POOL" | "CARD_SETTLEMENT";
  counterparty: string;
  currency?: string;
  idempotencyKey?: string;
  legs: LegInput[];
  skipRiskCheck?: boolean;
  createdAt?: string;
  actor: {
    id: string;
    email: string;
    role: string;
  };
}

export async function postJournalEntry(db: AppDatabase, input: PostJournalEntryInput) {
  const { totalCents } = validateBalancedLegs(input.legs);
  const currency = input.currency ?? "USD";
  const requestHash = sha256Hex(
    canonicalJson({
      description: input.description,
      corridor: input.corridor,
      counterparty: input.counterparty,
      currency,
      legs: input.legs,
    }),
  );

  // 1. Idempotency check before side effects
  if (input.idempotencyKey) {
    const existingIdem = await db
      .select()
      .from(idempotencyRecords)
      .where(
        and(
          eq(idempotencyRecords.organizationId, input.organizationId),
          eq(idempotencyRecords.idempotencyKey, input.idempotencyKey),
        ),
      )
      .limit(1);

    if (existingIdem[0]) {
      if (existingIdem[0].requestHash !== requestHash) {
        throw new IdempotencyConflictError(
          `Idempotency key "${input.idempotencyKey}" was previously used with a different payload.`,
        );
      }
      return {
        idempotentReplay: true,
        status: existingIdem[0].responseStatus,
        entry: JSON.parse(existingIdem[0].responseBodyJson),
      };
    }
  }

  // 2. Risk & velocity screening
  const riskEval = input.skipRiskCheck
    ? { score: 0, decision: "ALLOW" as const, factors: [] as RiskFactor[] }
    : await evaluateTransferRisk(db, {
        organizationId: input.organizationId,
        amountCents: totalCents,
        corridor: input.corridor,
        counterparty: input.counterparty,
      });

  const entryStatus =
    riskEval.decision === "BLOCK"
      ? ("REJECTED" as const)
      : riskEval.decision === "HOLD"
        ? ("PENDING_REVIEW" as const)
        : ("POSTED" as const);

  const nowIso = input.createdAt ?? new Date().toISOString();
  const entryId = newId("je");
  const reference =
    input.reference ?? `TXN-${nowIso.slice(0, 10).replace(/-/g, "")}-${entryId.slice(-6).toUpperCase()}`;

  // 3. Atomic double-entry transaction
  const createdEntry = await db.transaction(async (tx) => {
    const uniqueAccountIds = [...new Set(input.legs.map((l) => l.accountId))];
    const accountRows = await tx
      .select()
      .from(ledgerAccounts)
      .where(
        and(
          eq(ledgerAccounts.organizationId, input.organizationId),
          inArray(ledgerAccounts.id, uniqueAccountIds),
        ),
      );

    const accountMap = new Map(accountRows.map((a) => [a.id, { ...a }]));
    if (accountMap.size !== uniqueAccountIds.length) {
      throw new LedgerValidationError("One or more referenced accounts do not exist.");
    }

    const legSnapshots: Array<{
      id: string;
      accountId: string;
      direction: "DEBIT" | "CREDIT";
      amountCents: number;
      balanceAfterCents: number;
    }> = [];

    for (const leg of input.legs) {
      const account = accountMap.get(leg.accountId)!;
      const delta = computeBalanceDelta(account.normalBalance, leg.direction, leg.amountCents);

      if (entryStatus === "POSTED") {
        const nextAvailable = account.availableCents + delta;
        if (!account.allowNegative && nextAvailable < 0) {
          throw new InsufficientFundsError(
            `Account ${account.code} (${account.name}) cannot drop below $0.00 (attempted balance: ${(nextAvailable / 100).toFixed(2)}).`,
          );
        }
        account.availableCents = nextAvailable;
        legSnapshots.push({
          id: newId("leg"),
          accountId: leg.accountId,
          direction: leg.direction,
          amountCents: leg.amountCents,
          balanceAfterCents: nextAvailable,
        });
      } else if (entryStatus === "PENDING_REVIEW") {
        account.pendingCents += leg.amountCents;
        legSnapshots.push({
          id: newId("leg"),
          accountId: leg.accountId,
          direction: leg.direction,
          amountCents: leg.amountCents,
          balanceAfterCents: account.availableCents,
        });
      } else {
        legSnapshots.push({
          id: newId("leg"),
          accountId: leg.accountId,
          direction: leg.direction,
          amountCents: leg.amountCents,
          balanceAfterCents: account.availableCents,
        });
      }
    }

    // Persist updated balances
    if (entryStatus === "POSTED" || entryStatus === "PENDING_REVIEW") {
      for (const account of accountMap.values()) {
        await tx
          .update(ledgerAccounts)
          .set({
            availableCents: account.availableCents,
            pendingCents: account.pendingCents,
          })
          .where(eq(ledgerAccounts.id, account.id));
      }
    }

    const entryRecord = {
      id: entryId,
      organizationId: input.organizationId,
      reference,
      idempotencyKey: input.idempotencyKey ?? null,
      payloadHash: requestHash,
      description: input.description,
      status: entryStatus,
      currency,
      totalCents,
      corridor: input.corridor,
      counterparty: input.counterparty,
      riskScore: riskEval.score,
      riskDecision: riskEval.decision,
      riskFactorsJson: JSON.stringify(riskEval.factors),
      reversedEntryId: null,
      createdByUserId: input.actor.id,
      reviewedByUserId: null,
      reviewedAt: null,
      postedAt: entryStatus === "POSTED" ? nowIso : null,
      createdAt: nowIso,
    };

    await tx.insert(journalEntries).values(entryRecord);

    for (const snap of legSnapshots) {
      await tx.insert(journalLegs).values({
        id: snap.id,
        journalEntryId: entryId,
        accountId: snap.accountId,
        direction: snap.direction,
        amountCents: snap.amountCents,
        balanceAfterCents: snap.balanceAfterCents,
        createdAt: nowIso,
      });
    }

    const responsePayload = {
      ...entryRecord,
      legs: legSnapshots,
      riskFactors: riskEval.factors,
    };

    if (input.idempotencyKey) {
      await tx.insert(idempotencyRecords).values({
        id: newId("idem"),
        organizationId: input.organizationId,
        idempotencyKey: input.idempotencyKey,
        requestHash,
        responseStatus: 201,
        responseBodyJson: JSON.stringify(responsePayload),
        journalEntryId: entryId,
        createdAt: nowIso,
      });
    }

    await appendAuditLog(tx, {
      organizationId: input.organizationId,
      actorId: input.actor.id,
      actorEmail: input.actor.email,
      actorRole: input.actor.role,
      action:
        entryStatus === "POSTED"
          ? "transfer.posted"
          : entryStatus === "PENDING_REVIEW"
            ? "transfer.held"
            : "transfer.blocked",
      resourceType: "journal_entry",
      resourceId: entryId,
      metadata: {
        reference,
        totalCents,
        corridor: input.corridor,
        counterparty: input.counterparty,
        riskScore: riskEval.score,
        riskDecision: riskEval.decision,
      },
      createdAt: nowIso,
    });

    return responsePayload;
  });

  // 4. Outbox webhook + SSE telemetry (outside transaction)
  if (!input.skipRiskCheck) {
    const webhookEvent =
      entryStatus === "POSTED"
        ? "transfer.posted"
        : entryStatus === "PENDING_REVIEW"
          ? "transfer.held"
          : "transfer.blocked";

    await dispatchWebhookEvent(db, input.organizationId, webhookEvent, {
      journalEntryId: createdEntry.id,
      reference: createdEntry.reference,
      status: createdEntry.status,
      totalCents: createdEntry.totalCents,
      currency: createdEntry.currency,
      corridor: createdEntry.corridor,
      counterparty: createdEntry.counterparty,
      riskScore: createdEntry.riskScore,
    });

    publishTelemetryEvent({
      id: newId("tel"),
      organizationId: input.organizationId,
      type: entryStatus === "POSTED" ? "ledger.posted" : "ledger.held",
      title:
        entryStatus === "POSTED"
          ? `Transfer Settled (${createdEntry.reference})`
          : entryStatus === "PENDING_REVIEW"
            ? `Risk Hold Triggered (Score ${createdEntry.riskScore})`
            : `Transfer Blocked by Risk Engine`,
      detail: `${createdEntry.counterparty} · ${createdEntry.corridor}`,
      amountCents: createdEntry.totalCents,
      severity:
        entryStatus === "POSTED"
          ? "success"
          : entryStatus === "PENDING_REVIEW"
            ? "warning"
            : "danger",
      timestamp: nowIso,
    });
  }

  return {
    idempotentReplay: false,
    status: 201,
    entry: createdEntry,
  };
}

export async function reviewHeldJournalEntry(
  db: AppDatabase,
  params: {
    organizationId: string;
    entryId: string;
    decision: "APPROVE" | "REJECT";
    actor: { id: string; email: string; role: string };
  },
) {
  const nowIso = new Date().toISOString();

  const updated = await db.transaction(async (tx) => {
    const entryRows = await tx
      .select()
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.id, params.entryId),
          eq(journalEntries.organizationId, params.organizationId),
        ),
      )
      .limit(1);

    const entry = entryRows[0];
    if (!entry) {
      throw new LedgerValidationError("Journal entry not found.");
    }
    if (entry.status !== "PENDING_REVIEW") {
      throw new LedgerValidationError(`Entry ${entry.reference} is not pending review.`);
    }

    const legs = await tx
      .select()
      .from(journalLegs)
      .where(eq(journalLegs.journalEntryId, entry.id));

    const uniqueAccountIds = [...new Set(legs.map((l) => l.accountId))];
    const accountRows = await tx
      .select()
      .from(ledgerAccounts)
      .where(inArray(ledgerAccounts.id, uniqueAccountIds));
    const accountMap = new Map(accountRows.map((a) => [a.id, { ...a }]));

    for (const leg of legs) {
      const account = accountMap.get(leg.accountId)!;
      account.pendingCents = Math.max(0, account.pendingCents - leg.amountCents);

      if (params.decision === "APPROVE") {
        const delta = computeBalanceDelta(account.normalBalance, leg.direction, leg.amountCents);
        const nextAvailable = account.availableCents + delta;
        if (!account.allowNegative && nextAvailable < 0) {
          throw new InsufficientFundsError(
            `Cannot settle: account ${account.code} would become negative.`,
          );
        }
        account.availableCents = nextAvailable;
        await tx
          .update(journalLegs)
          .set({ balanceAfterCents: nextAvailable })
          .where(eq(journalLegs.id, leg.id));
      }
    }

    for (const account of accountMap.values()) {
      await tx
        .update(ledgerAccounts)
        .set({
          availableCents: account.availableCents,
          pendingCents: account.pendingCents,
        })
        .where(eq(ledgerAccounts.id, account.id));
    }

    const nextStatus = params.decision === "APPROVE" ? "POSTED" : "REJECTED";
    await tx
      .update(journalEntries)
      .set({
        status: nextStatus,
        reviewedByUserId: params.actor.id,
        reviewedAt: nowIso,
        postedAt: params.decision === "APPROVE" ? nowIso : null,
      })
      .where(eq(journalEntries.id, entry.id));

    await appendAuditLog(tx, {
      organizationId: params.organizationId,
      actorId: params.actor.id,
      actorEmail: params.actor.email,
      actorRole: params.actor.role,
      action: params.decision === "APPROVE" ? "risk.approved" : "risk.rejected",
      resourceType: "journal_entry",
      resourceId: entry.id,
      metadata: {
        reference: entry.reference,
        totalCents: entry.totalCents,
        previousRiskScore: entry.riskScore,
      },
      createdAt: nowIso,
    });

    const [refreshed] = await tx
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.id, entry.id))
      .limit(1);

    return refreshed;
  });

  await dispatchWebhookEvent(
    db,
    params.organizationId,
    params.decision === "APPROVE" ? "transfer.posted" : "transfer.rejected",
    {
      journalEntryId: updated.id,
      reference: updated.reference,
      status: updated.status,
      totalCents: updated.totalCents,
    },
  );

  publishTelemetryEvent({
    id: newId("tel"),
    organizationId: params.organizationId,
    type: params.decision === "APPROVE" ? "risk.approved" : "risk.rejected",
    title:
      params.decision === "APPROVE"
        ? `Risk Hold Approved (${updated.reference})`
        : `Risk Hold Rejected (${updated.reference})`,
    detail: `${updated.counterparty} · Reviewed by ${params.actor.email}`,
    amountCents: updated.totalCents,
    severity: params.decision === "APPROVE" ? "success" : "danger",
    timestamp: nowIso,
  });

  return updated;
}

export async function reverseJournalEntry(
  db: AppDatabase,
  params: {
    organizationId: string;
    entryId: string;
    reason: string;
    actor: { id: string; email: string; role: string };
  },
) {
  const nowIso = new Date().toISOString();

  const reversal = await db.transaction(async (tx) => {
    const entryRows = await tx
      .select()
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.id, params.entryId),
          eq(journalEntries.organizationId, params.organizationId),
        ),
      )
      .limit(1);

    const original = entryRows[0];
    if (!original) {
      throw new LedgerValidationError("Original journal entry not found.");
    }
    if (original.status !== "POSTED") {
      throw new LedgerValidationError("Only POSTED journal entries can be reversed.");
    }
    if (original.reversedEntryId) {
      throw new LedgerValidationError("Journal entry has already been reversed.");
    }

    const origLegs = await tx
      .select()
      .from(journalLegs)
      .where(eq(journalLegs.journalEntryId, original.id));

    const uniqueAccountIds = [...new Set(origLegs.map((l) => l.accountId))];
    const accountRows = await tx
      .select()
      .from(ledgerAccounts)
      .where(inArray(ledgerAccounts.id, uniqueAccountIds));
    const accountMap = new Map(accountRows.map((a) => [a.id, { ...a }]));

    const revEntryId = newId("je");
    const revRef = `REV-${original.reference}`;
    const reversedLegs: Array<{
      id: string;
      accountId: string;
      direction: "DEBIT" | "CREDIT";
      amountCents: number;
      balanceAfterCents: number;
    }> = [];

    for (const leg of origLegs) {
      const flippedDirection = leg.direction === "DEBIT" ? "CREDIT" : "DEBIT";
      const account = accountMap.get(leg.accountId)!;
      const delta = computeBalanceDelta(account.normalBalance, flippedDirection, leg.amountCents);
      const nextAvailable = account.availableCents + delta;
      if (!account.allowNegative && nextAvailable < 0) {
        throw new InsufficientFundsError(
          `Cannot reverse: account ${account.code} lacks funds to unwind entry.`,
        );
      }
      account.availableCents = nextAvailable;
      reversedLegs.push({
        id: newId("leg"),
        accountId: leg.accountId,
        direction: flippedDirection,
        amountCents: leg.amountCents,
        balanceAfterCents: nextAvailable,
      });
    }

    for (const account of accountMap.values()) {
      await tx
        .update(ledgerAccounts)
        .set({ availableCents: account.availableCents })
        .where(eq(ledgerAccounts.id, account.id));
    }

    const revEntry = {
      id: revEntryId,
      organizationId: params.organizationId,
      reference: revRef,
      idempotencyKey: null,
      payloadHash: null,
      description: `Reversal of ${original.reference}: ${params.reason}`,
      status: "POSTED" as const,
      currency: original.currency,
      totalCents: original.totalCents,
      corridor: original.corridor,
      counterparty: original.counterparty,
      riskScore: 0,
      riskDecision: "ALLOW" as const,
      riskFactorsJson: "[]",
      reversedEntryId: original.id,
      createdByUserId: params.actor.id,
      reviewedByUserId: null,
      reviewedAt: null,
      postedAt: nowIso,
      createdAt: nowIso,
    };

    await tx.insert(journalEntries).values(revEntry);
    for (const snap of reversedLegs) {
      await tx.insert(journalLegs).values({
        id: snap.id,
        journalEntryId: revEntryId,
        accountId: snap.accountId,
        direction: snap.direction,
        amountCents: snap.amountCents,
        balanceAfterCents: snap.balanceAfterCents,
        createdAt: nowIso,
      });
    }

    await tx
      .update(journalEntries)
      .set({
        status: "REVERSED",
        reversedEntryId: revEntryId,
      })
      .where(eq(journalEntries.id, original.id));

    await appendAuditLog(tx, {
      organizationId: params.organizationId,
      actorId: params.actor.id,
      actorEmail: params.actor.email,
      actorRole: params.actor.role,
      action: "transfer.reversed",
      resourceType: "journal_entry",
      resourceId: revEntryId,
      metadata: {
        originalEntryId: original.id,
        originalReference: original.reference,
        reason: params.reason,
        totalCents: original.totalCents,
      },
      createdAt: nowIso,
    });

    return { ...revEntry, legs: reversedLegs };
  });

  await dispatchWebhookEvent(db, params.organizationId, "transfer.reversed", {
    reversalEntryId: reversal.id,
    originalEntryId: params.entryId,
    totalCents: reversal.totalCents,
  });

  publishTelemetryEvent({
    id: newId("tel"),
    organizationId: params.organizationId,
    type: "ledger.reversed",
    title: `Entry Reversed (${reversal.reference})`,
    detail: params.reason,
    amountCents: reversal.totalCents,
    severity: "warning",
    timestamp: nowIso,
  });

  return reversal;
}

export async function getTrialBalance(db: AppDatabase, organizationId: string) {
  const accounts = await db
    .select()
    .from(ledgerAccounts)
    .where(eq(ledgerAccounts.organizationId, organizationId))
    .orderBy(desc(ledgerAccounts.code));

  const entries = await db
    .select({ id: journalEntries.id, status: journalEntries.status })
    .from(journalEntries)
    .where(eq(journalEntries.organizationId, organizationId));

  const postedIds = entries
    .filter((e) => e.status === "POSTED" || e.status === "REVERSED")
    .map((e) => e.id);

  let totalDebitsCents = 0;
  let totalCreditsCents = 0;

  if (postedIds.length > 0) {
    const postedLegs = await db
      .select()
      .from(journalLegs)
      .where(inArray(journalLegs.journalEntryId, postedIds));
    for (const leg of postedLegs) {
      if (leg.direction === "DEBIT") totalDebitsCents += leg.amountCents;
      else totalCreditsCents += leg.amountCents;
    }
  }

  const byCategory: Record<string, number> = {
    ASSET: 0,
    LIABILITY: 0,
    EQUITY: 0,
    REVENUE: 0,
    EXPENSE: 0,
  };
  let totalPendingCents = 0;

  for (const acct of accounts) {
    byCategory[acct.category] = (byCategory[acct.category] ?? 0) + acct.availableCents;
    totalPendingCents += acct.pendingCents;
  }

  // Accounting equation: Assets + Expenses === Liabilities + Equity + Revenue
  const debitSideCents = byCategory.ASSET + byCategory.EXPENSE;
  const creditSideCents = byCategory.LIABILITY + byCategory.EQUITY + byCategory.REVENUE;
  const equationImbalanceCents = debitSideCents - creditSideCents;
  const legImbalanceCents = totalDebitsCents - totalCreditsCents;

  return {
    totalDebitsCents,
    totalCreditsCents,
    legImbalanceCents,
    debitSideCents,
    creditSideCents,
    equationImbalanceCents,
    balanced: equationImbalanceCents === 0 && legImbalanceCents === 0,
    totalPendingCents,
    byCategory,
  };
}
