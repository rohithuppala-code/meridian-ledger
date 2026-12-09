import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { dispatchWebhookEvent } from "@/services/webhooks";

const dispatchSchema = z.object({
  eventType: z.string().min(3).default("transfer.posted"),
  forceSimulateFailure: z.boolean().default(false),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "webhooks:manage");
    const body = dispatchSchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const deliveries = await dispatchWebhookEvent(
      db,
      auth.organizationId,
      body.eventType,
      {
        simulated: true,
        triggeredBy: auth.email,
        sampleReference: `SIM-${Date.now().toString().slice(-6)}`,
        amountCents: 425_000,
        currency: "USD",
      },
      { forceSimulateFailure: body.forceSimulateFailure },
    );

    return NextResponse.json({ deliveries }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
