import { PrismaClient } from "@prisma/client";

/**
 * Singleton PrismaClient per process (survives hot-reload in dev).
 * connection_limit is configured in DATABASE_URL — 5 connections are sufficient for a 1–2 GB RAM VPS.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

// Store on globalThis in production too so Next.js route bundles share one connection pool.
globalForPrisma.prisma = prisma;
