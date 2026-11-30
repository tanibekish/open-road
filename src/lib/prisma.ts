import { PrismaClient } from "@prisma/client";

/**
 * Единственный экземпляр PrismaClient на процесс (в dev переживает hot-reload).
 * connection_limit задаётся в DATABASE_URL — для VPS на 1–2 ГБ достаточно 5 соединений.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

// Храним на globalThis и в production: route-бандлы Next.js гарантированно делят один пул соединений.
globalForPrisma.prisma = prisma;
