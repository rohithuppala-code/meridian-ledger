"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useApp } from "@/components/providers/app-provider";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Modal,
} from "@/components/ui/primitives";
import { ALL_PERMISSIONS, type UserRole } from "@/lib/auth";
import { cn, formatRelativeTime } from "@/lib/utils";

interface AuditRow {
  seq: number;
  id: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadataJson: string;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

interface ChainVerification {
  valid: boolean;
  checkedCount: number;
  brokenAtSeq: number | null;
  brokenReason: string | null;
  headHash: string | null;
}

interface ApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  lastFour: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface TeamUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatarInitials: string;
}

export function SecurityWorkspace() {
  const { can, pushToast, switchRole, session } = useApp();
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [verification, setVerification] = useState<ChainVerification | null>(null);
  const [verifying, setVerifying] = useState(false);

  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [team, setTeam] = useState<TeamUser[]>([]);
  const [roleMatrix, setRoleMatrix] = useState<Record<string, string[]>>({});

  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState("CI/CD Settlement Runner");
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>([
    "ledger:read",
    "ledger:write",
    "webhooks:read",
  ]);
  const [newlyCreatedSecret, setNewlyCreatedSecret] = useState<string | null>(null);

  const loadSecurity = useCallback(async () => {
    const [auditRes, keyRes] = await Promise.all([
      fetch("/api/audit", { cache: "no-store" }),
      fetch("/api/security/keys", { cache: "no-store" }),
    ]);
    if (auditRes.ok) {
      const a = await auditRes.json();
      setLogs(a.logs ?? []);
      setVerification(a.verification ?? null);
    }
    if (keyRes.ok) {
      const k = await keyRes.json();
      setKeys(k.keys ?? []);
      setTeam(k.team ?? []);
      setRoleMatrix(k.rolePermissions ?? {});
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/audit", { cache: "no-store" }),
      fetch("/api/security/keys", { cache: "no-store" }),
    ]).then(async ([auditRes, keyRes]) => {
      if (!active) return;
      if (auditRes.ok) {
        const a = await auditRes.json();
        if (active) {
          setLogs(a.logs ?? []);
          setVerification(a.verification ?? null);
        }
      }
      if (keyRes.ok) {
        const k = await keyRes.json();
        if (active) {
          setKeys(k.keys ?? []);
          setTeam(k.team ?? []);
          setRoleMatrix(k.rolePermissions ?? {});
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const verifyChainNow = async () => {
    setVerifying(true);
    try {
      const res = await fetch("/api/audit/verify", { method: "POST" });
      if (!res.ok) return;
      const data = await res.json();
      setVerification(data.verification);
      pushToast({
        title: data.verification.valid
          ? "SHA-256 Hash Chain Verified"
          : "Hash Chain Tampering Detected!",
        description: `${data.verification.checkedCount} audit records cryptographically verified`,
        tone: data.verification.valid ? "success" : "danger",
      });
    } finally {
      setVerifying(false);
    }
  };

  const createKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/security/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newKeyName, scopes: newKeyScopes }),
    });
    const body = await res.json();
    if (!res.ok) {
      pushToast({ title: "API Key Creation Failed", description: body.error, tone: "danger" });
      return;
    }
    setNewlyCreatedSecret(body.rawKey);
    setKeyModalOpen(false);
    await loadSecurity();
  };

  const revokeKey = async (id: string) => {
    const res = await fetch(`/api/security/keys/${id}`, { method: "DELETE" });
    if (res.ok) {
      pushToast({ title: "API Key Revoked", tone: "warning" });
      await loadSecurity();
    }
  };

  const toggleScope = (scope: string) => {
    setNewKeyScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Audit Chain, API Vault & RBAC</h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Tamper-evident SHA-256 hash-chained audit trail, scoped Bearer API keys, and role-based access control
          </p>
        </div>
        <Button onClick={() => setKeyModalOpen(true)} disabled={!can("security:manage")}>
          <Plus className="h-4 w-4" />
          Generate Scoped API Key
        </Button>
      </div>

      {/* Cryptographic Chain Verification Banner */}
      {verification && (
        <Card
          className={cn(
            "p-5",
            verification.valid
              ? "border-emerald-500/35 bg-emerald-500/5"
              : "border-rose-500/40 bg-rose-500/5",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  "flex h-10 w-10 items-center justify-center rounded-xl",
                  verification.valid
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-rose-500/15 text-rose-400",
                )}
              >
                {verification.valid ? (
                  <ShieldCheck className="h-5 w-5" />
                ) : (
                  <ShieldAlert className="h-5 w-5" />
                )}
              </div>
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <span>Tamper-Evident SHA-256 Audit Chain</span>
                  <Badge tone={verification.valid ? "emerald" : "crimson"}>
                    {verification.valid ? "UNBROKEN INTEGRITY" : "CHAIN BROKEN"}
                  </Badge>
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                  Verified {verification.checkedCount} sequential blocks · Head:{" "}
                  {verification.headHash?.slice(0, 24)}...
                </p>
              </div>
            </div>
            <Button variant="emerald" size="sm" onClick={verifyChainNow} disabled={verifying}>
              <Link2 className="h-3.5 w-3.5" />
              {verifying ? "Recomputing SHA-256..." : "Verify Full Hash Chain"}
            </Button>
          </div>
        </Card>
      )}

      {/* Newly created secret one-time banner */}
      {newlyCreatedSecret && (
        <Card className="border-sky-500/40 bg-sky-500/8 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <div className="font-semibold text-sky-400">
                New API Key Generated (Shown Once — SHA-256 Hashed at Rest)
              </div>
              <div className="mt-1 font-mono text-sm font-bold">{newlyCreatedSecret}</div>
            </div>
            <Button
              size="sm"
              onClick={() => {
                navigator.clipboard?.writeText(newlyCreatedSecret);
                pushToast({ title: "API Key Copied", tone: "info" });
              }}
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Secret
            </Button>
          </div>
        </Card>
      )}

      {/* API Keys + RBAC Matrix */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Scoped API Keys"
            subtitle="Authenticate programmatic transfers via Authorization: Bearer ml_live_..."
          />
          <div className="divide-y divide-[var(--border-subtle)]">
            {keys.map((k) => (
              <div key={k.id} className="flex items-center justify-between gap-3 p-4 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-3.5 w-3.5 text-sky-400" />
                    <span className="font-semibold">{k.name}</span>
                    <Badge tone={k.revokedAt ? "crimson" : "emerald"}>
                      {k.revokedAt ? "REVOKED" : "ACTIVE"}
                    </Badge>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                    {k.keyPrefix}••••••••{k.lastFour}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {k.scopes.map((s) => (
                      <span
                        key={s}
                        className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px]"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
                {!k.revokedAt && can("security:manage") && (
                  <Button size="sm" variant="danger" onClick={() => revokeKey(k.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Team RBAC Matrix"
            subtitle="Click any team member to impersonate role & test API permission enforcement"
          />
          <div className="divide-y divide-[var(--border-subtle)]">
            {team.map((member) => {
              const perms = roleMatrix[member.role] ?? [];
              const active = session?.role === member.role;
              return (
                <div
                  key={member.id}
                  className="flex items-center justify-between gap-3 p-4 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-500/15 font-mono font-bold text-sky-400">
                      {member.avatarInitials}
                    </div>
                    <div>
                      <div className="font-semibold">{member.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {member.email} · {perms.length} scopes
                      </div>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={active ? "emerald" : "secondary"}
                    onClick={() => switchRole(member.role)}
                  >
                    {active && <CheckCircle2 className="h-3.5 w-3.5" />}
                    {member.role}
                  </Button>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Audit Chain Table */}
      <Card>
        <CardHeader
          title={`Cryptographic Audit Ledger (${logs.length} recent blocks)`}
          subtitle="Every block links entryHash = SHA256(prevHash | actor | action | resource | metadata)"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <th className="px-5 py-3 font-medium">Seq</th>
                <th className="px-4 py-3 font-medium">Actor</th>
                <th className="px-4 py-3 font-medium">Action & Resource</th>
                <th className="px-4 py-3 font-medium">Prev Hash → Entry Hash</th>
                <th className="px-5 py-3 text-right font-medium">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {logs.map((row) => (
                <tr key={row.id} className="hover:bg-[var(--bg-elevated)]/50">
                  <td className="px-5 py-3 font-mono font-bold text-emerald-400">#{row.seq}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{row.actorEmail}</div>
                    <div className="font-mono text-[10px] text-[var(--text-muted)]">
                      {row.actorRole}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone="cyan">{row.action}</Badge>
                    <div className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">
                      {row.resourceType}:{row.resourceId}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[10px]">
                    <div className="text-[var(--text-muted)]">
                      prev: {row.prevHash.slice(0, 14)}...
                    </div>
                    <div className="text-sky-400">hash: {row.entryHash.slice(0, 14)}...</div>
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-[11px] text-[var(--text-muted)]">
                    {formatRelativeTime(row.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        open={keyModalOpen}
        onClose={() => setKeyModalOpen(false)}
        title="Create Scoped API Key"
        subtitle="Select least-privilege scopes for programmatic REST access"
      >
        <form onSubmit={createKey} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium">Key Label</label>
            <input
              required
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium">Permissions</label>
            <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-[var(--border-subtle)] p-2">
              {ALL_PERMISSIONS.map((perm) => (
                <label key={perm} className="flex cursor-pointer items-center gap-2 font-mono text-[11px]">
                  <input
                    type="checkbox"
                    checked={newKeyScopes.includes(perm)}
                    onChange={() => toggleScope(perm)}
                    className="accent-sky-500"
                  />
                  {perm}
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setKeyModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={newKeyScopes.length === 0}>
              Generate Key
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
