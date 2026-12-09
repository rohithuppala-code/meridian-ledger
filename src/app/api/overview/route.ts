import { desc, eq, inArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import {
  journalEntries,
  journalLegs,
  ledgerAccounts,
  reconciliationBatches,
  webhookDeliveries,
} from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { getRecentTelemetryEvents } from "@/lib/events";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { getTrialBalance } from "@/services/ledger";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "ledger:read");
    const db = await ensureDatabaseReady();
    const orgId = auth.organizationId;

    const rangeParam = request.nextUrl.searchParams.get("range") ?? "14d";
    const rangeDays = rangeParam === "7d" ? 7 : rangeParam === "30d" ? 30 : 14;

    const [accounts, entries, deliveries, batches, trialBalance] = await Promise.all([
      db.select().from(ledgerAccounts).where(eq(ledgerAccounts.organizationId, orgId)),
      db
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.organizationId, orgId))
        .orderBy(desc(journalEntries.createdAt)),
      db
        .select()
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.organizationId, orgId))
        .orderBy(desc(webhookDeliveries.createdAt)),
      db
        .select()
        .from(reconciliationBatches)
        .where(eq(reconciliationBatches.organizationId, orgId))
        .orderBy(desc(reconciliationBatches.createdAt)),
      getTrialBalance(db, orgId),
    ]);

    const recentEntryIds = entries.slice(0, 12).map((e) => e.id);
    const recentLegs =
      recentEntryIds.length > 0
        ? await db
            .select()
            .from(journalLegs)
            .where(inArray(journalLegs.journalEntryId, recentEntryIds))
        : [];

    const legsByEntry = new Map<string, typeof recentLegs>();
    for (const leg of recentLegs) {
      const list = legsByEntry.get(leg.journalEntryId) ?? [];
      list.push(leg);
      legsByEntry.set(leg.journalEntryId, list);
    }

    const byCode = new Map(accounts.map((a) => [a.code, a]));
    const operatingAcct = byCode.get("1010-TREASURY-USD");
    const clearingAcct = byCode.get("1020-CLEARING-POOL");
    const escrowAcct = byCode.get("1030-ESCROW-RESERVE");
    const payableAcct = byCode.get("2010-MERCHANT-PAYABLE");
    const revenueAcct = byCode.get("4010-PLATFORM-FEES");

    const postedOperatingEntries = entries.filter(
      (e) => e.status === "POSTED" && !e.reference.startsWith("CAP-"),
    );
    const settledVolumeCents = postedOperatingEntries.reduce((sum, e) => sum + e.totalCents, 0);
    const pendingEntries = entries.filter((e) => e.status === "PENDING_REVIEW");
    const pendingExposureCents = pendingEntries.reduce((sum, e) => sum + e.totalCents, 0);

    const deliveredCount = deliveries.filter((d) => d.status === "DELIVERED").length;
    const webhookSlaPercent =
      deliveries.length === 0 ? 100 : Math.round((deliveredCount / deliveries.length) * 1000) / 10;

    // Build daily volume series for chart
    const dayBuckets = new Map<
      string,
      { date: string; settledCents: number; heldCents: number; count: number }
    >();
    for (let i = rangeDays - 1; i >= 0; i--) {
      const dateStr = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      dayBuckets.set(dateStr, { date: dateStr, settledCents: 0, heldCents: 0, count: 0 });
    }

    for (const entry of entries) {
      if (entry.reference.startsWith("CAP-")) continue;
      const dateStr = entry.createdAt.slice(0, 10);
      const bucket = dayBuckets.get(dateStr);
      if (!bucket) continue;
      bucket.count += 1;
      if (entry.status === "POSTED") {
        bucket.settledCents += entry.totalCents;
      } else if (entry.status === "PENDING_REVIEW") {
        bucket.heldCents += entry.totalCents;
      }
    }

    const corridorMap = new Map<string, { corridor: string; totalCents: number; count: number }>();
    for (const entry of postedOperatingEntries) {
      const current = corridorMap.get(entry.corridor) ?? {
        corridor: entry.corridor,
        totalCents: 0,
        count: 0,
      };
      current.totalCents += entry.totalCents;
      current.count += 1;
      corridorMap.set(entry.corridor, current);
    }

    // Telemetry buffer fallback on cold start
    let telemetry = getRecentTelemetryEvents(orgId, 10);
    if (telemetry.length === 0) {
      telemetry = entries.slice(0, 6).map((e) => ({
        id: `tel_${e.id}`,
        organizationId: orgId,
        type:
          e.status === "POSTED"
            ? ("ledger.posted" as const)
            : e.status === "REVERSED"
              ? ("ledger.reversed" as const)
              : ("ledger.held" as const),
        title: `${e.reference} · ${e.status.replace("_", " ")}`,
        detail: `${e.counterparty} (${e.corridor})`,
        amountCents: e.totalCents,
        severity:
          e.status === "POSTED"
            ? ("success" as const)
            : e.status === "PENDING_REVIEW"
              ? ("warning" as const)
              : ("info" as const),
        timestamp: e.createdAt,
      }));
    }

    return NextResponse.json({
      kpis: {
        settledVolumeCents,
        operatingAvailableCents: operatingAcct?.availableCents ?? 0,
        clearingAvailableCents: clearingAcct?.availableCents ?? 0,
        escrowAvailableCents: escrowAcct?.availableCents ?? 0,
        payableLiabilityCents: payableAcct?.availableCents ?? 0,
        platformRevenueCents: revenueAcct?.availableCents ?? 0,
        pendingExposureCents,
        pendingReviewCount: pendingEntries.length,
        webhookSlaPercent,
        totalDeliveries: deliveries.length,
        openReconciliationBatches: batches.filter((b) => b.status === "IN_REVIEW").length,
      },
      trialBalance,
      accounts,
      dailySeries: Array.from(dayBuckets.values()),
      corridorBreakdown: Array.from(corridorMap.values()),
      recentEntries: entries.slice(0, 8).map((e) => ({
        ...e,
        riskFactors: JSON.parse(e.riskFactorsJson || "[]"),
        legs: legsByEntry.get(e.id) ?? [],
      })),
      telemetry,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
