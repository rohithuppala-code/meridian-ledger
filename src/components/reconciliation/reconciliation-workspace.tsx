"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FileSpreadsheet, Upload, Wrench } from "lucide-react";
import { useApp } from "@/components/providers/app-provider";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  statusTone,
} from "@/components/ui/primitives";
import { cn, formatCents } from "@/lib/utils";

interface ReconItem {
  id: string;
  externalRef: string;
  counterparty: string;
  bankAmountCents: number;
  bankFeeCents: number;
  settledAt: string;
  matchStatus: string;
  ledgerAmountCents: number | null;
  varianceCents: number;
  adjustmentJournalId: string | null;
}

interface ReconBatch {
  id: string;
  filename: string;
  totalRows: number;
  exactMatches: number;
  feeVariances: number;
  unmatchedCount: number;
  totalBankCents: number;
  totalVarianceCents: number;
  status: string;
  createdAt: string;
  items: ReconItem[];
}

const SAMPLE_CSV = `externalRef,counterparty,amountCents,feeCents,settledAt
TXN-2026-1002,Northstar Logistics Inc,14200000,0,2026-12-09
TXN-2026-1004,Solstice Health Systems,9775000,25000,2026-12-09
TXN-2026-1005,Vanguard Retail Partners,16000000,0,2026-12-09
FEDWIRE-EXT-8812,Quantum BioLabs LLC,2450000,0,2026-12-09`;

export function ReconciliationWorkspace() {
  const { can, pushToast } = useApp();
  const [batches, setBatches] = useState<ReconBatch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>("");
  const [filename, setFilename] = useState("chase_settlement_2026_12_09.csv");
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [uploading, setUploading] = useState(false);

  const loadBatches = useCallback(async () => {
    const res = await fetch("/api/reconciliation", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    const list = (data.batches ?? []) as ReconBatch[];
    setBatches(list);
    setSelectedBatchId((prev) =>
      prev && list.some((b) => b.id === prev) ? prev : (list[0]?.id ?? ""),
    );
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/reconciliation", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const list = (data.batches ?? []) as ReconBatch[];
        setBatches(list);
        setSelectedBatchId((prev) =>
          prev && list.some((b) => b.id === prev) ? prev : (list[0]?.id ?? ""),
        );
      });
    return () => {
      active = false;
    };
  }, []);

  const activeBatch = batches.find((b) => b.id === selectedBatchId) ?? batches[0] ?? null;

  const submitCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploading(true);
    try {
      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename, csvText }),
      });
      const body = await res.json();
      if (!res.ok) {
        pushToast({ title: "CSV Parse Failed", description: body.error, tone: "danger" });
        return;
      }
      pushToast({
        title: "Settlement Batch Reconciled",
        description: `${body.batch.exactMatches} matched · ${body.batch.feeVariances} fee variances · ${body.batch.unmatchedCount} unmatched`,
        tone: "success",
      });
      await loadBatches();
      setSelectedBatchId(body.batch.batchId);
    } finally {
      setUploading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const bookAdjustment = async (itemId: string) => {
    const res = await fetch(`/api/reconciliation/items/${itemId}/adjust`, {
      method: "POST",
    });
    const body = await res.json();
    if (!res.ok) {
      pushToast({ title: "Adjustment Failed", description: body.error, tone: "danger" });
      return;
    }
    pushToast({
      title: "Balanced Adjustment Posted",
      description: `Journal ${body.adjustmentJournalId} settled discrepancy`,
      tone: "success",
    });
    await loadBatches();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Bank Settlement Reconciliation</h1>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          Automated bank CSV matching against posted double-entry journals with one-click balanced fee & clearing adjustments
        </p>
      </div>

      {/* CSV Uploader */}
      <Card>
        <CardHeader
          title="Import Bank Settlement Statement (CSV)"
          subtitle="Supports exact reference matching, processing-fee variance detection, and unmatched wire capture"
          action={
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium hover:bg-slate-800">
              <Upload className="h-3.5 w-3.5" />
              Choose .csv File
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleFileUpload} />
            </label>
          }
        />
        <form onSubmit={submitCsv} className="space-y-3 p-5 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium">Statement Batch Filename</label>
              <input
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono outline-none"
              />
            </div>
            <div className="flex items-end justify-end">
              <Button type="submit" disabled={!can("reconciliation:write") || uploading}>
                <FileSpreadsheet className="h-4 w-4" />
                {uploading ? "Matching Entries..." : "Run Automated Matching"}
              </Button>
            </div>
          </div>
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 font-mono text-[11px] outline-none"
          />
        </form>
      </Card>

      {/* Batch Tabs + Diff Table */}
      <div className="flex flex-wrap gap-2">
        {batches.map((b) => (
          <button
            key={b.id}
            onClick={() => setSelectedBatchId(b.id)}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs transition",
              activeBatch?.id === b.id
                ? "border-sky-500 bg-sky-500/10 text-sky-400"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]",
            )}
          >
            <span className="font-mono font-semibold">{b.filename}</span>
            <Badge tone={statusTone(b.status)}>{b.status}</Badge>
          </button>
        ))}
      </div>

      {activeBatch && (
        <Card>
          <CardHeader
            title={`Statement Match Matrix · ${activeBatch.filename}`}
            subtitle={`Bank Total: ${formatCents(activeBatch.totalBankCents)} · ${activeBatch.exactMatches} Exact · ${activeBatch.feeVariances} Fee Variance · ${activeBatch.unmatchedCount} Unmatched`}
            action={<Badge tone={statusTone(activeBatch.status)}>{activeBatch.status}</Badge>}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <th className="px-5 py-3 font-medium">External Ref</th>
                  <th className="px-4 py-3 font-medium">Counterparty</th>
                  <th className="px-4 py-3 text-right font-medium">Bank Settled</th>
                  <th className="px-4 py-3 text-right font-medium">Ledger Expected</th>
                  <th className="px-4 py-3 text-right font-medium">Variance</th>
                  <th className="px-4 py-3 font-medium">Match Status</th>
                  <th className="px-5 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {activeBatch.items.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bg-elevated)]/50">
                    <td className="px-5 py-3.5 font-mono font-semibold text-sky-400">
                      {item.externalRef}
                    </td>
                    <td className="px-4 py-3.5">{item.counterparty}</td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                      {formatCents(item.bankAmountCents)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {item.ledgerAmountCents !== null ? formatCents(item.ledgerAmountCents) : "—"}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-3.5 text-right font-mono font-semibold tabular-nums",
                        item.varianceCents > 0 && item.matchStatus !== "ADJUSTED"
                          ? "text-amber-400"
                          : "text-[var(--text-muted)]",
                      )}
                    >
                      {formatCents(item.varianceCents)}
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge tone={statusTone(item.matchStatus)}>{item.matchStatus}</Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {item.matchStatus === "FEE_VARIANCE" ||
                      item.matchStatus === "UNMATCHED_EXTERNAL" ? (
                        <Button
                          size="sm"
                          variant="emerald"
                          disabled={!can("reconciliation:write")}
                          onClick={() => bookAdjustment(item.id)}
                        >
                          <Wrench className="h-3 w-3" />
                          Post Adjustment
                        </Button>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-500">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {item.adjustmentJournalId ? "Adjusted" : "Matched"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
