"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Landmark,
  ShieldAlert,
  Webhook,
} from "lucide-react";
import {
  MoneyFlowTopology,
  type TopologyAccount,
} from "@/components/dashboard/money-flow-topology";
import { VolumeChart, type DailySeriesPoint } from "@/components/dashboard/volume-chart";
import { useApp } from "@/components/providers/app-provider";
import { Badge, Card, CardHeader, StatCard, statusTone } from "@/components/ui/primitives";
import { cn, formatCents, formatRelativeTime } from "@/lib/utils";

interface OverviewData {
  kpis: {
    settledVolumeCents: number;
    operatingAvailableCents: number;
    clearingAvailableCents: number;
    escrowAvailableCents: number;
    payableLiabilityCents: number;
    platformRevenueCents: number;
    pendingExposureCents: number;
    pendingReviewCount: number;
    webhookSlaPercent: number;
    totalDeliveries: number;
    openReconciliationBatches: number;
  };
  trialBalance: {
    totalDebitsCents: number;
    totalCreditsCents: number;
    equationImbalanceCents: number;
    balanced: boolean;
  };
  accounts: TopologyAccount[];
  dailySeries: DailySeriesPoint[];
  corridorBreakdown: Array<{ corridor: string; totalCents: number; count: number }>;
  recentEntries: Array<{
    id: string;
    reference: string;
    description: string;
    status: string;
    totalCents: number;
    corridor: string;
    counterparty: string;
    riskScore: number;
    createdAt: string;
  }>;
  telemetry: Array<{
    id: string;
    type: string;
    title: string;
    detail: string;
    amountCents?: number;
    severity: "info" | "success" | "warning" | "danger";
    timestamp: string;
  }>;
}

export function CommandCenter() {
  const { liveEvents } = useApp();
  const [range, setRange] = useState<"7d" | "14d" | "30d">("14d");
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch(`/api/overview?range=${range}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as OverviewData;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Refresh metrics automatically when new SSE telemetry arrives
  useEffect(() => {
    if (liveEvents.length > 0) {
      void loadOverview();
    }
  }, [liveEvents.length, loadOverview]);

  if (loading && !data) {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            />
          ))}
        </div>
        <div className="h-80 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
      </div>
    );
  }

  if (!data) return null;

  const mergedTelemetry =
    liveEvents.length > 0 ? liveEvents.slice(0, 8) : data.telemetry.slice(0, 8);

  const maxCorridorCents = Math.max(
    1,
    ...data.corridorBreakdown.map((c) => c.totalCents),
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Treasury Command Center</h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Real-time double-entry balance invariants, payment rail topology, and risk control telemetry
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge tone={data.trialBalance.balanced ? "emerald" : "crimson"} className="px-3 py-1">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Trial Balance: {data.trialBalance.balanced ? "$0.00 Imbalance" : "ALERT"}
          </Badge>
          <Link
            href="/ledger"
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
          >
            New Transfer
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Operating Treasury Available"
          value={formatCents(data.kpis.operatingAvailableCents, "USD", true)}
          subtext={`Clearing Pool: ${formatCents(data.kpis.clearingAvailableCents, "USD", true)}`}
          icon={<Landmark className="h-4 w-4" />}
          tone="emerald"
        />
        <StatCard
          label="Settled Ledger Volume"
          value={formatCents(data.kpis.settledVolumeCents, "USD", true)}
          subtext={`Take-Rate Revenue: ${formatCents(data.kpis.platformRevenueCents)}`}
          icon={<Activity className="h-4 w-4" />}
          tone="cyan"
        />
        <StatCard
          label="Active Risk Holds"
          value={`${data.kpis.pendingReviewCount} Pending`}
          subtext={`Exposure Held: ${formatCents(data.kpis.pendingExposureCents)}`}
          icon={<ShieldAlert className="h-4 w-4" />}
          tone={data.kpis.pendingReviewCount > 0 ? "amber" : "emerald"}
        />
        <StatCard
          label="Webhook Delivery SLA"
          value={`${data.kpis.webhookSlaPercent}%`}
          subtext={`${data.kpis.totalDeliveries} signed deliveries · ${data.kpis.openReconciliationBatches} recon open`}
          icon={<Webhook className="h-4 w-4" />}
          tone={data.kpis.webhookSlaPercent >= 95 ? "emerald" : "amber"}
        />
      </div>

      {/* Interactive Double-Entry Money Flow Topology */}
      <MoneyFlowTopology accounts={data.accounts} />

      {/* Charts + Live SSE Telemetry Split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <VolumeChart series={data.dailySeries} range={range} onRangeChange={setRange} />
        </div>

        <Card className="flex flex-col">
          <CardHeader
            title="Live Telemetry Stream"
            subtitle="Real-time SSE ledger, risk & webhook events"
            action={<Badge tone="cyan">LIVE FEED</Badge>}
          />
          <div className="flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto px-5 py-2">
            {mergedTelemetry.map((ev) => (
              <div key={ev.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "h-2 w-2 shrink-0 rounded-full",
                        ev.severity === "success" && "bg-emerald-500",
                        ev.severity === "warning" && "bg-amber-500",
                        ev.severity === "danger" && "bg-rose-500",
                        ev.severity === "info" && "bg-sky-500",
                      )}
                    />
                    <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {ev.title}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate pl-4 text-[11px] text-[var(--text-muted)]">
                    {ev.detail}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  {ev.amountCents !== undefined && (
                    <div className="font-mono text-xs font-semibold tabular-nums">
                      {formatCents(ev.amountCents, "USD", true)}
                    </div>
                  )}
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">
                    {formatRelativeTime(ev.timestamp)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Recent Journal Entries + Payment Rail Breakdown */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Recent Double-Entry Journal Postings"
            subtitle="Immutable balanced postings with real-time risk screening scores"
            action={
              <Link
                href="/ledger"
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-500 hover:underline"
              >
                Explore All
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <th className="px-5 py-3 font-medium">Reference</th>
                  <th className="px-4 py-3 font-medium">Counterparty</th>
                  <th className="px-4 py-3 font-medium">Rail</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Risk</th>
                  <th className="px-5 py-3 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.recentEntries.map((entry) => (
                  <tr
                    key={entry.id}
                    className="transition hover:bg-[var(--bg-elevated)]/60"
                  >
                    <td className="px-5 py-3 font-mono font-semibold text-sky-400">
                      {entry.reference}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[var(--text-primary)]">
                        {entry.counterparty}
                      </div>
                      <div className="max-w-xs truncate text-[11px] text-[var(--text-muted)]">
                        {entry.description}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[var(--text-secondary)]">
                      {entry.corridor}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(entry.status)}>{entry.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <span
                        className={cn(
                          entry.riskScore >= 40 ? "text-amber-400 font-semibold" : "text-[var(--text-muted)]",
                        )}
                      >
                        {entry.riskScore}/100
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums">
                      {formatCents(entry.totalCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Volume by Settlement Corridor"
            subtitle="Settled throughput distribution"
          />
          <div className="space-y-4 p-5">
            {data.corridorBreakdown.map((item) => {
              const pct = Math.max(6, Math.round((item.totalCents / maxCorridorCents) * 100));
              return (
                <div key={item.corridor} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-medium text-[var(--text-primary)]">
                      {item.corridor}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                      {formatCents(item.totalCents, "USD", true)} · {item.count} tx
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      style={{ width: `${pct}%` }}
                      className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-500"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
