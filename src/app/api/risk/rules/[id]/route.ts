import { and, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { riskRules } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { appendAuditLog } from "@/services/audit";

const patchRuleSchema = z.object({
  enabled: z.boolean().optional(),
  thresholdValue: z.number().int().min(0).optional(),
  scoreWeight: z.number().int().min(5).max(100).optional(),
  action: z.enum(["HOLD", "BLOCK"]).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(request, "risk:rules");
    const { id } = await context.params;
    const body = patchRuleSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const existing = await db
      .select()
      .from(riskRules)
      .where(and(eq(riskRules.id, id), eq(riskRules.organizationId, auth.organizationId)))
      .limit(1);

    if (!existing[0]) {
      return NextResponse.json({ error: "Risk rule not found." }, { status: 404 });
    }

    await db
      .update(riskRules)
      .set({
        enabled: body.enabled ?? existing[0].enabled,
        thresholdValue: body.thresholdValue ?? existing[0].thresholdValue,
        scoreWeight: body.scoreWeight ?? existing[0].scoreWeight,
        action: body.action ?? existing[0].action,
      })
      .where(eq(riskRules.id, id));

    await appendAuditLog(db, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      action: "risk_rule.updated",
      resourceType: "risk_rule",
      resourceId: id,
      metadata: body,
    });

    const [updated] = await db.select().from(riskRules).where(eq(riskRules.id, id)).limit(1);
    return NextResponse.json({ rule: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(request, "risk:rules");
    const { id } = await context.params;
    const db = await ensureDatabaseReady();

    await db
      .delete(riskRules)
      .where(and(eq(riskRules.id, id), eq(riskRules.organizationId, auth.organizationId)));

    await appendAuditLog(db, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      action: "risk_rule.deleted",
      resourceType: "risk_rule",
      resourceId: id,
    });

    return NextResponse.json({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
