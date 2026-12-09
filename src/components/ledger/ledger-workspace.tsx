"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Copy,
  FlaskConical,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Split,
} from "lucide-react";
import { useApp } from "@/components/providers/app-provider";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Drawer,
  statusTone,
} from "@/components/ui/primitives";
import { cn, formatCents } from "@/lib/utils";

interface LedgerAccount {
  id: string;
  code: string;
  name: string;
  category: string;
  availableCents: number;
  pendingCents: number;
}

interface JournalLeg {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  direction: "DEBIT" | "CREDIT";
  amountCents: number;
  balanceAfterCents: number;
}

interface JournalEntry {
  id: string;
  reference: string;
  idempotencyKey: string | null;
  description: string;
  status: string;
  currency: string;
  totalCents: number;
  corridor: string;
  counterparty: string;
  riskScore: number;
  riskDecision: string;
  riskFactors: Array<{ ruleName: string; points: number; reason: string; action: string }>;
  reversedEntryId: string | null;
  createdAt: string;
  legs: JournalLeg[];
}

export function LedgerWorkspace() {
  const { can, pushToast } = useApp();
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [selectedEntry, setSelectedEntry] = useState<JournalEntry | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [reversing, setReversing] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [splitMode, setSplitMode] = useState(false);
  const [debitAccountId, setDebitAccountId] = useState("acct_2010_payable");
  const [creditAccountId, setCreditAccountId] = useState("acct_1010_treasury");
  const [feeAccountId, setFeeAccountId] = useState("acct_4010_revenue");
  const [amountDollars, setAmountDollars] = useState("4250.00");
  const [feeDollars, setFeeDollars] = useState("85.00");
  const [corridor, setCorridor] = useState("DOMESTIC_ACH");
  const [counterparty, setCounterparty] = useState("Apex Cloud Commerce");
  const [description, setDescription] = useState("Scheduled merchant settlement batch");
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `idem_${Date.now().toString(36)}`,
  );
  const [submitting, setSubmitting] = useState(false);
  const [playgroundOutput, setPlaygroundOutput] = useState<{
    httpStatus: number;
    replay: boolean;
    message: string;
    payload: unknown;
  } | null>(null);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (search.trim()) params.set("q", search.trim());
      const res = await fetch(`/api/transfers?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setEntries(data.entries ?? []);
      setAccounts(data.accounts ?? []);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (search.trim()) params.set("q", search.trim());

    fetch(`/api/transfers?${params.toString()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setEntries(data.entries ?? []);
        setAccounts(data.accounts ?? []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [search, statusFilter]);

  const buildLegs = (amountOverrideCents?: number) => {
    const grossCents = amountOverrideCents ?? Math.round(Number(amountDollars) * 100);
    if (!splitMode) {
      return [
        { accountId: debitAccountId, direction: "DEBIT" as const, amountCents: grossCents },
        { accountId: creditAccountId, direction: "CREDIT" as const, amountCents: grossCents },
      ];
    }
    const feeCents = Math.max(100, Math.round(Number(feeDollars) * 100));
    const netCents = Math.max(100, grossCents - feeCents);
    return [
      { accountId: debitAccountId, direction: "DEBIT" as const, amountCents: netCents + feeCents },
      { accountId: creditAccountId, direction: "CREDIT" as const, amountCents: netCents },
      { accountId: feeAccountId, direction: "CREDIT" as const, amountCents: feeCents },
    ];
  };

  const submitTransfer = async (mutateAmountCents?: number) => {
    setSubmitting(true);
    try {
      const legs = buildLegs(mutateAmountCents);
      const res = await fetch("/api/transfers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idempotencyKey.trim() ? { "Idempotency-Key": idempotencyKey.trim() } : {}),
        },
        body: JSON.stringify({
          description,
          corridor,
          counterparty,
          idempotencyKey: idempotencyKey.trim() || undefined,
          legs,
        }),
      });

      const body = await res.json();
      const replay = res.headers.get("X-Idempotent-Replay") === "true" || Boolean(body.idempotentReplay);
      setPlaygroundOutput({
        httpStatus: res.status,
        replay,
        message: !res.ok
          ? body.error
          : replay
            ? "200 OK · Idempotent Cache Hit (balances unchanged!)"
            : `201 Created · Status: ${body.entry?.status}`,
        payload: body,
      });

      if (res.ok) {
        await loadLedger();
        pushToast({
          title: replay ? "Idempotent Replay Returned" : "Journal Entry Recorded",
          description: replay
            ? `Key ${idempotencyKey} returned cached snapshot`
            : `${body.entry?.reference} (${body.entry?.status})`,
          tone: replay ? "info" : body.entry?.status === "POSTED" ? "success" : "warning",
        });
      } else {
        pushToast({
          title: `HTTP ${res.status} Rejected`,
          description: body.error,
          tone: "danger",
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReverse = async () => {
    if (!selectedEntry || !reverseReason.trim()) return;
    setReversing(true);
    try {
      const res = await fetch(`/api/transfers/${selectedEntry.id}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reverseReason.trim() }),
      });
      const body = await res.json();
      if (!res.ok) {
        pushToast({ title: "Reversal Failed", description: body.error, tone: "danger" });
        return;
      }
      pushToast({
        title: "Compensating Reversal Posted",
        description: `${body.reversal?.reference} balanced & recorded`,
        tone: "success",
      });
      setReverseReason("");
      setSelectedEntry(null);
      await loadLedger();
    } finally {
      setReversing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Double-Entry Ledger & Transfers</h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Atomic balanced journal postings, Stripe-grade idempotency conflict detection, and immutable reversals
          </p>
        </div>
        <Button
          onClick={() => {
            setPlaygroundOutput(null);
            setIdempotencyKey(`idem_${Date.now().toString(36)}`);
            setCreateOpen(true);
          }}
          disabled={!can("ledger:write")}
          title={!can("ledger:write") ? "Switch to OWNER or FINANCE_ADMIN to post entries" : ""}
        >
          <Plus className="h-4 w-4" />
          New Transfer / Idempotency Lab
        </Button>
      </div>

      {/* Filters */}
      <Card className="p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {["ALL", "POSTED", "PENDING_REVIEW", "REVERSED", "REJECTED"].map((status) => (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition",
                  statusFilter === status
                    ? "bg-sky-500 text-slate-950"
                    : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
              >
                {status.replace("_", " ")}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="absolute top-2.5 left-3 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, counterparty, key..."
              className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] pr-3 pl-8 text-xs outline-none focus:border-sky-500"
            />
          </div>
        </div>
      </Card>

      {/* Journal Entries Table */}
      <Card>
        <CardHeader
          title={`Journal Entries (${entries.length})`}
          subtitle="Click any row to inspect DEBIT/CREDIT legs, balance snapshots, or post a compensating reversal"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <th className="px-5 py-3 font-medium">Reference</th>
                <th className="px-4 py-3 font-medium">Counterparty & Memo</th>
                <th className="px-4 py-3 font-medium">Legs Preview</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Idempotency</th>
                <th className="px-5 py-3 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-[var(--text-muted)]">
                    Loading double-entry ledger...
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-[var(--text-muted)]">
                    No matching journal entries found.
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr
                    key={entry.id}
                    onClick={() => setSelectedEntry(entry)}
                    className="cursor-pointer transition hover:bg-[var(--bg-elevated)]/70"
                  >
                    <td className="px-5 py-3.5 font-mono font-semibold text-sky-400">
                      <div>{entry.reference}</div>
                      <div className="text-[10px] font-normal text-[var(--text-muted)]">
                        {entry.corridor}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-[var(--text-primary)]">
                        {entry.counterparty}
                      </div>
                      <div className="max-w-xs truncate text-[11px] text-[var(--text-muted)]">
                        {entry.description}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap gap-1">
                        {entry.legs.map((leg) => (
                          <span
                            key={leg.id}
                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px]"
                          >
                            <span
                              className={
                                leg.direction === "DEBIT" ? "text-emerald-400" : "text-sky-400"
                              }
                            >
                              {leg.direction === "DEBIT" ? "DR" : "CR"}
                            </span>{" "}
                            {leg.accountCode.slice(0, 4)}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge tone={statusTone(entry.status)}>{entry.status}</Badge>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[10px] text-[var(--text-muted)]">
                      {entry.idempotencyKey ?? "—"}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums">
                      {formatCents(entry.totalCents)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Entry Detail & Reversal Drawer */}
      <Drawer
        open={Boolean(selectedEntry)}
        onClose={() => setSelectedEntry(null)}
        title={selectedEntry?.reference ?? ""}
        subtitle={selectedEntry?.description}
      >
        {selectedEntry && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
              <div>
                <div className="text-xs text-[var(--text-muted)]">Gross Amount</div>
                <div className="font-mono text-xl font-bold tabular-nums">
                  {formatCents(selectedEntry.totalCents)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={statusTone(selectedEntry.status)}>{selectedEntry.status}</Badge>
                <Badge tone={selectedEntry.riskScore >= 40 ? "amber" : "neutral"}>
                  Risk {selectedEntry.riskScore}/100
                </Badge>
              </div>
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                Balanced Journal Legs
              </h4>
              <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)]">
                {selectedEntry.legs.map((leg) => (
                  <div key={leg.id} className="flex items-center justify-between p-3 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge tone={leg.direction === "DEBIT" ? "emerald" : "cyan"}>
                          {leg.direction}
                        </Badge>
                        <span className="font-mono font-semibold">{leg.accountCode}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                        {leg.accountName}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="font-semibold">{formatCents(leg.amountCents)}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        After: {formatCents(leg.balanceAfterCents)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {selectedEntry.riskFactors.length > 0 && (
              <div>
                <h4 className="mb-2 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                  Risk Screening Explanations
                </h4>
                <div className="space-y-2">
                  {selectedEntry.riskFactors.map((f, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between font-semibold text-amber-400">
                        <span>{f.ruleName}</span>
                        <span>+{f.points} pts</span>
                      </div>
                      <p className="mt-1 text-[var(--text-secondary)]">{f.reason}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedEntry.status === "POSTED" && !selectedEntry.reversedEntryId && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-rose-400">
                  <RotateCcw className="h-3.5 w-3.5" />
                  Post Compensating Reversal Entry
                </h4>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                  Immutably appends a mirrored journal entry flipping DEBIT and CREDIT legs while preserving audit history.
                </p>
                <input
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder="Reversal reason (e.g. Duplicate disbursement)"
                  className="mt-3 h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs outline-none focus:border-rose-500"
                />
                <Button
                  variant="danger"
                  size="sm"
                  className="mt-3"
                  disabled={!can("ledger:reverse") || reversing || reverseReason.trim().length < 3}
                  onClick={handleReverse}
                >
                  {reversing ? "Posting Reversal..." : "Confirm Reversal"}
                </Button>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* New Transfer + Idempotency Playground Drawer */}
      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Double-Entry Transfer"
        subtitle="Includes live Stripe-grade Idempotency Replay & 409 Conflict Tester"
      >
        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
            <span className="flex items-center gap-1.5 font-medium">
              <Split className="h-3.5 w-3.5 text-sky-400" />
              3-Leg Collection + Platform Fee Split
            </span>
            <input
              type="checkbox"
              checked={splitMode}
              onChange={(e) => setSplitMode(e.target.checked)}
              className="h-4 w-4 accent-sky-500"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                DEBIT Account
              </label>
              <select
                value={debitAccountId}
                onChange={(e) => setDebitAccountId(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 outline-none"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} ({formatCents(a.availableCents, "USD", true)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                CREDIT Account
              </label>
              <select
                value={creditAccountId}
                onChange={(e) => setCreditAccountId(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 outline-none"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} ({formatCents(a.availableCents, "USD", true)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {splitMode && (
            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                Fee Revenue CREDIT Account
              </label>
              <select
                value={feeAccountId}
                onChange={(e) => setFeeAccountId(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 outline-none"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                Gross Amount (USD)
              </label>
              <input
                type="number"
                step="0.01"
                value={amountDollars}
                onChange={(e) => setAmountDollars(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono outline-none focus:border-sky-500"
              />
            </div>
            {splitMode ? (
              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                  Platform Fee (USD)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={feeDollars}
                  onChange={(e) => setFeeDollars(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono outline-none focus:border-sky-500"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                  Settlement Corridor
                </label>
                <select
                  value={corridor}
                  onChange={(e) => setCorridor(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 outline-none"
                >
                  <option value="DOMESTIC_ACH">DOMESTIC_ACH</option>
                  <option value="WIRE_SWIFT">WIRE_SWIFT</option>
                  <option value="SEPA_INSTANT">SEPA_INSTANT</option>
                  <option value="CARD_SETTLEMENT">CARD_SETTLEMENT</option>
                  <option value="INTERNAL_POOL">INTERNAL_POOL</option>
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Counterparty Name (Try &quot;Offshore Shell Corp&quot; to test Risk Block!)
            </label>
            <input
              value={counterparty}
              onChange={(e) => setCounterparty(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Memo / Description
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 outline-none focus:border-sky-500"
            />
          </div>

          <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-sky-400">
                <FlaskConical className="h-3.5 w-3.5" />
                Idempotency Key Playground
              </span>
              <button
                type="button"
                onClick={() => setIdempotencyKey(`idem_${Date.now().toString(36)}`)}
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-sky-400 hover:underline"
              >
                <RefreshCw className="h-3 w-3" />
                New Key
              </button>
            </div>
            <div className="mt-2 flex gap-2">
              <input
                value={idempotencyKey}
                onChange={(e) => setIdempotencyKey(e.target.value)}
                className="h-8 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 font-mono text-[11px] outline-none"
              />
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(idempotencyKey)}
                className="rounded-lg border border-[var(--border-subtle)] px-2 hover:bg-[var(--bg-elevated)]"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="emerald"
                disabled={submitting}
                onClick={() => submitTransfer()}
              >
                1. Post / Replay Same Key
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={submitting}
                onClick={() =>
                  submitTransfer(Math.round(Number(amountDollars) * 100) + 500)
                }
              >
                2. Mutate Amount (+$5) w/ Same Key (Expect 409)
              </Button>
            </div>

            {playgroundOutput && (
              <div className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                <div className="flex items-center justify-between">
                  <Badge
                    tone={
                      playgroundOutput.httpStatus === 409
                        ? "crimson"
                        : playgroundOutput.replay
                          ? "cyan"
                          : "emerald"
                    }
                  >
                    HTTP {playgroundOutput.httpStatus}
                  </Badge>
                  <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {playgroundOutput.message}
                  </span>
                </div>
                <pre className="mt-2 max-h-36 overflow-auto font-mono text-[10px] text-[var(--text-muted)]">
                  {JSON.stringify(playgroundOutput.payload, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      </Drawer>
    </div>
  );
}
