"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Webhook,
  ZapOff,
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
import { cn, formatRelativeTime } from "@/lib/utils";

interface WebhookEndpoint {
  id: string;
  url: string;
  description: string;
  signingSecret: string;
  events: string[];
  active: boolean;
  simulateFailureRate: number;
}

interface WebhookDelivery {
  id: string;
  endpointId: string;
  endpointUrl: string;
  eventType: string;
  payloadJson: string;
  signatureHeader: string;
  status: string;
  httpStatus: number;
  attemptCount: number;
  maxAttempts: number;
  latencyMs: number;
  responseBody: string;
  nextRetryAt: string | null;
  createdAt: string;
}

export function WebhooksWorkspace() {
  const { can, pushToast } = useApp();
  const [endpoints, setEndpoints] = useState<WebhookEndpoint[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [selectedDelivery, setSelectedDelivery] = useState<WebhookDelivery | null>(null);
  const [testEventType, setTestEventType] = useState("transfer.posted");

  // HMAC verifier state
  const [verifySecret, setVerifySecret] = useState("");
  const [verifyHeader, setVerifyHeader] = useState("");
  const [verifyPayload, setVerifyPayload] = useState("");
  const [verifyOutcome, setVerifyOutcome] = useState<{ valid: boolean } | null>(null);

  // New endpoint modal
  const [epModalOpen, setEpModalOpen] = useState(false);
  const [newUrl, setNewUrl] = useState("https://hooks.treasury-partner.io/events");
  const [newDesc, setNewDesc] = useState("Secondary Settlement Analytics Sink");

  const loadWebhooks = useCallback(async () => {
    const res = await fetch("/api/webhooks", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setEndpoints(data.endpoints ?? []);
    const list = (data.deliveries ?? []) as WebhookDelivery[];
    setDeliveries(list);
    setSelectedDelivery((prev) =>
      prev ? (list.find((d) => d.id === prev.id) ?? list[0] ?? null) : (list[0] ?? null),
    );
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/webhooks", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setEndpoints(data.endpoints ?? []);
        const list = (data.deliveries ?? []) as WebhookDelivery[];
        setDeliveries(list);
        setSelectedDelivery((prev) =>
          prev ? (list.find((d) => d.id === prev.id) ?? list[0] ?? null) : (list[0] ?? null),
        );
      });
    return () => {
      active = false;
    };
  }, []);

  const dispatchTest = async (forceSimulateFailure: boolean) => {
    const res = await fetch("/api/webhooks/dispatch-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventType: testEventType, forceSimulateFailure }),
    });
    const body = await res.json();
    if (!res.ok) {
      pushToast({ title: "Dispatch Failed", description: body.error, tone: "danger" });
      return;
    }
    pushToast({
      title: forceSimulateFailure ? "503 Retry Event Dispatched" : "200 OK Event Dispatched",
      description: `${body.deliveries?.length ?? 0} endpoint(s) notified`,
      tone: forceSimulateFailure ? "warning" : "success",
    });
    await loadWebhooks();
  };

  const replayDelivery = async (id: string, simulateFail: boolean) => {
    const res = await fetch(`/api/webhooks/deliveries/${id}/replay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ simulateFail }),
    });
    const body = await res.json();
    if (!res.ok) {
      pushToast({ title: "Replay Blocked", description: body.error, tone: "danger" });
      return;
    }
    pushToast({
      title: `Delivery ${body.delivery.status}`,
      description: `Attempt #${body.delivery.attemptCount} -> HTTP ${body.delivery.httpStatus}`,
      tone: simulateFail ? "warning" : "success",
    });
    await loadWebhooks();
  };

  const toggleEndpoint = async (ep: WebhookEndpoint) => {
    const res = await fetch(`/api/webhooks/endpoints/${ep.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !ep.active }),
    });
    if (res.ok) {
      await loadWebhooks();
    }
  };

  const createEndpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/webhooks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: newUrl,
        description: newDesc,
        events: ["transfer.posted", "transfer.held", "transfer.reversed"],
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      pushToast({ title: "Endpoint Error", description: body.error, tone: "danger" });
      return;
    }
    setEpModalOpen(false);
    pushToast({ title: "Webhook Endpoint Registered", tone: "success" });
    await loadWebhooks();
  };

  const fillVerifierFromSelected = () => {
    if (!selectedDelivery) return;
    const ep = endpoints.find((e) => e.id === selectedDelivery.endpointId);
    setVerifySecret(ep?.signingSecret ?? "");
    setVerifyHeader(selectedDelivery.signatureHeader);
    setVerifyPayload(selectedDelivery.payloadJson);
    setVerifyOutcome(null);
  };

  const runSignatureVerify = async () => {
    const res = await fetch("/api/webhooks/verify-signature", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: verifySecret,
        signatureHeader: verifyHeader,
        payloadJson: verifyPayload,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setVerifyOutcome(data);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Outbox Webhooks & HMAC Inspector</h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Signed event outbox (`X-Meridian-Signature`), exponential backoff retry simulation, and cryptographic verifier
          </p>
        </div>
        <Button onClick={() => setEpModalOpen(true)} disabled={!can("webhooks:manage")}>
          <Plus className="h-4 w-4" />
          Register Endpoint
        </Button>
      </div>

      {/* Simulator Bar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Webhook className="h-4 w-4 text-sky-400" />
            <span className="text-xs font-semibold">Live Event Simulator:</span>
            <select
              value={testEventType}
              onChange={(e) => setTestEventType(e.target.value)}
              className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs outline-none"
            >
              <option value="transfer.posted">transfer.posted</option>
              <option value="transfer.held">transfer.held</option>
              <option value="transfer.reversed">transfer.reversed</option>
              <option value="reconciliation.completed">reconciliation.completed</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="emerald"
              disabled={!can("webhooks:manage")}
              onClick={() => dispatchTest(false)}
            >
              <Send className="h-3.5 w-3.5" />
              Dispatch 200 OK
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={!can("webhooks:manage")}
              onClick={() => dispatchTest(true)}
            >
              <ZapOff className="h-3.5 w-3.5" />
              Simulate 503 Outage (Queue Retry)
            </Button>
          </div>
        </div>
      </Card>

      {/* Endpoints Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {endpoints.map((ep) => (
          <Card key={ep.id} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Badge tone={ep.active ? "emerald" : "neutral"}>
                    {ep.active ? "ACTIVE" : "PAUSED"}
                  </Badge>
                  <span className="truncate font-mono text-xs font-semibold text-sky-400">
                    {ep.url}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">{ep.description}</p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={!can("webhooks:manage")}
                onClick={() => toggleEndpoint(ep)}
              >
                {ep.active ? "Pause" : "Enable"}
              </Button>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-[11px]">
              <div className="flex items-center gap-1.5 font-mono text-[var(--text-muted)]">
                <KeyRound className="h-3 w-3" />
                <span>{ep.signingSecret.slice(0, 14)}••••</span>
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(ep.signingSecret);
                    pushToast({ title: "Signing Secret Copied", tone: "info" });
                  }}
                  className="cursor-pointer text-sky-400 hover:underline"
                >
                  <Copy className="h-3 w-3" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {ep.events.map((ev) => (
                  <span
                    key={ev}
                    className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px]"
                  >
                    {ev}
                  </span>
                ))}
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Delivery Log + Inspector Split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader
            title={`Webhook Delivery Attempts (${deliveries.length})`}
            subtitle="Click any delivery to inspect signed payload and replay backoff"
          />
          <div className="divide-y divide-[var(--border-subtle)] max-h-[460px] overflow-y-auto">
            {deliveries.map((d) => (
              <button
                key={d.id}
                onClick={() => setSelectedDelivery(d)}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-3.5 text-left text-xs transition hover:bg-[var(--bg-elevated)]/60",
                  selectedDelivery?.id === d.id && "bg-sky-500/8",
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge tone={statusTone(d.status)}>{d.status}</Badge>
                    <span className="font-mono font-semibold text-sky-400">{d.eventType}</span>
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
                    {d.endpointUrl}
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div className="text-[11px]">
                    HTTP {d.httpStatus} · #{d.attemptCount}/{d.maxAttempts}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {d.latencyMs}ms · {formatRelativeTime(d.createdAt)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader
            title="Delivery & HMAC Inspector"
            subtitle={selectedDelivery ? selectedDelivery.id : "Select a delivery"}
          />
          {selectedDelivery ? (
            <div className="space-y-4 p-5 text-xs">
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="emerald"
                  disabled={!can("webhooks:manage")}
                  onClick={() => replayDelivery(selectedDelivery.id, false)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Replay (200 OK)
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={!can("webhooks:manage")}
                  onClick={() => replayDelivery(selectedDelivery.id, true)}
                >
                  Replay w/ Fail (502)
                </Button>
              </div>

              <div>
                <div className="mb-1 text-[11px] font-semibold text-[var(--text-muted)] uppercase">
                  X-Meridian-Signature
                </div>
                <div className="break-all rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[10px] text-sky-400">
                  {selectedDelivery.signatureHeader}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[11px] font-semibold text-[var(--text-muted)] uppercase">
                  Signed Event Payload
                </div>
                <pre className="max-h-44 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  {JSON.stringify(JSON.parse(selectedDelivery.payloadJson), null, 2)}
                </pre>
              </div>

              <div>
                <div className="mb-1 text-[11px] font-semibold text-[var(--text-muted)] uppercase">
                  Receiver Response ({selectedDelivery.httpStatus})
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[10px]">
                  {selectedDelivery.responseBody}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">
              Select a webhook delivery to inspect headers and payload.
            </div>
          )}
        </Card>
      </div>

      {/* HMAC Signature Verifier */}
      <Card>
        <CardHeader
          title="Interactive HMAC-SHA256 Signature Verifier"
          subtitle="Verify timing-safe webhook signatures (edit payload by 1 space to watch signature invalidate!)"
          action={
            <Button size="sm" variant="secondary" onClick={fillVerifierFromSelected}>
              Load Selected Delivery
            </Button>
          }
        />
        <div className="grid grid-cols-1 gap-3 p-5 text-xs md:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium">Endpoint Signing Secret</label>
            <input
              value={verifySecret}
              onChange={(e) => setVerifySecret(e.target.value)}
              placeholder="whsec_..."
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium">X-Meridian-Signature Header</label>
            <input
              value={verifyHeader}
              onChange={(e) => setVerifyHeader(e.target.value)}
              placeholder="t=...,v1=..."
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block font-medium">Raw JSON Body</label>
            <textarea
              rows={3}
              value={verifyPayload}
              onChange={(e) => setVerifyPayload(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 font-mono text-[11px] outline-none"
            />
          </div>
          <div className="flex items-center gap-3 md:col-span-2">
            <Button size="sm" onClick={runSignatureVerify}>
              Verify Signature
            </Button>
            {verifyOutcome && (
              <Badge tone={verifyOutcome.valid ? "emerald" : "crimson"} className="px-3 py-1">
                {verifyOutcome.valid ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    CRYPTOGRAPHICALLY VALID
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-3.5 w-3.5" />
                    INVALID SIGNATURE / TAMPERED PAYLOAD
                  </>
                )}
              </Badge>
            )}
          </div>
        </div>
      </Card>

      <Modal
        open={epModalOpen}
        onClose={() => setEpModalOpen(false)}
        title="Register Webhook Endpoint"
      >
        <form onSubmit={createEndpoint} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium">Destination HTTPS URL</label>
            <input
              required
              type="url"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium">Description</label>
            <input
              required
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setEpModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Endpoint</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
