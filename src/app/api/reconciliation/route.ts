import { desc, eq, inArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { reconciliationBatches, reconciliationItems } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { runReconciliationBatch } from "@/services/reconciliation";

export const dynamic = "force-dynamic";

const uploadCsvSchema = z.object({
  filename: z.string().min(3).max(120).default("settlement_batch.csv"),
  csvText: z.string().min(10),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "reconciliation:read");
    const db = await ensureDatabaseReady();

    const batches = await db
      .select()
      .from(reconciliationBatches)
      .where(eq(reconciliationBatches.organizationId, auth.organizationId))
      .orderBy(desc(reconciliationBatches.createdAt));

    const batchIds = batches.map((b) => b.id);
    const items =
      batchIds.length > 0
        ? await db
            .select()
            .from(reconciliationItems)
            .where(inArray(reconciliationItems.batchId, batchIds))
        : [];

    const itemsByBatch = new Map<string, typeof items>();
    for (const item of items) {
      const list = itemsByBatch.get(item.batchId) ?? [];
      list.push(item);
      itemsByBatch.set(item.batchId, list);
    }

    return NextResponse.json({
      batches: batches.map((b) => ({
        ...b,
        items: itemsByBatch.get(b.id) ?? [],
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "reconciliation:write");
    const body = uploadCsvSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const result = await runReconciliationBatch(db, {
      organizationId: auth.organizationId,
      filename: body.filename,
      csvText: body.csvText,
      actor: {
        id: auth.userId,
        email: auth.email,
        role: auth.role,
      },
    });

    return NextResponse.json({ batch: result }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
