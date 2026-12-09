import { EventEmitter } from "node:events";

export interface TelemetryEvent {
  id: string;
  organizationId: string;
  type:
    | "ledger.posted"
    | "ledger.held"
    | "ledger.reversed"
    | "risk.approved"
    | "risk.rejected"
    | "webhook.delivered"
    | "webhook.retrying"
    | "reconciliation.completed";
  title: string;
  detail: string;
  amountCents?: number;
  severity: "info" | "success" | "warning" | "danger";
  timestamp: string;
}

const globalForEvents = globalThis as unknown as {
  __meridianEventBus?: EventEmitter;
  __meridianRecentEvents?: TelemetryEvent[];
};

function getBus(): EventEmitter {
  if (!globalForEvents.__meridianEventBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(100);
    globalForEvents.__meridianEventBus = emitter;
  }
  return globalForEvents.__meridianEventBus;
}

function getRecentBuffer(): TelemetryEvent[] {
  if (!globalForEvents.__meridianRecentEvents) {
    globalForEvents.__meridianRecentEvents = [];
  }
  return globalForEvents.__meridianRecentEvents;
}

export function publishTelemetryEvent(event: TelemetryEvent): void {
  const buffer = getRecentBuffer();
  buffer.unshift(event);
  if (buffer.length > 50) {
    buffer.length = 50;
  }
  getBus().emit("telemetry", event);
}

export function subscribeTelemetryEvents(
  organizationId: string,
  listener: (event: TelemetryEvent) => void,
): () => void {
  const handler = (event: TelemetryEvent) => {
    if (event.organizationId === organizationId) {
      listener(event);
    }
  };
  getBus().on("telemetry", handler);
  return () => {
    getBus().off("telemetry", handler);
  };
}

export function getRecentTelemetryEvents(organizationId: string, limit = 12): TelemetryEvent[] {
  return getRecentBuffer()
    .filter((event) => event.organizationId === organizationId)
    .slice(0, limit);
}
