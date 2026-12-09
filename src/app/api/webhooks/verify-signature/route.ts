import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { verifyWebhookSignature } from "@/lib/crypto";
import { handleApiError, requireAuth } from "@/lib/server-auth";

const verifySchema = z.object({
  secret: z.string().min(1),
  signatureHeader: z.string().min(1),
  payloadJson: z.string().min(1),
});

export async function POST(request: NextRequest) {
  try {
    await requireAuth(request, "webhooks:read");
    const body = verifySchema.parse(await request.json());
    const result = verifyWebhookSignature(body.secret, body.signatureHeader, body.payloadJson);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
