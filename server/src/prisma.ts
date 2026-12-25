import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

export function createPrismaClient(connectionString?: string, maxConnections?: number): PrismaClient {
  if (!connectionString?.trim()) {
    throw new Error('DATABASE_URL 未配置');
  }

  const adapter = new PrismaPg({ connectionString, max: maxConnections });
  return new PrismaClient({ adapter });
}
