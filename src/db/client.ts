import fs from "node:fs";
import path from "node:path";
import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

export type AppDatabase = LibSQLDatabase<typeof schema>;

function ensureSqliteDirectory(url: string): void {
  if (!url.startsWith("file:") || url === "file::memory:") {
    return;
  }
  const filePath = url.slice("file:".length);
  const resolved = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(/*turbopackIgnore: true*/ process.cwd(), filePath);
  const dir = path.dirname(resolved);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function createDatabase(databaseUrl?: string): { db: AppDatabase; client: Client } {
  const url = databaseUrl ?? process.env.DATABASE_URL ?? "file:./data/meridian.db";
  ensureSqliteDirectory(url);
  const client = createClient({ url });
  const db = drizzle(client, { schema });
  return { db, client };
}

const globalForDb = globalThis as unknown as {
  __meridianDb?: AppDatabase;
  __meridianClient?: Client;
};

export function getDb(): AppDatabase {
  if (!globalForDb.__meridianDb) {
    const { db, client } = createDatabase();
    globalForDb.__meridianDb = db;
    globalForDb.__meridianClient = client;
  }
  return globalForDb.__meridianDb;
}

export function getClient(): Client {
  if (!globalForDb.__meridianClient) {
    getDb();
  }
  return globalForDb.__meridianClient!;
}
