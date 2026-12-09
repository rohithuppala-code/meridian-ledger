import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { evaluateTransferRisk } from "@/services/risk";

const simulateSchema = z.object({
  amountCents: z.number().int().positive(),
  corridor: z.enum([
    "DOMESTIC_ACH",
    "WIRE_SWIFT",
    "SEPA_INSTANT",
    "INTERNAL_POOL",
    "CARD_SETTLEMENT",
  ]),
  counterparty: z.string().min(1),
  recentTxCountOverride: z.number().int().min(0).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "risk:read");
    const body = simulateSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const evaluation = await evaluateTransferRisk(db, {
      organizationId: auth.organizationId,
      amountCents: body.amountCents,
      corridor: body.corridor,
      counterparty: body.counterparty,
      recentTxCountOverride: body.recentTxCountOverride,
    });

    return NextResponse.json({ evaluation });
  } catch (err) {
    return handleApiError(err);
  }
}
