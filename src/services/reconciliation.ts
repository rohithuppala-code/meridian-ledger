import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db/client";
import {
  journalEntries,
  ledgerAccounts,
  reconciliationBatches,
  reconciliationItems,
} from "@/db/schema";
import { newId } from "@/lib/crypto";
import { publishTelemetryEvent } from "@/lib/events";
import { appendAuditLog } from "@/services/audit";
import { postJournalEntry } from "@/services/ledger";

export interface ParsedSettlementRow {
  externalRef: string;
  counterparty: string;
  bankAmountCents: number;
  bankFeeCents: number;
  settledAt: string;
}

export function parseSettlementCsv(csvText: string): ParsedSettlementRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error("CSV must contain a header row and at least one settlement record.");
  }

  const header = lines[0].split(",").map((col) => col.trim().toLowerCase());
  const refIdx = header.indexOf("externalref");
  const cpIdx = header.indexOf("counterparty");
  const amtIdx =
    header.indexOf("amountcents") !== -1 ? header.indexOf("amountcents") : header.indexOf("amount");
  const feeIdx =
    header.indexOf("feecents") !== -1 ? header.indexOf("feecents") : header.indexOf("fee");
  const dateIdx = header.indexOf("settledat");

  if (refIdx === -1 || cpIdx === -1 || amtIdx === -1) {
    throw new Error(
      "CSV header must include externalRef, counterparty, and amountCents (or amount).",
    );
  }

  const isDollarAmount = header[amtIdx] === "amount";
  const isDollarFee = feeIdx !== -1 && header[feeIdx] === "fee";

  const rows: ParsedSettlementRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const externalRef = cols[refIdx];
    const counterparty = cols[cpIdx];
    const rawAmt = Number(cols[amtIdx]);
    const rawFee = feeIdx !== -1 && cols[feeIdx] ? Number(cols[feeIdx]) : 0;
    const settledAt =
      dateIdx !== -1 && cols[dateIdx] ? cols[dateIdx] : new Date().toISOString().slice(0, 10);

    if (!externalRef || !counterparty || !Number.isFinite(rawAmt) || rawAmt <= 0) {
      throw new Error(`Invalid settlement CSV values on line ${i + 1}.`);
    }

    const bankAmountCents = isDollarAmount ? Math.round(rawAmt * 100) : Math.round(rawAmt);
    const bankFeeCents = isDollarFee ? Math.round(rawFee * 100) : Math.round(rawFee);

    rows.push({
      externalRef,
      counterparty,
      bankAmountCents,
      bankFeeCents,
      settledAt,
    });
  }

  return rows;
}

export async function runReconciliationBatch(
  db: AppDatabase,
  params: {
    organizationId: string;
    filename: string;
    csvText: string;
    actor: { id: string; email: string; role: string };
  },
) {
  const rows = parseSettlementCsv(params.csvText);
  const postedEntries = await db
    .select()
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.organizationId, params.organizationId),
        eq(journalEntries.status, "POSTED"),
      ),
    );

  const byReference = new Map(postedEntries.map((e) => [e.reference.toUpperCase(), e]));
  const batchId = newId("rec");
  const nowIso = new Date().toISOString();

  let exactMatches = 0;
  let feeVariances = 0;
  let unmatchedCount = 0;
  let totalBankCents = 0;
  let totalVarianceCents = 0;

  const itemsToInsert: Array<typeof reconciliationItems.$inferInsert> = [];

  for (const row of rows) {
    totalBankCents += row.bankAmountCents;
    const direct = byReference.get(row.externalRef.toUpperCase());
    const fallback =
      direct ??
      postedEntries.find(
        (e) =>
          e.counterparty.toLowerCase() === row.counterparty.toLowerCase() &&
          (e.totalCents === row.bankAmountCents ||
            e.totalCents === row.bankAmountCents + row.bankFeeCents),
      );

    if (!fallback) {
      unmatchedCount++;
      totalVarianceCents += row.bankAmountCents;
      itemsToInsert.push({
        id: newId("ri"),
        batchId,
        externalRef: row.externalRef,
        counterparty: row.counterparty,
        bankAmountCents: row.bankAmountCents,
        bankFeeCents: row.bankFeeCents,
        settledAt: row.settledAt,
        matchStatus: "UNMATCHED_EXTERNAL",
        matchedJournalEntryId: null,
        ledgerAmountCents: null,
        varianceCents: row.bankAmountCents,
        adjustmentJournalId: null,
        createdAt: nowIso,
      });
    } else if (fallback.totalCents === row.bankAmountCents && row.bankFeeCents === 0) {
      exactMatches++;
      itemsToInsert.push({
        id: newId("ri"),
        batchId,
        externalRef: row.externalRef,
        counterparty: row.counterparty,
        bankAmountCents: row.bankAmountCents,
        bankFeeCents: row.bankFeeCents,
        settledAt: row.settledAt,
        matchStatus: "EXACT_MATCH",
        matchedJournalEntryId: fallback.id,
        ledgerAmountCents: fallback.totalCents,
        varianceCents: 0,
        adjustmentJournalId: null,
        createdAt: nowIso,
      });
    } else {
      const variance = fallback.totalCents - row.bankAmountCents;
      feeVariances++;
      totalVarianceCents += Math.abs(variance);
      itemsToInsert.push({
        id: newId("ri"),
        batchId,
        externalRef: row.externalRef,
        counterparty: row.counterparty,
        bankAmountCents: row.bankAmountCents,
        bankFeeCents: row.bankFeeCents > 0 ? row.bankFeeCents : Math.abs(variance),
        settledAt: row.settledAt,
        matchStatus: "FEE_VARIANCE",
        matchedJournalEntryId: fallback.id,
        ledgerAmountCents: fallback.totalCents,
        varianceCents: variance,
        adjustmentJournalId: null,
        createdAt: nowIso,
      });
    }
  }

  const batchStatus = feeVariances === 0 && unmatchedCount === 0 ? "RECONCILED" : "IN_REVIEW";

  await db.insert(reconciliationBatches).values({
    id: batchId,
    organizationId: params.organizationId,
    filename: params.filename,
    totalRows: rows.length,
    exactMatches,
    feeVariances,
    unmatchedCount,
    totalBankCents,
    totalVarianceCents,
    status: batchStatus,
    uploadedByUserId: params.actor.id,
    createdAt: nowIso,
  });

  if (itemsToInsert.length > 0) {
    await db.insert(reconciliationItems).values(itemsToInsert);
  }

  await appendAuditLog(db, {
    organizationId: params.organizationId,
    actorId: params.actor.id,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: "reconciliation.batch_uploaded",
    resourceType: "reconciliation_batch",
    resourceId: batchId,
    metadata: {
      filename: params.filename,
      totalRows: rows.length,
      exactMatches,
      feeVariances,
      unmatchedCount,
    },
    createdAt: nowIso,
  });

  publishTelemetryEvent({
    id: newId("tel"),
    organizationId: params.organizationId,
    type: "reconciliation.completed",
    title: `Settlement Batch Parsed (${params.filename})`,
    detail: `${exactMatches} matched · ${feeVariances} fee variance · ${unmatchedCount} unmatched`,
    amountCents: totalBankCents,
    severity: unmatchedCount > 0 || feeVariances > 0 ? "warning" : "success",
    timestamp: nowIso,
  });

  return {
    batchId,
    status: batchStatus,
    totalRows: rows.length,
    exactMatches,
    feeVariances,
    unmatchedCount,
    totalBankCents,
    totalVarianceCents,
    items: itemsToInsert,
  };
}

