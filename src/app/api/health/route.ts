import { NextResponse } from "next/server";
import { ensureDatabaseReady, DEMO_ORG_ID } from "@/db/seed";
import { getTrialBalance } from "@/services/ledger";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = await ensureDatabaseReady();
    const trial = await getTrialBalance(db, DEMO_ORG_ID);
    return NextResponse.json({
      status: "healthy",
      service: "meridian-ledger",
      timestamp: new Date().toISOString(),
      ledgerBalanced: trial.balanced,
      imbalanceCents: trial.equationImbalanceCents,
    });
  } catch (err) {
    return NextResponse.json(
      { status: "degraded", error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 },
    );
  }
}
