import crypto from "node:crypto";

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString("hex")}`;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record).sort();
  const parts = sortedKeys
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${parts.join(",")}}`;
}

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

export interface AuditHashInput {
  prevHash: string;
  organizationId: string;
  actorId: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadataJson: string;
  createdAt: string;
}

export const AUDIT_GENESIS_HASH = "0".repeat(64);

export function computeAuditEntryHash(input: AuditHashInput): string {
  const payload = [
    input.prevHash,
    input.organizationId,
    input.actorId,
    input.actorRole,
    input.action,
    input.resourceType,
    input.resourceId,
    input.metadataJson,
    input.createdAt,
  ].join("|");
  return sha256Hex(payload);
}

export function signWebhookPayload(
  secret: string,
  timestampSec: number,
  payloadJson: string,
): string {
  const signedContent = `${timestampSec}.${payloadJson}`;
  const hmac = crypto.createHmac("sha256", secret).update(signedContent, "utf8").digest("hex");
  return `t=${timestampSec},v1=${hmac}`;
}

export function verifyWebhookSignature(
  secret: string,
  signatureHeader: string,
  payloadJson: string,
): { valid: boolean; timestampSec: number | null; expectedHeader: string | null } {
  const segments = signatureHeader.split(",").map((s) => s.trim());
  const tPart = segments.find((s) => s.startsWith("t="));
  const v1Part = segments.find((s) => s.startsWith("v1="));
  if (!tPart || !v1Part) {
    return { valid: false, timestampSec: null, expectedHeader: null };
  }

  const timestampSec = Number(tPart.slice(2));
  const providedSig = v1Part.slice(3);
  if (!Number.isFinite(timestampSec) || !/^[a-f0-9]+$/i.test(providedSig)) {
    return { valid: false, timestampSec: null, expectedHeader: null };
  }

  const expectedHeader = signWebhookPayload(secret, timestampSec, payloadJson);
  const expectedSig = expectedHeader.split("v1=")[1];
  const providedBuf = Buffer.from(providedSig, "hex");
  const expectedBuf = Buffer.from(expectedSig, "hex");

  const valid =
    providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf);
  return { valid, timestampSec, expectedHeader };
}

export function generateApiKeySecret(): {
  rawKey: string;
  keyPrefix: string;
  lastFour: string;
  keyHash: string;
} {
  const randomPart = crypto.randomBytes(18).toString("hex");
  const rawKey = `ml_live_${randomPart}`;
  return {
    rawKey,
    keyPrefix: rawKey.slice(0, 12),
    lastFour: rawKey.slice(-4),
    keyHash: sha256Hex(rawKey),
  };
}
