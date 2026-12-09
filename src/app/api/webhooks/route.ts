import { desc, eq } from "drizzle-orm";
import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { newId } from "@/lib/crypto";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { appendAuditLog } from "@/services/audit";

export const dynamic = "force-dynamic";

const createEndpointSchema = z.object({
  url: z.string().url(),
  description: z.string().min(3).max(160),
  events: z.array(z.string().min(1)).min(1),
  simulateFailureRate: z.number().int().min(0).max(100).default(0),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "webhooks:read");
    const db = await ensureDatabaseReady();

    const [endpoints, deliveries] = await Promise.all([
      db
        .select()
        .from(webhookEndpoints)
        .where(eq(webhookEndpoints.organizationId, auth.organizationId))
        .orderBy(desc(webhookEndpoints.createdAt)),
      db
        .select()
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.organizationId, auth.organizationId))
        .orderBy(desc(webhookDeliveries.createdAt))
        .limit(50),
    ]);

    const endpointMap = new Map(endpoints.map((ep) => [ep.id, ep.url]));

    return NextResponse.json({
      endpoints: endpoints.map((ep) => ({
        ...ep,
        events: JSON.parse(ep.eventsJson) as string[],
      })),
      deliveries: deliveries.map((d) => ({
        ...d,
        endpointUrl: endpointMap.get(d.endpointId) ?? d.endpointId,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "webhooks:manage");
    const body = createEndpointSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const id = newId("ep");
    const signingSecret = `whsec_${crypto.randomBytes(16).toString("hex")}`;
    const createdAt = new Date().toISOString();

    await db.insert(webhookEndpoints).values({
      id,
      organizationId: auth.organizationId,
      url: body.url,
      description: body.description,
      signingSecret,
      eventsJson: JSON.stringify(body.events),
      active: true,
      simulateFailureRate: body.simulateFailureRate,
      createdAt,
    });

    await appendAuditLog(db, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      action: "webhook_endpoint.created",
      resourceType: "webhook_endpoint",
      resourceId: id,
      metadata: { url: body.url, events: body.events },
      createdAt,
    });

    const [created] = await db
      .select()
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.id, id))
      .limit(1);

    return NextResponse.json(
      { endpoint: { ...created, events: body.events } },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
