import { and, desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { journalEntries, riskRules } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { newId } from "@/lib/crypto";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { appendAuditLog } from "@/services/audit";

export const dynamic = "force-dynamic";

const createRuleSchema = z.object({
  name: z.string().min(3).max(80),
  ruleType: z.enum([
    "AMOUNT_THRESHOLD",
    "VELOCITY_WINDOW",
    "CORRIDOR_RESTRICTION",
    "STRUCTURING_PATTERN",
    "HIGH_RISK_COUNTERPARTY",
  ]),
  thresholdValue: z.number().int().min(0).default(0),
  corridorMatch: z.string().optional().nullable(),
  patternMatch: z.string().optional().nullable(),
  scoreWeight: z.number().int().min(5).max(100).default(30),
  action: z.enum(["HOLD", "BLOCK"]).default("HOLD"),
  description: z.string().max(240).default(""),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "risk:read");
    const db = await ensureDatabaseReady();

    const [rules, heldEntries, blockedEntries] = await Promise.all([
      db
        .select()
        .from(riskRules)
        .where(eq(riskRules.organizationId, auth.organizationId))
        .orderBy(desc(riskRules.createdAt)),
      db
        .select()
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.organizationId, auth.organizationId),
            eq(journalEntries.status, "PENDING_REVIEW"),
          ),
        )
        .orderBy(desc(journalEntries.createdAt)),
      db
        .select()
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.organizationId, auth.organizationId),
            eq(journalEntries.status, "REJECTED"),
          ),
        )
        .orderBy(desc(journalEntries.createdAt))
        .limit(10),
    ]);

    return NextResponse.json({
      rules,
      reviewQueue: heldEntries.map((e) => ({
        ...e,
        riskFactors: JSON.parse(e.riskFactorsJson || "[]"),
      })),
      recentRejected: blockedEntries.map((e) => ({
        ...e,
        riskFactors: JSON.parse(e.riskFactorsJson || "[]"),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "risk:rules");
    const body = createRuleSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const id = newId("rule");
    const createdAt = new Date().toISOString();

    await db.insert(riskRules).values({
      id,
      organizationId: auth.organizationId,
      name: body.name,
      ruleType: body.ruleType,
      thresholdValue: body.thresholdValue,
      corridorMatch: body.corridorMatch ?? null,
      patternMatch: body.patternMatch ?? null,
      scoreWeight: body.scoreWeight,
      action: body.action,
      enabled: true,
      description: body.description,
      createdAt,
    });

    await appendAuditLog(db, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      action: "risk_rule.created",
      resourceType: "risk_rule",
      resourceId: id,
      metadata: { name: body.name, ruleType: body.ruleType, action: body.action },
      createdAt,
    });

    const [created] = await db.select().from(riskRules).where(eq(riskRules.id, id)).limit(1);
    return NextResponse.json({ rule: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
