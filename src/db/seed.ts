import { count, eq } from "drizzle-orm";
import { applySchema } from "@/db/bootstrap";
import { getClient, getDb, type AppDatabase } from "@/db/client";
import {
  apiKeys,
  ledgerAccounts,
  organizations,
  reconciliationBatches,
  reconciliationItems,
  riskRules,
  users,
  webhookDeliveries,
  webhookEndpoints,
} from "@/db/schema";
import { hashPassword, newId, sha256Hex, signWebhookPayload } from "@/lib/crypto";
import { appendAuditLog } from "@/services/audit";
import { postJournalEntry, reverseJournalEntry } from "@/services/ledger";
import type { Client } from "@libsql/client";

export const DEMO_ORG_ID = "org_meridian_prod";

export async function seedDatabase(db: AppDatabase): Promise<void> {
  const existingOrgs = await db.select({ total: count() }).from(organizations);
  if ((existingOrgs[0]?.total ?? 0) > 0) {
    return;
  }

  const daysAgo = (days: number, hoursOffset = 0) =>
    new Date(Date.now() - days * 86_400_000 - hoursOffset * 3_600_000).toISOString();

  await db.insert(organizations).values({
    id: DEMO_ORG_ID,
    name: "Meridian Payments Corp",
    slug: "meridian-payments",
    environment: "PRODUCTION",
    baseCurrency: "USD",
    createdAt: daysAgo(30),
  });

  const defaultPassHash = hashPassword("Meridian@2026");

  const seedUsers = [
    {
      id: "usr_owner_aarav",
      organizationId: DEMO_ORG_ID,
      email: "owner@meridianledger.dev",
      name: "Aarav Mehta",
      role: "OWNER" as const,
      passwordHash: defaultPassHash,
      avatarInitials: "AM",
      createdAt: daysAgo(30),
    },
    {
      id: "usr_finance_priya",
      organizationId: DEMO_ORG_ID,
      email: "finance@meridianledger.dev",
      name: "Priya Nair",
      role: "FINANCE_ADMIN" as const,
      passwordHash: defaultPassHash,
      avatarInitials: "PN",
      createdAt: daysAgo(28),
    },
    {
      id: "usr_risk_vikram",
      organizationId: DEMO_ORG_ID,
      email: "risk@meridianledger.dev",
      name: "Vikram Rao",
      role: "RISK_ANALYST" as const,
      passwordHash: defaultPassHash,
      avatarInitials: "VR",
      createdAt: daysAgo(25),
    },
    {
      id: "usr_auditor_elena",
      organizationId: DEMO_ORG_ID,
      email: "auditor@meridianledger.dev",
      name: "Elena Rostova",
      role: "AUDITOR" as const,
      passwordHash: defaultPassHash,
      avatarInitials: "ER",
      createdAt: daysAgo(20),
    },
  ];
  await db.insert(users).values(seedUsers);

  const actor = {
    id: seedUsers[0].id,
    email: seedUsers[0].email,
    role: seedUsers[0].role,
  };

  // Seed initial API key (demo metadata key)
  const demoRawKey = "ml_live_meridian_sandbox_9f2a8c71e4b30199";
  await db.insert(apiKeys).values({
    id: "key_erp_sync",
    organizationId: DEMO_ORG_ID,
    name: "NetSuite Treasury Sync",
    keyPrefix: demoRawKey.slice(0, 12),
    lastFour: demoRawKey.slice(-4),
    keyHash: sha256Hex(demoRawKey),
    scopesJson: JSON.stringify(["ledger:read", "ledger:write", "webhooks:read"]),
    createdByUserId: actor.id,
    lastUsedAt: daysAgo(0, 2),
    revokedAt: null,
    createdAt: daysAgo(18),
  });

  // Seed Chart of Accounts
  const acctIds = {
    treasury: "acct_1010_treasury",
    clearing: "acct_1020_clearing",
    escrow: "acct_1030_escrow",
    payable: "acct_2010_payable",
    equity: "acct_3010_equity",
    revenue: "acct_4010_revenue",
    expense: "acct_5010_expense",
  };

  await db.insert(ledgerAccounts).values([
    {
      id: acctIds.treasury,
      organizationId: DEMO_ORG_ID,
      code: "1010-TREASURY-USD",
      name: "Operating Treasury (JPM)",
      category: "ASSET",
      normalBalance: "DEBIT",
      currency: "USD",
      allowNegative: false,
      availableCents: 0,
      pendingCents: 0,
      description: "Primary institutional liquidity & wire settlement account",
      createdAt: daysAgo(30),
    },
    {
      id: acctIds.clearing,
      organizationId: DEMO_ORG_ID,
      code: "1020-CLEARING-POOL",
      name: "ACH & Card Clearing Pool",
      category: "ASSET",
      normalBalance: "DEBIT",
      currency: "USD",
      allowNegative: false,
      availableCents: 0,
      pendingCents: 0,
      description: "Incoming payment rail collection & settlement buffer",
      createdAt: daysAgo(30),
    },
    {
      id: acctIds.escrow,
      organizationId: DEMO_ORG_ID,
      code: "1030-ESCROW-RESERVE",
      name: "Merchant Rolling Reserve",
      category: "ASSET",
      normalBalance: "DEBIT",
      currency: "USD",
      allowNegative: false,
      availableCents: 0,
      pendingCents: 0,
      description: "Segregated reserve pool for chargeback & dispute coverage",
      createdAt: daysAgo(30),
    },
    {
      id: acctIds.payable,
      organizationId: DEMO_ORG_ID,
      code: "2010-MERCHANT-PAYABLE",
      name: "Merchant Payable Liability",
      category: "LIABILITY",
      normalBalance: "CREDIT",
      currency: "USD",
      allowNegative: false,
      availableCents: 0,
      pendingCents: 0,
      description: "Net settled funds owed to platform merchants",
      createdAt: daysAgo(30),
    },
    {
      id: acctIds.equity,
      organizationId: DEMO_ORG_ID,
      code: "3010-PAID-IN-CAPITAL",
      name: "Paid-In Treasury Capital",
      category: "EQUITY",
      normalBalance: "CREDIT",
      currency: "USD",
      allowNegative: false,
      availableCents: 0,
      pendingCents: 0,
      description: "Initial capitalization and treasury equity buffer",
      createdAt: daysAgo(30),
    },
    {
      id: acctIds.revenue,
      organizationId: DEMO_ORG_ID,
      code: "4010-PLATFORM-FEES",
      name: "Platform Take-Rate Revenue",
      category: "REVENUE",
      normalBalance: "CREDIT",
      currency: "USD",
      allowNegative: false,
      availableCents: 0,
      pendingCents: 0,
      description: "2.0% orchestration & FX spread fee revenue",
      createdAt: daysAgo(30),
    },
    {
      id: acctIds.expense,
      organizationId: DEMO_ORG_ID,
      code: "5010-NETWORK-FEES",
      name: "Interchange & Wire Network Fees",
      category: "EXPENSE",
      normalBalance: "DEBIT",
      currency: "USD",
      allowNegative: false,
      availableCents: 0,
      pendingCents: 0,
      description: "Upstream processor interchange, SWIFT, and Fedwire fees",
      createdAt: daysAgo(30),
    },
  ]);

  // Seed Risk Rules
  await db.insert(riskRules).values([
    {
      id: "rule_high_value_hold",
      organizationId: DEMO_ORG_ID,
      name: "High-Value Single Transfer Guard",
      ruleType: "AMOUNT_THRESHOLD",
      thresholdValue: 2_500_000, // $25,000
      corridorMatch: null,
      patternMatch: null,
      scoreWeight: 45,
      action: "HOLD",
      enabled: true,
      description: "Places transfers >= $25,000 into dual-control review queue.",
      createdAt: daysAgo(25),
    },
    {
      id: "rule_swift_corridor",
      organizationId: DEMO_ORG_ID,
      name: "Cross-Border SWIFT Dual Approval",
      ruleType: "CORRIDOR_RESTRICTION",
      thresholdValue: 1_000_000, // $10,000
      corridorMatch: "WIRE_SWIFT",
      patternMatch: null,
      scoreWeight: 35,
      action: "HOLD",
      enabled: true,
      description: "Requires Risk Analyst sign-off for SWIFT wires >= $10,000.",
      createdAt: daysAgo(25),
    },
    {
      id: "rule_structuring_band",
      organizationId: DEMO_ORG_ID,
      name: "AML Structuring Band Detector",
      ruleType: "STRUCTURING_PATTERN",
      thresholdValue: 900_000,
      corridorMatch: null,
      patternMatch: null,
      scoreWeight: 45,
      action: "HOLD",
      enabled: true,
      description: "Flags transfers falling inside $9,000 - $9,999 reporting threshold band.",
      createdAt: daysAgo(22),
    },
    {
      id: "rule_velocity_spike",
      organizationId: DEMO_ORG_ID,
      name: "Hourly Transfer Velocity Circuit Breaker",
      ruleType: "VELOCITY_WINDOW",
      thresholdValue: 10,
      corridorMatch: null,
      patternMatch: null,
      scoreWeight: 40,
      action: "HOLD",
      enabled: true,
      description: "Triggers manual review when org throughput >= 10 transfers in 60 minutes.",
      createdAt: daysAgo(20),
    },
    {
      id: "rule_sanctioned_watchlist",
      organizationId: DEMO_ORG_ID,
      name: "Watchlist & Unverified Counterparty Block",
      ruleType: "HIGH_RISK_COUNTERPARTY",
      thresholdValue: 0,
      corridorMatch: null,
      patternMatch: "offshore,shell,unverified,sanctioned,mixer",
      scoreWeight: 90,
      action: "BLOCK",
      enabled: true,
      description: "Automatically blocks counterparties matching sanctions or shell keywords.",
      createdAt: daysAgo(20),
    },
  ]);

  // Seed Webhook Endpoints before posting journal entries? Wait — skipRiskCheck=true doesn't emit webhooks during seed,
  // so we seed deliveries explicitly for crisp telemetry!
  const ep1Secret = "whsec_meridian_erp_8a3f92d1c74e6b10";
  const ep2Secret = "whsec_partner_bank_4e11d9c0a82f7b35";

  await db.insert(webhookEndpoints).values([
    {
      id: "ep_acme_erp",
      organizationId: DEMO_ORG_ID,
      url: "https://erp-webhooks.acmecloud.io/meridian/ledger",
      description: "Primary ERP & Treasury Sync Receiver",
      signingSecret: ep1Secret,
      eventsJson: JSON.stringify([
        "transfer.posted",
        "transfer.held",
        "transfer.reversed",
        "reconciliation.completed",
      ]),
      active: true,
      simulateFailureRate: 0,
      createdAt: daysAgo(24),
    },
    {
      id: "ep_partner_siem",
      organizationId: DEMO_ORG_ID,
      url: "https://siem-ingest.nordicbank.net/v2/events",
      description: "Compliance & AML SIEM Event Sink",
      signingSecret: ep2Secret,
      eventsJson: JSON.stringify(["transfer.held", "transfer.blocked", "transfer.posted"]),
      active: true,
      simulateFailureRate: 15,
      createdAt: daysAgo(20),
    },
  ]);

  // 1. Capitalization Entry ($2,500,000.00)
  await postJournalEntry(db, {
    organizationId: DEMO_ORG_ID,
    reference: "CAP-2026-0001",
    description: "Initial Series-B Treasury Capitalization",
    corridor: "INTERNAL_POOL",
    counterparty: "Meridian Holdings LLC",
    skipRiskCheck: true,
    createdAt: daysAgo(13, 4),
    legs: [
      { accountId: acctIds.treasury, direction: "DEBIT", amountCents: 250_000_000 },
      { accountId: acctIds.equity, direction: "CREDIT", amountCents: 250_000_000 },
    ],
    actor,
  });

  // 2-9. Settled multi-day collections, payouts, and reserve funding
  const settledFixtures = [
    {
      days: 11,
      ref: "TXN-2026-1001",
      desc: "Merchant batch collection — Stripe Connect US",
      corridor: "CARD_SETTLEMENT" as const,
      cp: "Apex Cloud Commerce",
      gross: 18_500_000, // $185k
      fee: 370_000,
    },
    {
      days: 9,
      ref: "TXN-2026-1002",
      desc: "Enterprise SaaS clearing settlement",
      corridor: "DOMESTIC_ACH" as const,
      cp: "Northstar Logistics Inc",
      gross: 14_200_000,
      fee: 284_000,
    },
    {
      days: 7,
      ref: "TXN-2026-1003",
      desc: "EU marketplace instant SEPA collection",
      corridor: "SEPA_INSTANT" as const,
      cp: "Kinetix Mobility GmbH",
      gross: 22_400_000,
      fee: 448_000,
    },
    {
      days: 5,
      ref: "TXN-2026-1004",
      desc: "B2B supplier batch settlement",
      corridor: "DOMESTIC_ACH" as const,
      cp: "Solstice Health Systems",
      gross: 9_800_000,
      fee: 196_000,
    },
    {
      days: 3,
      ref: "TXN-2026-1005",
      desc: "Marketplace card settlement & fee split",
      corridor: "CARD_SETTLEMENT" as const,
      cp: "Vanguard Retail Partners",
      gross: 16_000_000,
      fee: 320_000,
    },
    {
      days: 1,
      ref: "TXN-2026-1006",
      desc: "Same-day ACH receivable capture",
      corridor: "DOMESTIC_ACH" as const,
      cp: "Helios Robotics Corp",
      gross: 11_500_000,
      fee: 230_000,
    },
  ];

  const postedRefs: Array<{ id: string; ref: string; gross: number; cp: string }> = [];

  for (const item of settledFixtures) {
    const res = await postJournalEntry(db, {
      organizationId: DEMO_ORG_ID,
      reference: item.ref,
      description: item.desc,
      corridor: item.corridor,
      counterparty: item.cp,
      skipRiskCheck: true,
      createdAt: daysAgo(item.days, 2),
      legs: [
        { accountId: acctIds.clearing, direction: "DEBIT", amountCents: item.gross },
        { accountId: acctIds.payable, direction: "CREDIT", amountCents: item.gross - item.fee },
        { accountId: acctIds.revenue, direction: "CREDIT", amountCents: item.fee },
      ],
      actor,
    });
    postedRefs.push({ id: res.entry.id, ref: item.ref, gross: item.gross, cp: item.cp });
  }

  // Sweep liquidity from Clearing Pool -> Operating Treasury & fund Escrow Reserve
  await postJournalEntry(db, {
    organizationId: DEMO_ORG_ID,
    reference: "SWP-2026-2001",
    description: "End-of-day clearing pool sweep into Operating Treasury",
    corridor: "INTERNAL_POOL",
    counterparty: "Meridian Treasury Desk",
    skipRiskCheck: true,
    createdAt: daysAgo(4, 1),
    legs: [
      { accountId: acctIds.treasury, direction: "DEBIT", amountCents: 45_000_000 },
      { accountId: acctIds.clearing, direction: "CREDIT", amountCents: 45_000_000 },
    ],
    actor,
  });

  await postJournalEntry(db, {
    organizationId: DEMO_ORG_ID,
    reference: "RSV-2026-2002",
    description: "Allocate 5% rolling reserve to Merchant Escrow",
    corridor: "INTERNAL_POOL",
    counterparty: "Meridian Escrow Custody",
    skipRiskCheck: true,
    createdAt: daysAgo(3, 5),
    legs: [
      { accountId: acctIds.escrow, direction: "DEBIT", amountCents: 4_500_000 },
      { accountId: acctIds.treasury, direction: "CREDIT", amountCents: 4_500_000 },
    ],
    actor,
  });

  // Merchant Payouts (Debit Liability Payable, Credit Asset Treasury)
  await postJournalEntry(db, {
    organizationId: DEMO_ORG_ID,
    reference: "PAY-2026-3001",
    description: "Weekly merchant settlement payout — Apex Cloud Commerce",
    corridor: "DOMESTIC_ACH",
    counterparty: "Apex Cloud Commerce",
    skipRiskCheck: true,
    createdAt: daysAgo(2, 3),
    legs: [
      { accountId: acctIds.payable, direction: "DEBIT", amountCents: 12_000_000 },
      { accountId: acctIds.treasury, direction: "CREDIT", amountCents: 12_000_000 },
    ],
    actor,
  });

  // Network Fee Expense Booking
  await postJournalEntry(db, {
    organizationId: DEMO_ORG_ID,
    reference: "FEE-2026-4001",
    description: "Monthly Visa/Mastercard interchange & Fedwire settlement fee",
    corridor: "INTERNAL_POOL",
    counterparty: "Fedwire / Card Network",
    skipRiskCheck: true,
    createdAt: daysAgo(1, 6),
    legs: [
      { accountId: acctIds.expense, direction: "DEBIT", amountCents: 425_000 },
      { accountId: acctIds.treasury, direction: "CREDIT", amountCents: 425_000 },
    ],
    actor,
  });

  // Erroneous payout that was reversed (demonstrates reversal lineage!)
  const errPayout = await postJournalEntry(db, {
    organizationId: DEMO_ORG_ID,
    reference: "PAY-2026-3002",
    description: "Duplicate payout attempt — Northstar Logistics",
    corridor: "DOMESTIC_ACH",
    counterparty: "Northstar Logistics Inc",
    skipRiskCheck: true,
    createdAt: daysAgo(2, 1),
    legs: [
      { accountId: acctIds.payable, direction: "DEBIT", amountCents: 1_500_000 },
      { accountId: acctIds.treasury, direction: "CREDIT", amountCents: 1_500_000 },
    ],
    actor,
  });

  await reverseJournalEntry(db, {
    organizationId: DEMO_ORG_ID,
    entryId: errPayout.entry.id,
    reason: "Duplicate disbursement detected during pre-settlement check",
    actor,
  });

  // 2 Active PENDING_REVIEW Transfers (evaluated by real Risk Engine!)
  await postJournalEntry(db, {
    organizationId: DEMO_ORG_ID,
    reference: "PAY-2026-9001",
    description: "High-value cross-border settlement wire to Zurich custody",
    corridor: "WIRE_SWIFT",
    counterparty: "Helvetia Trade Finance AG",
    skipRiskCheck: false,
    createdAt: daysAgo(0, 3),
    legs: [
      { accountId: acctIds.payable, direction: "DEBIT", amountCents: 4_850_000 }, // $48,500
      { accountId: acctIds.treasury, direction: "CREDIT", amountCents: 4_850_000 },
    ],
    actor,
  });

  await postJournalEntry(db, {
    organizationId: DEMO_ORG_ID,
    reference: "PAY-2026-9002",
    description: "Near-threshold disbursement pending AML structuring check",
    corridor: "DOMESTIC_ACH",
    counterparty: "Atlas Freight Brokerage",
    skipRiskCheck: false,
    createdAt: daysAgo(0, 1),
    legs: [
      { accountId: acctIds.payable, direction: "DEBIT", amountCents: 985_000 }, // $9,850
      { accountId: acctIds.treasury, direction: "CREDIT", amountCents: 985_000 },
    ],
    actor,
  });

  // Seed historical webhook deliveries (clear out any created by the 2 held transfers above if needed, or add clean realistic ones)
  const existingDeliveries = await db
    .select({ id: webhookDeliveries.id })
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.organizationId, DEMO_ORG_ID));

  if (existingDeliveries.length < 5) {
    const sampleEvents = [
      {
        id: "whd_seed_1",
        epId: "ep_acme_erp",
        secret: ep1Secret,
        eventType: "transfer.posted",
        status: "DELIVERED" as const,
        httpStatus: 200,
        attemptCount: 1,
        latencyMs: 31,
        hoursAgo: 18,
        data: { reference: "TXN-2026-1005", totalCents: 16_000_000, currency: "USD" },
      },
      {
        id: "whd_seed_2",
        epId: "ep_acme_erp",
        secret: ep1Secret,
        eventType: "transfer.posted",
        status: "DELIVERED" as const,
        httpStatus: 200,
        attemptCount: 1,
        latencyMs: 28,
        hoursAgo: 12,
        data: { reference: "PAY-2026-3001", totalCents: 12_000_000, currency: "USD" },
      },
      {
        id: "whd_seed_3",
        epId: "ep_partner_siem",
        secret: ep2Secret,
        eventType: "transfer.reversed",
        status: "RETRYING" as const,
        httpStatus: 503,
        attemptCount: 2,
        latencyMs: 1920,
        hoursAgo: 4,
        data: { reference: "REV-PAY-2026-3002", totalCents: 1_500_000, reason: "Duplicate" },
      },
    ];

    for (const s of sampleEvents) {
      const createdAt = daysAgo(0, s.hoursAgo);
      const ts = Math.floor(new Date(createdAt).getTime() / 1000);
      const payloadJson = JSON.stringify({
        id: newId("evt"),
        type: s.eventType,
        createdAt,
        organizationId: DEMO_ORG_ID,
        data: s.data,
      });
      await db.insert(webhookDeliveries).values({
        id: s.id,
        organizationId: DEMO_ORG_ID,
        endpointId: s.epId,
        eventType: s.eventType,
        payloadJson,
        signatureHeader: signWebhookPayload(s.secret, ts, payloadJson),
        status: s.status,
        httpStatus: s.httpStatus,
        attemptCount: s.attemptCount,
        maxAttempts: 5,
        latencyMs: s.latencyMs,
        responseBody:
          s.httpStatus === 200
            ? '{"received":true}'
            : '{"error":"upstream_timeout_503"}',
        nextRetryAt:
          s.status === "RETRYING"
            ? new Date(Date.now() + 45_000).toISOString()
            : null,
        deliveredAt: s.status === "DELIVERED" ? createdAt : null,
        createdAt,
      });
    }
  }

  // Seed initial Reconciliation Batch with actionable items
  const batchId = "rec_seed_jpm_dec";
  await db.insert(reconciliationBatches).values({
    id: batchId,
    organizationId: DEMO_ORG_ID,
    filename: "jpm_settlement_stmt_2026_12_08.csv",
    totalRows: 4,
    exactMatches: 2,
    feeVariances: 1,
    unmatchedCount: 1,
    totalBankCents: 53_196_500,
    totalVarianceCents: 1_246_500,
    status: "IN_REVIEW",
    uploadedByUserId: actor.id,
    createdAt: daysAgo(0, 5),
  });

  await db.insert(reconciliationItems).values([
    {
      id: "ri_seed_1",
      batchId,
      externalRef: "TXN-2026-1001",
      counterparty: "Apex Cloud Commerce",
      bankAmountCents: 18_500_000,
      bankFeeCents: 0,
      settledAt: daysAgo(11).slice(0, 10),
      matchStatus: "EXACT_MATCH",
      matchedJournalEntryId: postedRefs[0].id,
      ledgerAmountCents: 18_500_000,
      varianceCents: 0,
      adjustmentJournalId: null,
      createdAt: daysAgo(0, 5),
    },
    {
      id: "ri_seed_2",
      batchId,
      externalRef: "TXN-2026-1003",
      counterparty: "Kinetix Mobility GmbH",
      bankAmountCents: 22_400_000,
      bankFeeCents: 0,
      settledAt: daysAgo(7).slice(0, 10),
      matchStatus: "EXACT_MATCH",
      matchedJournalEntryId: postedRefs[2].id,
      ledgerAmountCents: 22_400_000,
      varianceCents: 0,
      adjustmentJournalId: null,
      createdAt: daysAgo(0, 5),
    },
    {
      id: "ri_seed_3",
      batchId,
      externalRef: "TXN-2026-1006",
      counterparty: "Helios Robotics Corp",
      bankAmountCents: 11_482_500,
      bankFeeCents: 17_500,
      settledAt: daysAgo(1).slice(0, 10),
      matchStatus: "FEE_VARIANCE",
      matchedJournalEntryId: postedRefs[5].id,
      ledgerAmountCents: 11_500_000,
      varianceCents: 17_500,
      adjustmentJournalId: null,
      createdAt: daysAgo(0, 5),
    },
    {
      id: "ri_seed_4",
      batchId,
      externalRef: "WIRE-IN-99421",
      counterparty: "Vertex Photonics Ltd",
      bankAmountCents: 1_229_000,
      bankFeeCents: 0,
      settledAt: daysAgo(0).slice(0, 10),
      matchStatus: "UNMATCHED_EXTERNAL",
      matchedJournalEntryId: null,
      ledgerAmountCents: null,
      varianceCents: 1_229_000,
      adjustmentJournalId: null,
      createdAt: daysAgo(0, 5),
    },
  ]);

  await appendAuditLog(db, {
    organizationId: DEMO_ORG_ID,
    actorId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: "reconciliation.batch_uploaded",
    resourceType: "reconciliation_batch",
    resourceId: batchId,
    metadata: {
      filename: "jpm_settlement_stmt_2026_12_08.csv",
      totalRows: 4,
      exactMatches: 2,
      feeVariances: 1,
      unmatchedCount: 1,
    },
    createdAt: daysAgo(0, 5),
  });
}

const globalForSeed = globalThis as unknown as {
  __meridianInitPromise?: Promise<void>;
};

export async function ensureDatabaseReady(
  customDb?: AppDatabase,
  customClient?: Client,
): Promise<AppDatabase> {
  if (customDb && customClient) {
    await applySchema(customClient);
    await seedDatabase(customDb);
    return customDb;
  }

  const db = getDb();
  const client = getClient();

  if (!globalForSeed.__meridianInitPromise) {
    globalForSeed.__meridianInitPromise = (async () => {
      await applySchema(client);
      await seedDatabase(db);
    })().catch((err) => {
      globalForSeed.__meridianInitPromise = undefined;
      throw err;
    });
  }

  await globalForSeed.__meridianInitPromise;
  return db;
}

// Allow running directly via `npm run db:seed`
if (typeof require !== "undefined" && require.main === module) {
  ensureDatabaseReady()
    .then(() => {
      console.log("MeridianLedger database schema applied and seeded successfully.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("Database seed failed:", err);
      process.exit(1);
    });
}
