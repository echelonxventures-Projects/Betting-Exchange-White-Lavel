import { PrismaClient } from "@prisma/client";

export type Db = PrismaClient;

let client: PrismaClient | null = null;

export function connect(databaseUrl: string): PrismaClient {
  if (!client) {
    client = new PrismaClient({
      datasources: { db: { url: databaseUrl } },
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return client;
}

export async function disconnect(): Promise<void> {
  if (client) {
    await client.$disconnect();
    client = null;
  }
}

export { PrismaClient };