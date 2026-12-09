import { integer, sqliteTable, text, uniqueIndex, index } from "drizzle-orm/sqlite-core";

export const organizations = sqliteTable("organizations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  environment: text("environment", { enum: ["SANDBOX", "PRODUCTION"] })
    .notNull()
    .default("PRODUCTION"),
  baseCurrency: text("base_currency").notNull().default("USD"),
  createdAt: text("created_at").notNull(),
});

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role", {
    enum: ["OWNER", "FINANCE_ADMIN", "RISK_ANALYST", "AUDITOR"],
  }).notNull(),
  passwordHash: text("password_hash").notNull(),
  avatarInitials: text("avatar_initials").notNull(),
  createdAt: text("created_at").notNull(),
});

export const apiKeys = sqliteTable("api_keys", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  lastFour: text("last_four").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  scopesJson: text("scopes_json").notNull(),
  createdByUserId: text("created_by_user_id")
    .notNull()
    .references(() => users.id),
  lastUsedAt: text("last_used_at"),
  revokedAt: text("revoked_at"),
  createdAt: text("created_at").notNull(),
});

export const ledgerAccounts = sqliteTable(
  "ledger_accounts",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    category: text("category", {
      enum: ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"],
    }).notNull(),
    normalBalance: text("normal_balance", { enum: ["DEBIT", "CREDIT"] }).notNull(),
    currency: text("currency").notNull().default("USD"),
    allowNegative: integer("allow_negative", { mode: "boolean" }).notNull().default(false),
    availableCents: integer("available_cents").notNull().default(0),
    pendingCents: integer("pending_cents").notNull().default(0),
    description: text("description").notNull().default(""),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("ledger_accounts_org_code_idx").on(table.organizationId, table.code),
  ],
);

export const journalEntries = sqliteTable(
  "journal_entries",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    reference: text("reference").notNull(),
    idempotencyKey: text("idempotency_key"),
    payloadHash: text("payload_hash"),
    description: text("description").notNull(),
    status: text("status", {
      enum: ["POSTED", "PENDING_REVIEW", "REVERSED", "REJECTED"],
    }).notNull(),
    currency: text("currency").notNull().default("USD"),
    totalCents: integer("total_cents").notNull(),
    corridor: text("corridor", {
      enum: ["DOMESTIC_ACH", "WIRE_SWIFT", "SEPA_INSTANT", "INTERNAL_POOL", "CARD_SETTLEMENT"],
    })
      .notNull()
      .default("DOMESTIC_ACH"),
    counterparty: text("counterparty").notNull().default(""),
    riskScore: integer("risk_score").notNull().default(0),
    riskDecision: text("risk_decision", { enum: ["ALLOW", "HOLD", "BLOCK"] })
      .notNull()
      .default("ALLOW"),
    riskFactorsJson: text("risk_factors_json").notNull().default("[]"),
    reversedEntryId: text("reversed_entry_id"),
    createdByUserId: text("created_by_user_id"),
    reviewedByUserId: text("reviewed_by_user_id"),
    reviewedAt: text("reviewed_at"),
    postedAt: text("posted_at"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("journal_entries_org_created_idx").on(table.organizationId, table.createdAt),
    index("journal_entries_org_status_idx").on(table.organizationId, table.status),
  ],
);

