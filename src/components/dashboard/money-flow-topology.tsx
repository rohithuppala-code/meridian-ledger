"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CircleDollarSign, Lock, ShieldCheck } from "lucide-react";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { cn, formatCents } from "@/lib/utils";

export interface TopologyAccount {
  id: string;
  code: string;
  name: string;
  category: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
  normalBalance: "DEBIT" | "CREDIT";
  availableCents: number;
  pendingCents: number;
  description: string;
}

interface NodePos {
  codePrefix: string;
  label: string;
  x: number;
  y: number;
  accent: string;
}

const NODE_LAYOUT: NodePos[] = [
  { codePrefix: "1020", label: "Clearing Pool", x: 50, y: 110, accent: "#38bdf8" },
  { codePrefix: "1010", label: "Operating Treasury", x: 315, y: 110, accent: "#10b981" },
  { codePrefix: "1030", label: "Escrow Reserve", x: 315, y: 235, accent: "#f59e0b" },
  { codePrefix: "2010", label: "Merchant Payable", x: 590, y: 50, accent: "#38bdf8" },
  { codePrefix: "4010", label: "Platform Revenue", x: 590, y: 145, accent: "#10b981" },
  { codePrefix: "5010", label: "Network Fees", x: 590, y: 240, accent: "#fb7185" },
];

const EDGES: Array<{ from: string; to: string; label: string; color: string }> = [
  { from: "1020", to: "1010", label: "Liquidity Sweep", color: "#38bdf8" },
  { from: "1020", to: "2010", label: "98% Net Settle", color: "#0ea5e9" },
  { from: "1020", to: "4010", label: "2.0% Take-Rate", color: "#10b981" },
  { from: "1010", to: "1030", label: "Reserve Custody", color: "#f59e0b" },
  { from: "1010", to: "2010", label: "ACH / SWIFT Payout", color: "#10b981" },
  { from: "1010", to: "5010", label: "Interchange Cost", color: "#fb7185" },
];

