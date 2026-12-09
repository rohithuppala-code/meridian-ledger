import { desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { apiKeys, users } from "@/db/schema";
import { ensureDatabaseReady } from "@/db/seed";
import { ROLE_PERMISSIONS } from "@/lib/auth";
import { generateApiKeySecret, newId } from "@/lib/crypto";
import { handleApiError, requireAuth } from "@/lib/server-auth";
import { appendAuditLog } from "@/services/audit";

export const dynamic = "force-dynamic";

const createKeySchema = z.object({
  name: z.string().min(2).max(80),
  scopes: z.array(z.string().min(1)).min(1),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "audit:read");
    const db = await ensureDatabaseReady();

    const [keys, team] = await Promise.all([
      db
        .select({
          id: apiKeys.id,
          name: apiKeys.name,
          keyPrefix: apiKeys.keyPrefix,
          lastFour: apiKeys.lastFour,
          scopesJson: apiKeys.scopesJson,
          lastUsedAt: apiKeys.lastUsedAt,
          revokedAt: apiKeys.revokedAt,
          createdAt: apiKeys.createdAt,
        })
        .from(apiKeys)
        .where(eq(apiKeys.organizationId, auth.organizationId))
        .orderBy(desc(apiKeys.createdAt)),
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          avatarInitials: users.avatarInitials,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.organizationId, auth.organizationId)),
    ]);

    return NextResponse.json({
      keys: keys.map((k) => ({ ...k, scopes: JSON.parse(k.scopesJson) as string[] })),
      team,
      rolePermissions: ROLE_PERMISSIONS,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, "security:manage");
    const body = createKeySchema.parse(await request.json());
    const db = await ensureDatabaseReady();

    const { rawKey, keyPrefix, lastFour, keyHash } = generateApiKeySecret();
    const id = newId("key");
    const createdAt = new Date().toISOString();

    await db.insert(apiKeys).values({
      id,
      organizationId: auth.organizationId,
      name: body.name,
      keyPrefix,
      lastFour,
      keyHash,
      scopesJson: JSON.stringify(body.scopes),
      createdByUserId: auth.userId,
      lastUsedAt: null,
      revokedAt: null,
      createdAt,
    });

    await appendAuditLog(db, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      action: "api_key.created",
      resourceType: "api_key",
      resourceId: id,
      metadata: { name: body.name, scopes: body.scopes, keyPrefix },
      createdAt,
    });

    return NextResponse.json(
      {
        key: {
          id,
          name: body.name,
          keyPrefix,
          lastFour,
          scopes: body.scopes,
          createdAt,
          revokedAt: null,
        },
        rawKey,
      },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
