"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Gauge,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import { useApp } from "@/components/providers/app-provider";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Modal,
  statusTone,
} from "@/components/ui/primitives";
import { cn, formatCents } from "@/lib/utils";

interface RiskRule {
  id: string;
  name: string;
  ruleType: string;
  thresholdValue: number;
  corridorMatch: string | null;
  patternMatch: string | null;
  scoreWeight: number;
  action: "HOLD" | "BLOCK";
  enabled: boolean;
  description: string;
}

interface ReviewEntry {
  id: string;
  reference: string;
  description: string;
  totalCents: number;
  corridor: string;
  counterparty: string;
  riskScore: number;
  riskDecision: string;
  riskFactors: Array<{ ruleName: string; points: number; reason: string; action: string }>;
  createdAt: string;
}

export function RiskWorkspace() {
  const { can, pushToast } = useApp();
  const [rules, setRules] = useState<RiskRule[]>([]);
  const [queue, setQueue] = useState<ReviewEntry[]>([]);
  const [simAmount, setSimAmount] = useState("9600");
  const [simCorridor, setSimCorridor] = useState("WIRE_SWIFT");
  const [simCounterparty, setSimCounterparty] = useState("Zurich Maritime Custody");
  const [simVelocity, setSimVelocity] = useState(2);
  const [simResult, setSimResult] = useState<{
    score: number;
    decision: string;
    factors: Array<{ ruleName: string; points: number; reason: string; action: string }>;
  } | null>(null);

  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [ruleName, setRuleName] = useState("Weekend Large Wire Alert");
  const [ruleType, setRuleType] = useState("AMOUNT_THRESHOLD");
  const [ruleThreshold, setRuleThreshold] = useState("1500000");
  const [ruleWeight, setRuleWeight] = useState("45");
  const [ruleAction, setRuleAction] = useState<"HOLD" | "BLOCK">("HOLD");

  const loadRisk = useCallback(async () => {
    const res = await fetch("/api/risk/rules", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setRules(data.rules ?? []);
    setQueue(data.reviewQueue ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/risk/rules", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setRules(data.rules ?? []);
        setQueue(data.reviewQueue ?? []);
      });
    return () => {
      active = false;
    };
  }, []);

  const runSimulation = useCallback(async () => {
    const res = await fetch("/api/risk/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountCents: Math.max(100, Math.round(Number(simAmount) * 100)),
        corridor: simCorridor,
        counterparty: simCounterparty || "Counterparty",
        recentTxCountOverride: simVelocity,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setSimResult(data.evaluation);
    }
  }, [simAmount, simCorridor, simCounterparty, simVelocity]);

  useEffect(() => {
    let active = true;
    fetch("/api/risk/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountCents: Math.max(100, Math.round(Number(simAmount) * 100)),
        corridor: simCorridor,
        counterparty: simCounterparty || "Counterparty",
        recentTxCountOverride: simVelocity,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setSimResult(data.evaluation);
      });
    return () => {
      active = false;
    };
  }, [simAmount, simCorridor, simCounterparty, simVelocity]);

  const decideReview = async (entryId: string, decision: "APPROVE" | "REJECT") => {
    const res = await fetch(`/api/risk/reviews/${entryId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision }),
    });
    const body = await res.json();
    if (!res.ok) {
      pushToast({ title: "Review Decision Blocked", description: body.error, tone: "danger" });
      return;
    }
    pushToast({
      title: decision === "APPROVE" ? "Transfer Approved & Settled" : "Transfer Rejected",
      description: `${body.entry.reference} -> ${body.entry.status}`,
      tone: decision === "APPROVE" ? "success" : "warning",
    });
    await loadRisk();
  };

  const toggleRule = async (rule: RiskRule) => {
    const res = await fetch(`/api/risk/rules/${rule.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !rule.enabled }),
    });
    const body = await res.json();
    if (!res.ok) {
      pushToast({ title: "Permission Denied", description: body.error, tone: "danger" });
      return;
    }
    await loadRisk();
    void runSimulation();
  };

  const createRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/risk/rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: ruleName,
        ruleType,
        thresholdValue: Number(ruleThreshold),
        scoreWeight: Number(ruleWeight),
        action: ruleAction,
        description: "Custom risk policy rule",
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      pushToast({ title: "Failed to Create Rule", description: body.error, tone: "danger" });
      return;
    }
    setRuleModalOpen(false);
    await loadRisk();
    void runSimulation();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Programmable Risk & Fraud Review</h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Dual-control escrow queue, deterministic AML/velocity scoring rules, and real-time simulation sandbox
          </p>
        </div>
        <Button onClick={() => setRuleModalOpen(true)} disabled={!can("risk:rules")}>
          <Plus className="h-4 w-4" />
          Add Risk Rule
        </Button>
      </div>

      {/* Review Queue + Simulator Split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Dual-Control Queue */}
        <Card>
          <CardHeader
            title={`Pending Risk Review Queue (${queue.length})`}
            subtitle="Held funds remain segregated in pendingCents until Risk Analyst approval"
            action={
              <Badge tone={queue.length > 0 ? "amber" : "emerald"}>
                {queue.length > 0 ? `${queue.length} Actionable` : "Queue Clear"}
              </Badge>
            }
          />
          <div className="divide-y divide-[var(--border-subtle)]">
            {queue.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <ShieldCheck className="h-8 w-8 text-emerald-500" />
                <p className="mt-2 text-xs font-medium">All held transfers reviewed</p>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Post a transfer &gt;= $25,000 or $9,500 structuring band to test live holding.
                </p>
              </div>
            ) : (
              queue.map((entry) => (
                <div key={entry.id} className="space-y-3 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-sky-400">
                          {entry.reference}
                        </span>
                        <Badge tone="amber">Score {entry.riskScore}/100</Badge>
                        <Badge tone="neutral">{entry.corridor}</Badge>
                      </div>
                      <div className="mt-1 text-sm font-semibold">{entry.counterparty}</div>
                      <p className="text-xs text-[var(--text-muted)]">{entry.description}</p>
                    </div>
                    <div className="font-mono text-lg font-bold tabular-nums">
                      {formatCents(entry.totalCents)}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {entry.riskFactors.map((f, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs"
                      >
                        <span className="text-[var(--text-secondary)]">
                          <strong className="text-amber-400">{f.ruleName}:</strong> {f.reason}
                        </span>
                        <span className="ml-2 shrink-0 font-mono text-amber-400">+{f.points}</span>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="emerald"
                      disabled={!can("risk:review")}
                      onClick={() => decideReview(entry.id, "APPROVE")}
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve & Settle
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={!can("risk:review")}
                      onClick={() => decideReview(entry.id, "REJECT")}
                    >
                      <X className="h-3.5 w-3.5" />
                      Reject & Release Hold
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Interactive Risk Scoring Simulator */}
        <Card>
          <CardHeader
            title="Live Risk Score Simulator"
            subtitle="Dry-run hypothetical transactions against active rules without mutating balances"
            action={
              <Badge tone="cyan">
                <Gauge className="h-3 w-3" />
                Dry-Run Sandbox
              </Badge>
            }
          />
          <div className="space-y-4 p-5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                  Amount (USD)
                </label>
                <input
                  type="number"
                  value={simAmount}
                  onChange={(e) => setSimAmount(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                  Payment Corridor
                </label>
                <select
                  value={simCorridor}
                  onChange={(e) => setSimCorridor(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 outline-none"
                >
                  <option value="DOMESTIC_ACH">DOMESTIC_ACH</option>
                  <option value="WIRE_SWIFT">WIRE_SWIFT</option>
                  <option value="SEPA_INSTANT">SEPA_INSTANT</option>
                  <option value="CARD_SETTLEMENT">CARD_SETTLEMENT</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                Counterparty Name
              </label>
              <input
                value={simCounterparty}
                onChange={(e) => setSimCounterparty(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 outline-none"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[
                  { label: "Clean Vendor", cp: "Apex Cloud Commerce", amt: "4200" },
                  { label: "Structuring ($9.6k)", cp: "Atlas Logistics", amt: "9600" },
                  { label: "High-Value SWIFT", cp: "Zurich Custody AG", amt: "32000" },
                  { label: "Watchlist Entity", cp: "Offshore Shell Holdings", amt: "1500" },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setSimCounterparty(preset.cp);
                      setSimAmount(preset.amt);
                    }}
                    className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] hover:border-sky-500"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between font-medium text-[var(--text-secondary)]">
                <span>Simulated Hourly Velocity</span>
                <span className="font-mono">{simVelocity} tx / 60m</span>
              </div>
              <input
                type="range"
                min={0}
                max={15}
                value={simVelocity}
                onChange={(e) => setSimVelocity(Number(e.target.value))}
                className="w-full accent-sky-500"
              />
            </div>

            {simResult && (
              <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">Computed Risk Score</div>
                    <div className="mt-0.5 font-mono text-2xl font-bold tabular-nums">
                      {simResult.score}{" "}
                      <span className="text-xs font-normal text-[var(--text-muted)]">/ 100</span>
                    </div>
                  </div>
                  <Badge tone={statusTone(simResult.decision)} className="px-3 py-1 text-xs">
                    {simResult.decision}
                  </Badge>
                </div>

                <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    style={{ width: `${Math.max(4, simResult.score)}%` }}
                    className={cn(
                      "h-full transition-all",
                      simResult.decision === "ALLOW" && "bg-emerald-500",
                      simResult.decision === "HOLD" && "bg-amber-500",
                      simResult.decision === "BLOCK" && "bg-rose-500",
                    )}
                  />
                </div>

                <div className="mt-3 space-y-1.5">
                  {simResult.factors.length === 0 ? (
                    <div className="text-[11px] text-emerald-400">
                      No risk thresholds triggered — eligible for instant settlement.
                    </div>
                  ) : (
                    simResult.factors.map((f, idx) => (
                      <div key={idx} className="flex items-start gap-2 text-[11px]">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span>
                          <strong>{f.ruleName}</strong> (+{f.points}): {f.reason}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Rules Table */}
      <Card>
        <CardHeader
          title="Configured Risk Policy Rules"
          subtitle="Toggle rules live to dynamically alter real-time transfer screening"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <th className="px-5 py-3 font-medium">Policy Name</th>
                <th className="px-4 py-3 font-medium">Rule Type</th>
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="px-4 py-3 text-right font-medium">Score Weight</th>
                <th className="px-5 py-3 text-right font-medium">Enabled</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {rules.map((rule) => (
                <tr key={rule.id} className="hover:bg-[var(--bg-elevated)]/50">
                  <td className="px-5 py-3.5">
                    <div className="font-semibold">{rule.name}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">{rule.description}</div>
                  </td>
                  <td className="px-4 py-3.5 font-mono text-[11px] text-sky-400">
                    {rule.ruleType}
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge tone={statusTone(rule.action)}>{rule.action}</Badge>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono">+{rule.scoreWeight} pts</td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      onClick={() => toggleRule(rule)}
                      disabled={!can("risk:rules")}
                      className={cn(
                        "cursor-pointer rounded-full px-3 py-1 text-[11px] font-semibold transition disabled:opacity-40",
                        rule.enabled
                          ? "bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30"
                          : "bg-slate-700/40 text-slate-400",
                      )}
                    >
                      {rule.enabled ? "ACTIVE" : "PAUSED"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add Rule Modal */}
      <Modal
        open={ruleModalOpen}
        onClose={() => setRuleModalOpen(false)}
        title="Add Programmable Risk Rule"
        subtitle="New rules immediately govern transfer evaluation and simulator dry-runs"
      >
        <form onSubmit={createRule} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium">Rule Name</label>
            <input
              required
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium">Rule Type</label>
              <select
                value={ruleType}
                onChange={(e) => setRuleType(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 outline-none"
              >
                <option value="AMOUNT_THRESHOLD">AMOUNT_THRESHOLD (cents)</option>
                <option value="VELOCITY_WINDOW">VELOCITY_WINDOW (tx/hr)</option>
                <option value="STRUCTURING_PATTERN">STRUCTURING_PATTERN</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium">Action</label>
              <select
                value={ruleAction}
                onChange={(e) => setRuleAction(e.target.value as "HOLD" | "BLOCK")}
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 outline-none"
              >
                <option value="HOLD">HOLD FOR REVIEW</option>
                <option value="BLOCK">AUTO BLOCK</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium">Threshold Value</label>
              <input
                type="number"
                value={ruleThreshold}
                onChange={(e) => setRuleThreshold(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Score Weight</label>
              <input
                type="number"
                value={ruleWeight}
                onChange={(e) => setRuleWeight(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono outline-none"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setRuleModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Rule</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