export function MoneyFlowTopology({ accounts }: { accounts: TopologyAccount[] }) {
  const [selectedCode, setSelectedCode] = useState<string>("1010");

  const accountByPrefix = useMemo(() => {
    const map = new Map<string, TopologyAccount>();
    for (const acct of accounts) {
      const prefix = acct.code.slice(0, 4);
      map.set(prefix, acct);
    }
    return map;
  }, [accounts]);

  const posByPrefix = useMemo(() => {
    return new Map(NODE_LAYOUT.map((n) => [n.codePrefix, n]));
  }, []);

  const selectedAccount =
    accountByPrefix.get(selectedCode) ?? accounts.find((a) => a.code.startsWith("1010")) ?? accounts[0];

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Double-Entry Money Flow Topology"
        subtitle="Click any ledger pool node to inspect live settled vs pending escrow balances"
        action={
          <Badge tone="emerald">
            <ShieldCheck className="h-3 w-3" />
            Atomic Rail Graph
          </Badge>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3">
        <div className="border-b border-[var(--border-subtle)] bg-slate-950/30 p-3 lg:col-span-2 lg:border-r lg:border-b-0">
          <svg
            viewBox="0 0 800 315"
            className="h-auto w-full select-none"
            role="img"
            aria-label="Double-entry money flow topology diagram"
          >
            <defs>
              <pattern id="gridDots" width="24" height="24" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1" fill="rgba(148,163,184,0.16)" />
              </pattern>
            </defs>
            <rect width="800" height="315" rx="10" fill="url(#gridDots)" />

            {/* Curved animated payment rails */}
            {EDGES.map((edge) => {
              const src = posByPrefix.get(edge.from);
              const dst = posByPrefix.get(edge.to);
              if (!src || !dst) return null;

              const x1 = src.x + 170;
              const y1 = src.y + 30;
              const x2 = dst.x;
              const y2 = dst.y + 30;

              // Handle vertical link 1010 -> 1030 cleanly
              const isVertical = edge.from === "1010" && edge.to === "1030";
              const pathD = isVertical
                ? `M ${src.x + 85} ${src.y + 62} L ${dst.x + 85} ${dst.y}`
                : `M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`;

              const isHighlighted =
                selectedCode === edge.from || selectedCode === edge.to;

              return (
                <g key={`${edge.from}-${edge.to}`}>
                  <path
                    d={pathD}
                    fill="none"
                    stroke={edge.color}
                    strokeOpacity={isHighlighted ? 0.35 : 0.14}
                    strokeWidth={isHighlighted ? 3 : 2}
                  />
                  <path
                    d={pathD}
                    fill="none"
                    stroke={edge.color}
                    strokeOpacity={isHighlighted ? 0.95 : 0.45}
                    strokeWidth={isHighlighted ? 2.2 : 1.5}
                    className="animate-flow-line"
                  />
                </g>
              );
            })}

            {/* Account Nodes */}
            {NODE_LAYOUT.map((node) => {
              const acct = accountByPrefix.get(node.codePrefix);
              const selected = selectedCode === node.codePrefix;
              return (
                <g
                  key={node.codePrefix}
                  onClick={() => setSelectedCode(node.codePrefix)}
                  className="cursor-pointer"
                >
                  <rect
                    x={node.x}
                    y={node.y}
                    width={175}
                    height={62}
                    rx={10}
                    fill={selected ? "rgba(15, 23, 42, 0.95)" : "rgba(15, 23, 42, 0.78)"}
                    stroke={selected ? node.accent : "rgba(148, 163, 184, 0.28)"}
                    strokeWidth={selected ? 2 : 1}
                  />
                  <circle cx={node.x + 14} cy={node.y + 18} r={4} fill={node.accent} />
                  <text
                    x={node.x + 25}
                    y={node.y + 21}
                    fill="#94a3b8"
                    fontSize="10"
                    fontWeight="600"
                    fontFamily="monospace"
                  >
                    {acct?.code ?? node.codePrefix}
                  </text>
                  <text
                    x={node.x + 14}
                    y={node.y + 42}
                    fill="#f8fafc"
                    fontSize="13.5"
                    fontWeight="700"
                    fontFamily="monospace"
                  >
                    {acct ? formatCents(acct.availableCents, "USD", true) : "$0.00"}
                  </text>
                  <text
                    x={node.x + 163}
                    y={node.y + 42}
                    textAnchor="end"
                    fill="#64748b"
                    fontSize="9.5"
                  >
                    {acct?.category ?? ""}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Selected Node Live Inspector */}
        <div className="flex flex-col justify-between p-5">
          {selectedAccount ? (
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-sky-400">{selectedAccount.code}</span>
                <Badge tone="cyan">{selectedAccount.category}</Badge>
              </div>
              <h3 className="mt-1.5 text-base font-semibold text-[var(--text-primary)]">
                {selectedAccount.name}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {selectedAccount.description}
              </p>

              <div className="mt-4 space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
                    <CircleDollarSign className="h-3.5 w-3.5 text-emerald-500" />
                    Available Settled
                  </span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCents(selectedAccount.availableCents)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
                    <Lock className="h-3.5 w-3.5 text-amber-500" />
                    Pending Risk Hold
                  </span>
                  <span
                    className={cn(
                      "font-mono font-semibold tabular-nums",
                      selectedAccount.pendingCents > 0 && "text-amber-400",
                    )}
                  >
                    {formatCents(selectedAccount.pendingCents)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-xs">
                  <span className="text-[var(--text-muted)]">Normal Balance</span>
                  <span className="font-mono text-[11px] font-semibold">
                    {selectedAccount.normalBalance}
                  </span>
                </div>
              </div>
            </div>
          ) : null}

          <div className="mt-4 flex items-center justify-between gap-2 pt-2">
            <Link
              href="/ledger"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-500 hover:underline"
            >
              Initiate Double-Entry Transfer
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/accounts"
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Full Sheet
            </Link>
          </div>
        </div>
      </div>
    </Card>
  );
}