export async function adjustReconciliationItem(
  db: AppDatabase,
  params: {
    organizationId: string;
    itemId: string;
    actor: { id: string; email: string; role: string };
  },
) {
  const itemRows = await db
    .select()
    .from(reconciliationItems)
    .where(eq(reconciliationItems.id, params.itemId))
    .limit(1);

  const item = itemRows[0];
  if (!item) throw new Error("Reconciliation item not found");
  if (item.matchStatus === "EXACT_MATCH" || item.matchStatus === "ADJUSTED") {
    throw new Error("Item is already reconciled.");
  }

  const batchRows = await db
    .select()
    .from(reconciliationBatches)
    .where(
      and(
        eq(reconciliationBatches.id, item.batchId),
        eq(reconciliationBatches.organizationId, params.organizationId),
      ),
    )
    .limit(1);

  const batch = batchRows[0];
  if (!batch) throw new Error("Reconciliation batch not found");

  const orgAccounts = await db
    .select()
    .from(ledgerAccounts)
    .where(eq(ledgerAccounts.organizationId, params.organizationId));

  const clearingAcct = orgAccounts.find((a) => a.code.startsWith("1020")) ?? orgAccounts[0];
  const feeExpenseAcct = orgAccounts.find((a) => a.code.startsWith("5010")) ?? orgAccounts[0];
  const payableAcct = orgAccounts.find((a) => a.code.startsWith("2010")) ?? orgAccounts[0];

  if (!clearingAcct || !feeExpenseAcct || !payableAcct) {
    throw new Error("Required ledger accounts for reconciliation adjustment not found.");
  }

  let adjustmentResult;
  if (item.matchStatus === "FEE_VARIANCE") {
    const feeCents = Math.abs(item.varianceCents) || item.bankFeeCents || 100;
    adjustmentResult = await postJournalEntry(db, {
      organizationId: params.organizationId,
      reference: `ADJ-${item.externalRef}`,
      description: `Bank settlement fee adjustment for ${item.externalRef} (${item.counterparty})`,
      corridor: "INTERNAL_POOL",
      counterparty: item.counterparty,
      skipRiskCheck: true,
      legs: [
        { accountId: feeExpenseAcct.id, direction: "DEBIT", amountCents: feeCents },
        { accountId: clearingAcct.id, direction: "CREDIT", amountCents: feeCents },
      ],
      actor: params.actor,
    });
  } else {
    adjustmentResult = await postJournalEntry(db, {
      organizationId: params.organizationId,
      reference: item.externalRef,
      description: `Unmatched external bank settlement recognized for ${item.counterparty}`,
      corridor: "DOMESTIC_ACH",
      counterparty: item.counterparty,
      skipRiskCheck: true,
      legs: [
        { accountId: clearingAcct.id, direction: "DEBIT", amountCents: item.bankAmountCents },
        { accountId: payableAcct.id, direction: "CREDIT", amountCents: item.bankAmountCents },
      ],
      actor: params.actor,
    });
  }

  await db
    .update(reconciliationItems)
    .set({
      matchStatus: "ADJUSTED",
      adjustmentJournalId: adjustmentResult.entry.id,
    })
    .where(eq(reconciliationItems.id, item.id));

  const remainingItems = await db
    .select()
    .from(reconciliationItems)
    .where(eq(reconciliationItems.batchId, batch.id));

  const openCount = remainingItems.filter(
    (ri) => ri.matchStatus === "FEE_VARIANCE" || ri.matchStatus === "UNMATCHED_EXTERNAL",
  ).length;

  if (openCount === 0) {
    await db
      .update(reconciliationBatches)
      .set({ status: "RECONCILED" })
      .where(eq(reconciliationBatches.id, batch.id));
  }

  return {
    itemId: item.id,
    adjustmentJournalId: adjustmentResult.entry.id,
    batchStatus: openCount === 0 ? "RECONCILED" : "IN_REVIEW",
  };
}
