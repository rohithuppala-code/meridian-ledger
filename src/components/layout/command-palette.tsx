"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeftRight,
  BookOpen,
  FileSpreadsheet,
  Lock,
  Moon,
  Search,
  ShieldAlert,
  Sun,
  Webhook,
} from "lucide-react";
import { useApp } from "@/components/providers/app-provider";

interface CommandItem {
  id: string;
  label: string;
  hint: string;
  section: "Navigate" | "Quick Actions" | "Switch Role";
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;
  return <CommandPaletteBody onClose={onClose} />;
}

function CommandPaletteBody({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { toggleTheme, theme, switchRole } = useApp();
  const [query, setQuery] = useState("");

  const items: CommandItem[] = useMemo(
    () => [
      {
        id: "nav-overview",
        label: "Treasury Command Center",
        hint: "/",
        section: "Navigate",
        icon: <Activity className="h-4 w-4 text-sky-400" />,
        run: () => router.push("/"),
      },
      {
        id: "nav-ledger",
        label: "Double-Entry Ledger & Transfers",
        hint: "/ledger",
        section: "Navigate",
        icon: <ArrowLeftRight className="h-4 w-4 text-emerald-400" />,
        run: () => router.push("/ledger"),
      },
      {
        id: "nav-accounts",
        label: "Chart of Accounts & Trial Balance",
        hint: "/accounts",
        section: "Navigate",
        icon: <BookOpen className="h-4 w-4 text-cyan-400" />,
        run: () => router.push("/accounts"),
      },
      {
        id: "nav-risk",
        label: "Programmable Risk & Review Queue",
        hint: "/risk",
        section: "Navigate",
        icon: <ShieldAlert className="h-4 w-4 text-amber-400" />,
        run: () => router.push("/risk"),
      },
      {
        id: "nav-webhooks",
        label: "Webhook Outbox & HMAC Inspector",
        hint: "/webhooks",
        section: "Navigate",
        icon: <Webhook className="h-4 w-4 text-sky-400" />,
        run: () => router.push("/webhooks"),
      },
      {
        id: "nav-recon",
        label: "Bank Settlement Reconciliation",
        hint: "/reconciliation",
        section: "Navigate",
        icon: <FileSpreadsheet className="h-4 w-4 text-emerald-400" />,
        run: () => router.push("/reconciliation"),
      },
      {
        id: "nav-security",
        label: "Audit Chain, API Keys & RBAC",
        hint: "/security",
        section: "Navigate",
        icon: <Lock className="h-4 w-4 text-rose-400" />,
        run: () => router.push("/security"),
      },
      {
        id: "act-theme",
        label: `Switch to ${theme === "dark" ? "Light" : "Dark"} Terminal Mode`,
        hint: "Theme",
        section: "Quick Actions",
        icon: theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />,
        run: () => toggleTheme(),
      },
      {
        id: "role-owner",
        label: "Switch RBAC Role -> OWNER (Full Access)",
        hint: "Aarav Mehta",
        section: "Switch Role",
        icon: <Lock className="h-4 w-4 text-emerald-400" />,
        run: () => void switchRole("OWNER"),
      },
      {
        id: "role-finance",
        label: "Switch RBAC Role -> FINANCE_ADMIN",
        hint: "Priya Nair",
        section: "Switch Role",
        icon: <Lock className="h-4 w-4 text-sky-400" />,
        run: () => void switchRole("FINANCE_ADMIN"),
      },
      {
        id: "role-risk",
        label: "Switch RBAC Role -> RISK_ANALYST",
        hint: "Vikram Rao",
        section: "Switch Role",
        icon: <Lock className="h-4 w-4 text-amber-400" />,
        run: () => void switchRole("RISK_ANALYST"),
      },
      {
        id: "role-auditor",
        label: "Switch RBAC Role -> AUDITOR (Read-Only)",
        hint: "Elena Rostova",
        section: "Switch Role",
        icon: <Lock className="h-4 w-4 text-slate-400" />,
        run: () => void switchRole("AUDITOR"),
      },
    ],
    [router, switchRole, theme, toggleTheme],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) => i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q),
    );
  }, [items, query]);

  if (!filtered) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-20 p-4 backdrop-blur-[2px]">
      <div className="fixed inset-0" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module, role, or command..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
          />
          <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>
        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              No matching command found.
            </p>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  item.run();
                  onClose();
                }}
                className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition hover:bg-[var(--bg-elevated)]"
              >
                <span className="flex items-center gap-2.5 text-[var(--text-primary)]">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">{item.hint}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
