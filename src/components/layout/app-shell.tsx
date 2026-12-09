"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Command,
  FileSpreadsheet,
  Landmark,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Webhook,
  X,
} from "lucide-react";
import { CommandPalette } from "@/components/layout/command-palette";
import { useApp } from "@/components/providers/app-provider";
import { Badge } from "@/components/ui/primitives";
import type { UserRole } from "@/lib/auth";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Command Center", icon: Activity },
  { href: "/ledger", label: "Double-Entry Ledger", icon: ArrowLeftRight },
  { href: "/accounts", label: "Chart of Accounts", icon: BookOpen },
  { href: "/risk", label: "Risk & Review Queue", icon: ShieldAlert },
  { href: "/webhooks", label: "Webhook Outbox", icon: Webhook },
  { href: "/reconciliation", label: "Reconciliation", icon: FileSpreadsheet },
  { href: "/security", label: "Audit & Security", icon: ShieldCheck },
];

const ROLES: { role: UserRole; label: string }[] = [
  { role: "OWNER", label: "OWNER (Full Control)" },
  { role: "FINANCE_ADMIN", label: "FINANCE_ADMIN" },
  { role: "RISK_ANALYST", label: "RISK_ANALYST" },
  { role: "AUDITOR", label: "AUDITOR (Read-Only)" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    theme,
    toggleTheme,
    session,
    organization,
    sseConnected,
    toasts,
    dismissToast,
    switchRole,
    refreshSession,
    loadingSession,
  } = useApp();

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [roleDropdownOpen, setRoleDropdownOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
        setRoleDropdownOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (pathname === "/login") {
    return <>{children}</>;
  }

  const handleSignOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    await refreshSession();
    router.push("/login");
  };

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:flex">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-500 ring-1 ring-emerald-500/30">
            <Landmark className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight">MeridianLedger</div>
            <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)] uppercase">
              Treasury Control Plane
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-sky-500/12 text-sky-600 dark:text-sky-300"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border-subtle)] p-4">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="text-[var(--text-secondary)]">Double-Entry Invariant</span>
              <span className="inline-flex items-center gap-1 text-emerald-500">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Zero-Sum
              </span>
            </div>
            <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
              Assets + Exp = Liab + Eq + Rev
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-64 flex-col bg-[var(--bg-surface)] p-4 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <span className="font-bold">MeridianLedger</span>
              <button onClick={() => setMobileMenuOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium",
                      active
                        ? "bg-sky-500/12 text-sky-500"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-4 backdrop-blur-md lg:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden items-center gap-2 sm:flex">
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {organization?.name ?? "Meridian Payments Corp"}
              </span>
              <Badge tone="emerald">{organization?.environment ?? "PRODUCTION"}</Badge>
            </div>
            <Badge tone={sseConnected ? "cyan" : "neutral"} className="hidden md:inline-flex">
              <Radio className={cn("h-3 w-3", sseConnected && "animate-pulse")} />
              {sseConnected ? "SSE LIVE" : "STREAM CONNECTING"}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setPaletteOpen(true)}
              className="hidden cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:inline-flex"
            >
              <Command className="h-3.5 w-3.5" />
              <span>Quick Jump</span>
              <kbd className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
                Ctrl K
              </kbd>
            </button>

            <button
              onClick={toggleTheme}
              title="Toggle Dark / Light Theme"
              className="cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {!loadingSession && session ? (
              <div className="relative">
                <button
                  onClick={() => setRoleDropdownOpen((v) => !v)}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs hover:border-[var(--border-strong)]"
                >
                  <span className="hidden font-medium text-[var(--text-primary)] sm:inline">
                    {session.name}
                  </span>
                  <Badge tone={session.role === "AUDITOR" ? "neutral" : "emerald"}>
                    {session.role}
                  </Badge>
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                </button>

                {roleDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-xl">
                    <div className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                      Test RBAC Enforcement (Switches JWT)
                    </div>
                    {ROLES.map((item) => (
                      <button
                        key={item.role}
                        onClick={() => {
                          setRoleDropdownOpen(false);
                          void switchRole(item.role);
                        }}
                        className={cn(
                          "flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-elevated)]",
                          session.role === item.role && "bg-sky-500/10 text-sky-500 font-semibold",
                        )}
                      >
                        <span>{item.label}</span>
                        {session.role === item.role && <CheckCircle2 className="h-3.5 w-3.5" />}
                      </button>
                    ))}
                    <div className="my-1 border-t border-[var(--border-subtle)]" />
                    <button
                      onClick={handleSignOut}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-rose-500 hover:bg-rose-500/10"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign Out to Login Page
                    </button>
                  </div>
                )}
              </div>
            ) : (
              !loadingSession && (
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In
                </Link>
              )
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          {!loadingSession && !session ? (
            <div className="mx-auto mt-16 max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center">
              <h2 className="text-lg font-semibold">Session Signed Out</h2>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Sign in with your demo credentials or switch into an active sandbox role.
              </p>
              <Link
                href="/login"
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950"
              >
                <LogIn className="h-4 w-4" />
                Go to Sign In
              </Link>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Global Live Toast Stack */}
      <div className="fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              "flex items-start justify-between gap-2 rounded-xl border bg-[var(--bg-surface)] p-3.5 shadow-xl",
              toast.tone === "success" && "border-emerald-500/40",
              toast.tone === "warning" && "border-amber-500/40",
              toast.tone === "danger" && "border-rose-500/40",
              toast.tone === "info" && "border-sky-500/40",
            )}
          >
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">{toast.title}</div>
              {toast.description && (
                <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  {toast.description}
                </div>
              )}
            </div>
            <button
              onClick={() => dismissToast(toast.id)}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
