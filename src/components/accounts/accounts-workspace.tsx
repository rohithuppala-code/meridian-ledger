"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Plus, Scale } from "lucide-react";
import { useApp } from "@/components/providers/app-provider";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Drawer,
  Modal,
} from "@/components/ui/primitives";
import { cn, formatCents } from "@/lib/utils";

interface AccountRow {
  id: string;
  code: string;
  name: string;
  category: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
  normalBalance: "DEBIT" | "CREDIT";
  currency: string;
  allowNegative: boolean;
  availableCents: number;
  pendingCents: number;
  description: string;
}

interface TrialBalanceData {
  totalDebitsCents: number;
  totalCreditsCents: number;
  legImbalanceCents: number;
  debitSideCents: number;
  creditSideCents: number;
  equationImbalanceCents: number;
  balanced: boolean;
  totalPendingCents: number;
  byCategory: Record<string, number>;
}

interface AccountLegHistory {
  legId: string;
  reference: string;
  description: string;
  counterparty: string;
  direction: "DEBIT" | "CREDIT";
  amountCents: number;
  balanceAfterCents: number;
  status: string;
  createdAt: string;
}

export function AccountsWorkspace() {
  const { can, pushToast } = useApp();
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [trial, setTrial] = useState<TrialBalanceData | null>(null);
  const [selectedAcct, setSelectedAcct] = useState<AccountRow | null>(null);
  const [acctHistory, setAcctHistory] = useState<AccountLegHistory[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [code, setCode] = useState("1040-FX-EUR");
  const [name, setName] = useState("Euro Clearing Nostro");
  const [category, setCategory] = useState<AccountRow["category"]>("ASSET");
  const [description, setDescription] = useState("Dedicated liquidity sub-account");

  const loadAccounts = useCallback(async () => {
    const res = await fetch("/api/accounts", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setAccounts(data.accounts ?? []);
    setTrial(data.trialBalance ?? null);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/accounts", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setAccounts(data.accounts ?? []);
        setTrial(data.trialBalance ?? null);
      });
    return () => {
      active = false;
    };
  }, []);

  const openDrilldown = async (acct: AccountRow) => {
    setSelectedAcct(acct);
    setAcctHistory([]);
    const res = await fetch(`/api/accounts/${acct.id}`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setAcctHistory(data.legs ?? []);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        name,
        category,
        description,
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      pushToast({ title: "Create Account Failed", description: body.error, tone: "danger" });
      return;
    }
    pushToast({ title: `Account ${body.account.code} Created`, tone: "success" });
    setModalOpen(false);
    await loadAccounts();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Chart of Accounts & Trial Balance</h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Institutional general ledger accounts enforcing strict normal-balance and zero-sum accounting invariants
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)} disabled={!can("accounts:write")}>
          <Plus className="h-4 w-4" />
          New Ledger Account
        </Button>
      </div>

      {/* Live Trial Balance Proof Card */}
      {trial && (
        <Card className="border-emerald-500/30 bg-emerald-500/5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                <Scale className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <span>Live Trial Balance Proof</span>
                  <Badge tone={trial.balanced ? "emerald" : "crimson"}>
                    <CheckCircle2 className="h-3 w-3" />
                    {trial.balanced ? "BALANCED ($0.00 VARIANCE)" : "IMBALANCE DETECTED"}
                  </Badge>
                </div>
                <p className="mt-0.5 font-mono text-xs text-[var(--text-secondary)]">
                  Posted Debits ({formatCents(trial.totalDebitsCents)}) === Posted Credits (
                  {formatCents(trial.totalCreditsCents)})
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-right font-mono text-xs sm:grid-cols-3">
              <div>
                <div className="text-[var(--text-muted)]">Assets + Expenses</div>
                <div className="mt-0.5 font-bold tabular-nums">
                  {formatCents(trial.debitSideCents)}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Liab + Equity + Rev</div>
                <div className="mt-0.5 font-bold tabular-nums">
                  {formatCents(trial.creditSideCents)}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Pending Escrow Exposure</div>
                <div className="mt-0.5 font-bold text-amber-400 tabular-nums">
                  {formatCents(trial.totalPendingCents)}
                </div>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Accounts Table */}
      <Card>
        <CardHeader
          title="General Ledger Accounts"
          subtitle="Click any account row to audit historical legs and running balance trajectory"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <th className="px-5 py-3 font-medium">Account Code</th>
                <th className="px-4 py-3 font-medium">Name & Description</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Normal</th>
                <th className="px-4 py-3 text-right font-medium">Pending Hold</th>
                <th className="px-5 py-3 text-right font-medium">Available Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {accounts.map((acct) => (
                <tr
                  key={acct.id}
                  onClick={() => openDrilldown(acct)}
                  className="cursor-pointer transition hover:bg-[var(--bg-elevated)]/70"
                >
                  <td className="px-5 py-3.5 font-mono font-semibold text-sky-400">
                    {acct.code}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-medium text-[var(--text-primary)]">{acct.name}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">{acct.description}</div>
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge
                      tone={
                        acct.category === "ASSET"
                          ? "emerald"
                          : acct.category === "LIABILITY"
                            ? "amber"
                            : "cyan"
                      }
                    >
                      {acct.category}
                    </Badge>
                  </td>
                  <td className="px-4 py-3.5 font-mono text-[11px]">{acct.normalBalance}</td>
                  <td
                    className={cn(
                      "px-4 py-3.5 text-right font-mono tabular-nums",
                      acct.pendingCents > 0 ? "text-amber-400 font-semibold" : "text-[var(--text-muted)]",
                    )}
                  >
                    {formatCents(acct.pendingCents)}
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums">
                    {formatCents(acct.availableCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Account History Drawer */}
      <Drawer
        open={Boolean(selectedAcct)}
        onClose={() => setSelectedAcct(null)}
        title={selectedAcct ? `${selectedAcct.code} · ${selectedAcct.name}` : ""}
        subtitle={selectedAcct?.description}
      >
        <div className="space-y-3">
          {acctHistory.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              No posted legs recorded for this account yet.
            </p>
          ) : (
            acctHistory.map((leg) => (
              <div
                key={leg.legId}
                className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Badge tone={leg.direction === "DEBIT" ? "emerald" : "cyan"}>
                      {leg.direction}
                    </Badge>
                    <span className="font-mono font-semibold text-sky-400">{leg.reference}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    {leg.counterparty} · {leg.description}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="font-semibold">{formatCents(leg.amountCents)}</div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    Bal: {formatCents(leg.balanceAfterCents)}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </Drawer>

      {/* Create Account Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Create General Ledger Account"
        subtitle="New accounts automatically enforce double-entry normal balance rules"
      >
        <form onSubmit={handleCreate} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Account Code
            </label>
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Account Name
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Account Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as AccountRow["category"])}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 outline-none"
            >
              <option value="ASSET">ASSET (Normal DEBIT)</option>
              <option value="LIABILITY">LIABILITY (Normal CREDIT)</option>
              <option value="EQUITY">EQUITY (Normal CREDIT)</option>
              <option value="REVENUE">REVENUE (Normal CREDIT)</option>
              <option value="EXPENSE">EXPENSE (Normal DEBIT)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Description
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Account</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
