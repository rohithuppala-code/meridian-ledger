import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ensureDatabaseReady } from "@/db/seed";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { replayWebhookDelivery } from "@/services/webhooks";

const replaySchema = z.object({
  simulateFail: z.boolean().optional().default(false),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(request, "webhooks:manage");
    const { id } = await context.params;
    const raw = await request.text();
    const body = raw ? replaySchema.parse(JSON.parse(raw)) : { simulateFail: false };
    const db = await ensureDatabaseReady();

    const delivery = await replayWebhookDelivery(db, {
      organizationId: auth.organizationId,
      deliveryId: id,
      simulateFail: body.simulateFail,
      actor: {
        id: auth.userId,
        email: auth.email,
        role: auth.role,
      },
    });

    return NextResponse.json({ delivery });
  } catch (err) {
    return handleApiError(err);
  }
}
