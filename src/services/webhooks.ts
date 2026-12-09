import { and, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db/client";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema";
import { newId, signWebhookPayload } from "@/lib/crypto";
import { publishTelemetryEvent } from "@/lib/events";
import { appendAuditLog } from "@/services/audit";

export interface DispatchWebhookOptions {
  forceSimulateFailure?: boolean;
}

export async function dispatchWebhookEvent(
  db: AppDatabase,
  organizationId: string,
  eventType: string,
  data: Record<string, unknown>,
  options?: DispatchWebhookOptions,
) {
  const endpoints = await db
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.organizationId, organizationId), eq(webhookEndpoints.active, true)));

  const deliveriesCreated = [];

  for (const endpoint of endpoints) {
    let subscribed: string[] = [];
    try {
      subscribed = JSON.parse(endpoint.eventsJson) as string[];
    } catch {
      subscribed = ["*"];
    }

    if (!subscribed.includes("*") && !subscribed.includes(eventType)) {
      continue;
    }

    const now = new Date();
    const timestampSec = Math.floor(now.getTime() / 1000);
    const eventId = newId("evt");
    const payloadObj = {
      id: eventId,
      type: eventType,
      createdAt: now.toISOString(),
      organizationId,
      data,
    };
    const payloadJson = JSON.stringify(payloadObj);
    const signatureHeader = signWebhookPayload(endpoint.signingSecret, timestampSec, payloadJson);

    const shouldFail =
      options?.forceSimulateFailure === true ||
      (endpoint.simulateFailureRate > 0 && Math.random() * 100 < endpoint.simulateFailureRate);

    const deliveryId = newId("whd");
    const latencyMs = shouldFail ? 1840 : 24 + Math.floor(Math.random() * 48);
    const status = shouldFail ? "RETRYING" : "DELIVERED";
    const httpStatus = shouldFail ? 503 : 200;
    const responseBody = shouldFail
      ? '{"error":"service_unavailable","message":"Simulated upstream 503 timeout"}'
      : '{"received":true,"acknowledged":true}';
    const nextRetryAt = shouldFail ? new Date(now.getTime() + 30_000).toISOString() : null;
    const deliveredAt = shouldFail ? null : now.toISOString();

    await db.insert(webhookDeliveries).values({
      id: deliveryId,
      organizationId,
      endpointId: endpoint.id,
      eventType,
      payloadJson,
      signatureHeader,
      status,
      httpStatus,
      attemptCount: 1,
      maxAttempts: 5,
      latencyMs,
      responseBody,
      nextRetryAt,
      deliveredAt,
      createdAt: now.toISOString(),
    });

    deliveriesCreated.push({ id: deliveryId, endpointId: endpoint.id, status, httpStatus });

    publishTelemetryEvent({
      id: newId("tel"),
      organizationId,
      type: shouldFail ? "webhook.retrying" : "webhook.delivered",
      title: shouldFail ? `Webhook Retry Queued (${httpStatus})` : `Webhook Delivered (${httpStatus})`,
      detail: `${eventType} -> ${endpoint.url} (${latencyMs}ms)`,
      severity: shouldFail ? "warning" : "info",
      timestamp: now.toISOString(),
    });
  }

  return deliveriesCreated;
}

export async function replayWebhookDelivery(
  db: AppDatabase,
  params: {
    organizationId: string;
    deliveryId: string;
    simulateFail?: boolean;
    actor: { id: string; email: string; role: string };
  },
) {
  const existing = await db
    .select()
    .from(webhookDeliveries)
    .where(
      and(
        eq(webhookDeliveries.id, params.deliveryId),
        eq(webhookDeliveries.organizationId, params.organizationId),
      ),
    )
    .limit(1);

  if (!existing[0]) {
    throw new Error("Webhook delivery not found");
  }

  const delivery = existing[0];
  const endpointRows = await db
    .select()
    .from(webhookEndpoints)
    .where(eq(webhookEndpoints.id, delivery.endpointId))
    .limit(1);

  const endpoint = endpointRows[0];
  const nextAttempt = delivery.attemptCount + 1;
  const now = new Date();
  const timestampSec = Math.floor(now.getTime() / 1000);
  const signatureHeader = endpoint
    ? signWebhookPayload(endpoint.signingSecret, timestampSec, delivery.payloadJson)
    : delivery.signatureHeader;

  const shouldFail = params.simulateFail === true;
  const exhausted = shouldFail && nextAttempt >= delivery.maxAttempts;
  const nextStatus = shouldFail ? (exhausted ? "DEAD_LETTER" : "RETRYING") : "DELIVERED";
  const httpStatus = shouldFail ? 502 : 200;
  const latencyMs = shouldFail ? 1290 : 21 + Math.floor(Math.random() * 35);
  const backoffMs = Math.pow(2, nextAttempt) * 15_000;
  const nextRetryAt =
    shouldFail && !exhausted ? new Date(now.getTime() + backoffMs).toISOString() : null;
  const deliveredAt = shouldFail ? null : now.toISOString();
  const responseBody = shouldFail
    ? `{"error":"bad_gateway","attempt":${nextAttempt}}`
    : `{"received":true,"replayedAttempt":${nextAttempt}}`;

  await db
    .update(webhookDeliveries)
    .set({
      attemptCount: nextAttempt,
      status: nextStatus,
      httpStatus,
      latencyMs,
      signatureHeader,
      responseBody,
      nextRetryAt,
      deliveredAt,
    })
    .where(eq(webhookDeliveries.id, delivery.id));

  await appendAuditLog(db, {
    organizationId: params.organizationId,
    actorId: params.actor.id,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    action: "webhook.replayed",
    resourceType: "webhook_delivery",
    resourceId: delivery.id,
    metadata: {
      eventType: delivery.eventType,
      attemptCount: nextAttempt,
      resultingStatus: nextStatus,
      httpStatus,
    },
  });

  publishTelemetryEvent({
    id: newId("tel"),
    organizationId: params.organizationId,
    type: shouldFail ? "webhook.retrying" : "webhook.delivered",
    title: shouldFail
      ? `Webhook Replay Failed -> ${nextStatus}`
      : `Webhook Replayed (Attempt #${nextAttempt})`,
    detail: `${delivery.eventType} (${httpStatus}, ${latencyMs}ms)`,
    severity: shouldFail ? "danger" : "success",
    timestamp: now.toISOString(),
  });

  const updated = await db
    .select()
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.id, delivery.id))
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(1);

  return updated[0];
}
