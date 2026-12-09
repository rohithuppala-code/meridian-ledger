import { and, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { webhookEndpoints } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { appendAuditLog } from "@/services/audit";

const patchEndpointSchema = z.object({
  active: z.boolean().optional(),
  simulateFailureRate: z.number().int().min(0).max(100).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(request, "webhooks:manage");
    const { id } = await context.params;
    const body = patchEndpointSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const rows = await db
      .select()
      .from(webhookEndpoints)
      .where(
        and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.organizationId, auth.organizationId)),
      )
      .limit(1);

    if (!rows[0]) {
      return NextResponse.json({ error: "Webhook endpoint not found." }, { status: 404 });
    }

    await db
      .update(webhookEndpoints)
      .set({
        active: body.active ?? rows[0].active,
        simulateFailureRate: body.simulateFailureRate ?? rows[0].simulateFailureRate,
      })
      .where(eq(webhookEndpoints.id, id));

    await appendAuditLog(db, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      action: "webhook_endpoint.updated",
      resourceType: "webhook_endpoint",
      resourceId: id,
      metadata: body,
    });

    const [updated] = await db
      .select()
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.id, id))
      .limit(1);

    return NextResponse.json({
      endpoint: { ...updated, events: JSON.parse(updated.eventsJson) as string[] },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
