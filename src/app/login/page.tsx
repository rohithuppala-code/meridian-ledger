"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Landmark, Lock } from "lucide-react";
import { useApp } from "@/components/providers/app-provider";
import { Badge, Button, Card } from "@/components/ui/primitives";
import type { UserRole } from "@/lib/auth";

export default function LoginPage() {
  const router = useRouter();
  const { refreshSession, switchRole, pushToast } = useApp();
  const [email, setEmail] = useState("owner@meridianledger.dev");
  const [password, setPassword] = useState("Meridian@2026");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Authentication failed.");
        return;
      }
      await refreshSession();
      pushToast({ title: `Signed in as ${data.user.name}`, tone: "success" });
      router.push("/");
    } finally {
      setSubmitting(false);
    }
  };

  const quickEnter = async (role: UserRole) => {
    await switchRole(role);
    router.push("/");
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
            <Landmark className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight">MeridianLedger</h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Enterprise Double-Entry Treasury & Risk Control Plane
          </p>
        </div>

        <Card className="p-6">
          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                Work Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-10 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                Password (scrypt verified)
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-10 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 outline-none focus:border-sky-500"
              />
            </div>
            {error && <p className="text-rose-400">{error}</p>}
            <Button type="submit" className="w-full" disabled={submitting}>
              <Lock className="h-3.5 w-3.5" />
              {submitting ? "Verifying Credentials..." : "Sign In with JWT Session"}
            </Button>
          </form>

          <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
            <div className="mb-2.5 text-[11px] font-medium text-[var(--text-muted)]">
              Instant Sandbox Role Access (Default Password: <code className="font-mono">Meridian@2026</code>)
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(["OWNER", "FINANCE_ADMIN", "RISK_ANALYST", "AUDITOR"] as const).map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => quickEnter(role)}
                  className="flex cursor-pointer items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] hover:border-sky-500"
                >
                  <Badge tone={role === "AUDITOR" ? "neutral" : "emerald"}>{role}</Badge>
                  <ArrowRight className="h-3 w-3 text-[var(--text-muted)]" />
                </button>
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
