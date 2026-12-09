import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDatabase } from "@/db/client";
import { apiKeys, ledgerAccounts } from "@/db/schema";
import { DEMO_ORG_ID, ensureDatabaseReady } from "@/db/seed";
import { ALL_PERMISSIONS, hasPermission, signSessionToken, verifySessionToken } from "@/lib/auth";
import { generateApiKeySecret, newId, sha256Hex } from "@/lib/crypto";
import { postJournalEntry } from "@/services/ledger";

describe("RBAC Matrix, JWT Sessions & API Key Vault", () => {
  it("enforces strict role permission boundaries across all 4 roles", () => {
    // OWNER has every permission
    for (const perm of ALL_PERMISSIONS) {
      expect(hasPermission("OWNER", perm)).toBe(true);
    }

    // AUDITOR is strictly read-only
    expect(hasPermission("AUDITOR", "ledger:read")).toBe(true);
    expect(hasPermission("AUDITOR", "audit:read")).toBe(true);
    expect(hasPermission("AUDITOR", "ledger:write")).toBe(false);
    expect(hasPermission("AUDITOR", "risk:review")).toBe(false);
    expect(hasPermission("AUDITOR", "webhooks:manage")).toBe(false);
    expect(hasPermission("AUDITOR", "security:manage")).toBe(false);

    // RISK_ANALYST can review risk & manage rules, cannot move money
    expect(hasPermission("RISK_ANALYST", "risk:review")).toBe(true);
    expect(hasPermission("RISK_ANALYST", "risk:rules")).toBe(true);
    expect(hasPermission("RISK_ANALYST", "ledger:write")).toBe(false);

    // FINANCE_ADMIN can post transfers & reconcile, cannot review risk holds
    expect(hasPermission("FINANCE_ADMIN", "ledger:write")).toBe(true);
    expect(hasPermission("FINANCE_ADMIN", "reconciliation:write")).toBe(true);
    expect(hasPermission("FINANCE_ADMIN", "risk:review")).toBe(false);
    expect(hasPermission("FINANCE_ADMIN", "security:manage")).toBe(false);
  });

  it("signs and verifies HS256 JWT session tokens cleanly", async () => {
    const token = await signSessionToken({
      userId: "usr_owner_aarav",
      organizationId: DEMO_ORG_ID,
      email: "owner@meridianledger.dev",
      name: "Aarav Mehta",
      role: "OWNER",
    });

    const verified = await verifySessionToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.role).toBe("OWNER");
    expect(verified?.organizationId).toBe(DEMO_ORG_ID);

    const tampered = await verifySessionToken(`${token.slice(0, -4)}xxxx`);
    expect(tampered).toBeNull();
  });

  it("generates scoped API keys hashed with SHA-256 and supports multi-leg split transfers", async () => {
    const { db, client } = createDatabase("file::memory:");
    await ensureDatabaseReady(db, client);

    const generated = generateApiKeySecret();
    expect(generated.rawKey.startsWith("ml_live_")).toBe(true);
    expect(generated.keyHash).toBe(sha256Hex(generated.rawKey));

    await db.insert(apiKeys).values({
      id: newId("key"),
      organizationId: DEMO_ORG_ID,
      name: "Automated Billing Worker",
      keyPrefix: generated.keyPrefix,
      lastFour: generated.lastFour,
      keyHash: generated.keyHash,
      scopesJson: JSON.stringify(["ledger:read", "ledger:write"]),
      createdByUserId: "usr_owner_aarav",
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date().toISOString(),
    });

    const stored = await db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.keyHash, generated.keyHash));
    expect(stored).toHaveLength(1);

    // Post 3-leg split entry (gross collection -> payable + fee revenue)
    const [beforeRev] = await db
      .select()
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.id, "acct_4010_revenue"));

    const split = await postJournalEntry(db, {
      organizationId: DEMO_ORG_ID,
      description: "3-Leg Marketplace Fee Split",
      corridor: "CARD_SETTLEMENT",
      counterparty: "Nova SaaS Platforms",
      legs: [
        { accountId: "acct_1020_clearing", direction: "DEBIT", amountCents: 1_000_000 },
        { accountId: "acct_2010_payable", direction: "CREDIT", amountCents: 980_000 },
        { accountId: "acct_4010_revenue", direction: "CREDIT", amountCents: 20_000 },
      ],
      actor: {
        id: "usr_owner_aarav",
        email: "owner@meridianledger.dev",
        role: "OWNER",
      },
    });

    expect(split.entry.status).toBe("POSTED");
    const [afterRev] = await db
      .select()
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.id, "acct_4010_revenue"));
    expect(afterRev.availableCents).toBe(beforeRev.availableCents + 20_000);
  });
});
