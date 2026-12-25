import { Prisma, type PrismaClient } from '@prisma/client';
import type { PageInput, QuizStore } from './store';

const userDetails = {
  licenseCodes: true,
  _count: { select: { practiceRecords: true } }
} as const;

export function createPrismaStore(prisma: PrismaClient): QuizStore {
  return {
    upsertUser: (input) => prisma.user.upsert({
      where: { phone: input.phone },
      create: input,
      update: input
    }),
    findUserByPhone: (phone) => prisma.user.findUnique({ where: { phone } }),
    findLicenseByCode: (code) => prisma.licenseCode.findUnique({ where: { code }, include: { user: true } }),
    findLicenseById: (id) => prisma.licenseCode.findUnique({ where: { id }, include: { user: true } }),
    listLicensesByUser: (userId) => prisma.licenseCode.findMany({
      where: { userId },
      include: { user: true },
      orderBy: { updatedAt: 'desc' }
    }),
    activateLicense: (id, userId, now, yearExpiresAt) => prisma.$transaction(async (tx) => {
      // 在同一次写入中检查归属与有效性，并保留首次激活时间和有效期。
      const updated = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "LicenseCode"
        SET "userId" = ${userId},
            "isUsed" = TRUE,
            "activatedAt" = COALESCE("activatedAt", ${now}),
            "expiresAt" = CASE
              WHEN "type" = 'UNLIMITED_1Y' THEN COALESCE("expiresAt", ${yearExpiresAt})
              ELSE "expiresAt"
            END,
            "updatedAt" = ${now}
        WHERE "id" = ${id}
          AND ("userId" IS NULL OR "userId" = ${userId})
          AND ("expiresAt" IS NULL OR "expiresAt" >= ${now})
          AND "remaining" > 0
        RETURNING "id"
      `;
      return updated.length
        ? tx.licenseCode.findUnique({ where: { id }, include: { user: true } })
        : null;
    }),
    consumePractice: (id, userId, now) => prisma.$transaction(async (tx) => {
      const result = await tx.licenseCode.updateMany({
        where: {
          id,
          userId,
          type: 'PAID_5',
          remaining: { gt: 0 },
          OR: [{ expiresAt: null }, { expiresAt: { gte: now } }]
        },
        data: { remaining: { decrement: 1 } }
      });
      return result.count
        ? tx.licenseCode.findUnique({ where: { id }, include: { user: true } })
        : null;
    }),
    createPractice: ({ resultSummary, ...input }) => prisma.practiceRecord.create({
      data: {
        ...input,
        resultSummary: resultSummary == null ? undefined : resultSummary as Prisma.InputJsonValue
      }
    }),
    async createLicenses(inputs) {
      const codes = await prisma.licenseCode.createManyAndReturn({ data: inputs });
      const order = new Map(inputs.map(({ code }, index) => [code, index]));
      return codes.sort((first, second) => (order.get(first.code) ?? 0) - (order.get(second.code) ?? 0));
    },
    async listLicenses(page: PageInput) {
      const [data, totalItems] = await Promise.all([
        prisma.licenseCode.findMany({ ...page, orderBy: { createdAt: 'desc' }, include: { user: true } }),
        prisma.licenseCode.count()
      ]);
      return { data, totalItems };
    },
    async listUsers(page: PageInput) {
      const [data, totalItems] = await Promise.all([
        prisma.user.findMany({ ...page, orderBy: { createdAt: 'desc' }, include: userDetails }),
        prisma.user.count()
      ]);
      return { data, totalItems };
    },
    async updateUserExpert(id, isExpert) {
      try {
        return await prisma.user.update({ where: { id }, data: { isExpert }, include: userDetails });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') return null;
        throw error;
      }
    },
    async listPracticeRecords(page: PageInput) {
      const [data, totalItems] = await Promise.all([
        prisma.practiceRecord.findMany({ ...page, orderBy: { createdAt: 'desc' }, include: { user: true } }),
        prisma.practiceRecord.count()
      ]);
      return { data, totalItems };
    }
  };
}
