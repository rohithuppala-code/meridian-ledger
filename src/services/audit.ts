import { asc, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db/client";
import { auditLogs } from "@/db/schema";
import { AUDIT_GENESIS_HASH, canonicalJson, computeAuditEntryHash, newId } from "@/lib/crypto";

export type DbExecutor =
  | AppDatabase
  | Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

export interface AppendAuditInput {
  organizationId: string;
  actorId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
}

export async function appendAuditLog(executor: DbExecutor, input: AppendAuditInput) {
  const latest = await executor
    .select({ entryHash: auditLogs.entryHash })
    .from(auditLogs)
    .where(eq(auditLogs.organizationId, input.organizationId))
    .orderBy(desc(auditLogs.seq))
    .limit(1);

  const prevHash = latest[0]?.entryHash ?? AUDIT_GENESIS_HASH;
  const createdAt = input.createdAt ?? new Date().toISOString();
  const metadataJson = canonicalJson(input.metadata ?? {});
  const entryHash = computeAuditEntryHash({
    prevHash,
    organizationId: input.organizationId,
    actorId: input.actorId,
    actorRole: input.actorRole,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    metadataJson,
    createdAt,
  });

  const id = newId("aud");
  await executor.insert(auditLogs).values({
    id,
    organizationId: input.organizationId,
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    actorRole: input.actorRole,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    metadataJson,
    prevHash,
    entryHash,
    createdAt,
  });

  return { id, prevHash, entryHash, createdAt };
}

export interface AuditChainVerificationResult {
  valid: boolean;
  checkedCount: number;
  brokenAtSeq: number | null;
  brokenReason: string | null;
  headHash: string | null;
}

export async function verifyAuditChain(
  db: AppDatabase,
  organizationId: string,
): Promise<AuditChainVerificationResult> {
  const rows = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.organizationId, organizationId))
    .orderBy(asc(auditLogs.seq));

  let expectedPrevHash = AUDIT_GENESIS_HASH;

  for (const row of rows) {
    if (row.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        checkedCount: rows.length,
        brokenAtSeq: row.seq,
        brokenReason: `Previous hash mismatch at sequence #${row.seq}`,
        headHash: row.entryHash,
      };
    }

    const recomputed = computeAuditEntryHash({
      prevHash: row.prevHash,
      organizationId: row.organizationId,
      actorId: row.actorId,
      actorRole: row.actorRole,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      metadataJson: row.metadataJson,
      createdAt: row.createdAt,
    });

    if (recomputed !== row.entryHash) {
      return {
        valid: false,
        checkedCount: rows.length,
        brokenAtSeq: row.seq,
        brokenReason: `Payload digest mismatch at sequence #${row.seq} (${row.action})`,
        headHash: row.entryHash,
      };
    }

    expectedPrevHash = row.entryHash;
  }

  return {
    valid: true,
    checkedCount: rows.length,
    brokenAtSeq: null,
    brokenReason: null,
    headHash: rows.at(-1)?.entryHash ?? null,
  };
}