export const journalLegs = sqliteTable(
  "journal_legs",
  {
    id: text("id").primaryKey(),
    journalEntryId: text("journal_entry_id")
      .notNull()
      .references(() => journalEntries.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => ledgerAccounts.id),
    direction: text("direction", { enum: ["DEBIT", "CREDIT"] }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    balanceAfterCents: integer("balance_after_cents").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("journal_legs_entry_idx").on(table.journalEntryId),
    index("journal_legs_account_idx").on(table.accountId),
  ],
);

export const idempotencyRecords = sqliteTable(
  "idempotency_records",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    responseStatus: integer("response_status").notNull(),
    responseBodyJson: text("response_body_json").notNull(),
    journalEntryId: text("journal_entry_id"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("idempotency_org_key_idx").on(table.organizationId, table.idempotencyKey),
  ],
);

export const riskRules = sqliteTable("risk_rules", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  ruleType: text("rule_type", {
    enum: [
      "AMOUNT_THRESHOLD",
      "VELOCITY_WINDOW",
      "CORRIDOR_RESTRICTION",
      "STRUCTURING_PATTERN",
      "HIGH_RISK_COUNTERPARTY",
    ],
  }).notNull(),
  thresholdValue: integer("threshold_value").notNull().default(0),
  corridorMatch: text("corridor_match"),
  patternMatch: text("pattern_match"),
  scoreWeight: integer("score_weight").notNull().default(25),
  action: text("action", { enum: ["HOLD", "BLOCK"] }).notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  description: text("description").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const webhookEndpoints = sqliteTable("webhook_endpoints", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  description: text("description").notNull(),
  signingSecret: text("signing_secret").notNull(),
  eventsJson: text("events_json").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  simulateFailureRate: integer("simulate_failure_rate").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const webhookDeliveries = sqliteTable(
  "webhook_deliveries",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    endpointId: text("endpoint_id")
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    payloadJson: text("payload_json").notNull(),
    signatureHeader: text("signature_header").notNull(),
    status: text("status", {
      enum: ["DELIVERED", "RETRYING", "FAILED", "DEAD_LETTER"],
    }).notNull(),
    httpStatus: integer("http_status").notNull().default(200),
    attemptCount: integer("attempt_count").notNull().default(1),
    maxAttempts: integer("max_attempts").notNull().default(5),
    latencyMs: integer("latency_ms").notNull().default(42),
    responseBody: text("response_body").notNull().default('{"received":true}'),
    nextRetryAt: text("next_retry_at"),
    deliveredAt: text("delivered_at"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("webhook_deliveries_org_created_idx").on(table.organizationId, table.createdAt),
  ],
);

export const reconciliationBatches = sqliteTable("reconciliation_batches", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  totalRows: integer("total_rows").notNull(),
  exactMatches: integer("exact_matches").notNull(),
  feeVariances: integer("fee_variances").notNull(),
  unmatchedCount: integer("unmatched_count").notNull(),
  totalBankCents: integer("total_bank_cents").notNull(),
  totalVarianceCents: integer("total_variance_cents").notNull(),
  status: text("status", { enum: ["IN_REVIEW", "RECONCILED"] }).notNull(),
  uploadedByUserId: text("uploaded_by_user_id"),
  createdAt: text("created_at").notNull(),
});

export const reconciliationItems = sqliteTable("reconciliation_items", {
  id: text("id").primaryKey(),
  batchId: text("batch_id")
    .notNull()
    .references(() => reconciliationBatches.id, { onDelete: "cascade" }),
  externalRef: text("external_ref").notNull(),
  counterparty: text("counterparty").notNull(),
  bankAmountCents: integer("bank_amount_cents").notNull(),
  bankFeeCents: integer("bank_fee_cents").notNull(),
  settledAt: text("settled_at").notNull(),
  matchStatus: text("match_status", {
    enum: ["EXACT_MATCH", "FEE_VARIANCE", "UNMATCHED_EXTERNAL", "ADJUSTED"],
  }).notNull(),
  matchedJournalEntryId: text("matched_journal_entry_id"),
  ledgerAmountCents: integer("ledger_amount_cents"),
  varianceCents: integer("variance_cents").notNull().default(0),
  adjustmentJournalId: text("adjustment_journal_id"),
  createdAt: text("created_at").notNull(),
});

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    id: text("id").notNull().unique(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    actorId: text("actor_id").notNull(),
    actorEmail: text("actor_email").notNull(),
    actorRole: text("actor_role").notNull(),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id").notNull(),
    metadataJson: text("metadata_json").notNull(),
    prevHash: text("prev_hash").notNull(),
    entryHash: text("entry_hash").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("audit_logs_org_seq_idx").on(table.organizationId, table.seq)],
);
