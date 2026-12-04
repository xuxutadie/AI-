import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { Prisma, LicenseType, PracticeTrack, StudentGroup } from '@prisma/client';
import { prisma } from './prisma';
import {
  activateSchema,
  adminLoginSchema,
  createLicenseSchema,
  practiceRecordSchema,
  refreshAuthSchema,
  registerSchema,
  startPracticeSchema,
  updateUserExpertSchema
} from './schemas';

const app = express();
const port = Number(process.env.PORT || process.env.SERVER_PORT || 3001);
const adminPassword = process.env.ADMIN_PASSWORD;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDistDir = path.resolve(__dirname, '../../dist');

app.use(cors());
app.use(express.json({ limit: '2mb' }));

type AuthType = 'PAID_5' | 'UNLIMITED_1Y' | 'UNLIMITED' | 'ADMIN' | 'PK_SPECIAL';

function sendError(res: Response, status: number, code: string, message: string, details?: unknown) {
  return res.status(status).json({ error: { code, message, details } });
}

function normalizeCode(code: string) {
  return code.trim().toUpperCase();
}

function getDefaultRemaining(type: LicenseType) {
  if (type === 'PAID_5') return 5;
  return 999;
}

function mapTrack(track: 'track1' | 'track2' | 'track3' | 'pk'): PracticeTrack {
  const map = {
    track1: PracticeTrack.TRACK1,
    track2: PracticeTrack.TRACK2,
    track3: PracticeTrack.TRACK3,
    pk: PracticeTrack.PK
  } as const;
  return map[track];
}

function mapGroup(group: 'primary' | 'junior'): StudentGroup {
  return group === 'primary' ? StudentGroup.PRIMARY : StudentGroup.JUNIOR;
}

function toAuthType(type: LicenseType): AuthType {
  if (type === 'UNLIMITED_1Y') return 'UNLIMITED';
  return type;
}

function buildAuthStatus(licenseCode: {
  id: string;
  code: string;
  type: LicenseType;
  remaining: number;
  expiresAt: Date | null;
  user: {
    id: string;
    name: string;
    phone: string;
    school: string;
    grade: string;
    className: string | null;
    isExpert: boolean;
  } | null;
}) {
  return {
    code: licenseCode.code,
    type: toAuthType(licenseCode.type),
    remaining: licenseCode.remaining,
    userId: licenseCode.user?.id,
    licenseCodeId: licenseCode.id,
    expiresAt: licenseCode.expiresAt,
    isExpert: Boolean(licenseCode.user?.isExpert),
    user: licenseCode.user
  };
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!adminPassword) {
    return sendError(res, 500, 'ADMIN_PASSWORD_NOT_CONFIGURED', '后台密码未配置');
  }

  const password = req.header('x-admin-password');
  if (!password || password !== adminPassword) {
    return sendError(res, 401, 'UNAUTHORIZED', '后台密码不正确');
  }
  return next();
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'ai-quiz-api' });
});

app.post('/api/auth/register', async (req, res, next) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 422, 'VALIDATION_ERROR', '注册信息不完整', parsed.error.flatten());
    }

    const user = await prisma.user.upsert({
      where: { phone: parsed.data.phone },
      update: {
        name: parsed.data.name,
        school: parsed.data.school,
        grade: parsed.data.grade,
        className: parsed.data.className || null
      },
      create: {
        name: parsed.data.name,
        phone: parsed.data.phone,
        school: parsed.data.school,
        grade: parsed.data.grade,
        className: parsed.data.className || null
      }
    });

    return res.status(201).json({ user });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/auth/activate', async (req, res, next) => {
  try {
    const parsed = activateSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 422, 'VALIDATION_ERROR', '激活信息不完整', parsed.error.flatten());
    }

    const code = normalizeCode(parsed.data.code);
    const user = await prisma.user.findUnique({ where: { phone: parsed.data.phone } });
    if (!user) {
      return sendError(res, 404, 'USER_NOT_FOUND', '请先完成用户注册');
    }

    const licenseCode = await prisma.licenseCode.findUnique({
      where: { code },
      include: { user: true }
    });

    if (!licenseCode) {
      return sendError(res, 404, 'LICENSE_NOT_FOUND', '授权码不存在');
    }

    if (licenseCode.userId && licenseCode.userId !== user.id) {
      return sendError(res, 409, 'LICENSE_BOUND_TO_OTHER_USER', '该授权码已绑定其他手机号');
    }

    if (licenseCode.expiresAt && licenseCode.expiresAt < new Date()) {
      return sendError(res, 409, 'LICENSE_EXPIRED', '该授权码已过期');
    }

    if (licenseCode.remaining <= 0) {
      return sendError(res, 409, 'LICENSE_DEPLETED', '该授权码次数已用完');
    }

    const expiresAt = licenseCode.type === LicenseType.UNLIMITED_1Y && !licenseCode.expiresAt
      ? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
      : licenseCode.expiresAt;

    const updated = await prisma.licenseCode.update({
      where: { id: licenseCode.id },
      data: {
        isUsed: true,
        userId: user.id,
        activatedAt: licenseCode.activatedAt || new Date(),
        expiresAt
      },
      include: { user: true }
    });

    return res.json({ authStatus: buildAuthStatus(updated) });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/auth/admin-login', (req, res) => {
  if (!adminPassword) {
    return sendError(res, 500, 'ADMIN_PASSWORD_NOT_CONFIGURED', '后台密码未配置');
  }

  const parsed = adminLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 422, 'VALIDATION_ERROR', '请填写后台密码', parsed.error.flatten());
  }

  if (parsed.data.password !== adminPassword) {
    return sendError(res, 401, 'UNAUTHORIZED', '后台密码不正确');
  }

  return res.json({
    authStatus: {
      code: 'ADMIN',
      type: 'ADMIN',
      remaining: 999,
      isExpert: true
    }
  });
});

app.post('/api/auth/status', async (req, res, next) => {
  try {
    const parsed = refreshAuthSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 422, 'VALIDATION_ERROR', '授权状态参数不完整', parsed.error.flatten());
    }

    const licenseCode = await prisma.licenseCode.findUnique({
      where: { id: parsed.data.licenseCodeId },
      include: { user: true }
    });

    if (!licenseCode || licenseCode.userId !== parsed.data.userId) {
      return sendError(res, 403, 'LICENSE_NOT_BOUND', '授权信息不匹配，请重新激活');
    }

    if (licenseCode.expiresAt && licenseCode.expiresAt < new Date()) {
      return sendError(res, 409, 'LICENSE_EXPIRED', '授权已过期');
    }

    return res.json({ authStatus: buildAuthStatus(licenseCode) });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/practice/start', async (req, res, next) => {
  try {
    const parsed = startPracticeSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 422, 'VALIDATION_ERROR', '练习启动信息不完整', parsed.error.flatten());
    }

    const licenseCode = await prisma.licenseCode.findUnique({
      where: { id: parsed.data.licenseCodeId },
      include: { user: true }
    });

    if (!licenseCode || licenseCode.userId !== parsed.data.userId) {
      return sendError(res, 403, 'LICENSE_NOT_BOUND', '授权信息不匹配，请重新激活');
    }

    if (licenseCode.expiresAt && licenseCode.expiresAt < new Date()) {
      return sendError(res, 409, 'LICENSE_EXPIRED', '授权已过期');
    }

    if (licenseCode.type === LicenseType.PK_SPECIAL && parsed.data.track !== 'pk') {
      return sendError(res, 403, 'TRACK_NOT_ALLOWED', '该授权码仅支持 PK 赛');
    }

    // 管理员通过独立入口进入，绑定学员接口只接受专项码和有效年卡参加 PK。
    if (
      parsed.data.track === 'pk' &&
      licenseCode.type !== LicenseType.PK_SPECIAL &&
      licenseCode.type !== LicenseType.UNLIMITED_1Y
    ) {
      return sendError(res, 403, 'TRACK_NOT_ALLOWED', '双人 PK 赛需要 PK 专项码或有效年卡');
    }

    if (licenseCode.type === LicenseType.PAID_5 && licenseCode.remaining <= 0) {
      return sendError(res, 409, 'LICENSE_DEPLETED', '剩余次数不足');
    }

    const updated = licenseCode.type === LicenseType.PAID_5
      ? await prisma.licenseCode.update({
          where: { id: licenseCode.id },
          data: { remaining: { decrement: 1 } },
          include: { user: true }
        })
      : licenseCode;

    return res.json({ authStatus: buildAuthStatus(updated) });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/practice-records', async (req, res, next) => {
  try {
    const parsed = practiceRecordSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 422, 'VALIDATION_ERROR', '练习记录信息不完整', parsed.error.flatten());
    }

    const record = await prisma.practiceRecord.create({
      data: {
        userId: parsed.data.userId,
        licenseCodeId: parsed.data.licenseCodeId,
        track: mapTrack(parsed.data.track),
        studentGroup: mapGroup(parsed.data.group),
        score: parsed.data.score,
        totalScore: parsed.data.totalScore,
        questionCount: parsed.data.questionCount,
        durationSec: parsed.data.durationSec,
        resultSummary: parsed.data.resultSummary as Prisma.InputJsonValue | undefined
      }
    });

    return res.status(201).json({ record });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/license-codes', requireAdmin, async (req, res, next) => {
  try {
    const parsed = createLicenseSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 422, 'VALIDATION_ERROR', '授权码参数不正确', parsed.error.flatten());
    }

    const records = await Promise.all(
      Array.from({ length: parsed.data.count }).map(() => {
        const random = Math.random().toString(36).slice(2, 8).toUpperCase();
        const prefix = parsed.data.type === 'PAID_5'
          ? 'AI5'
          : parsed.data.type === 'UNLIMITED_1Y'
            ? 'AI1Y'
            : 'PK';
        return prisma.licenseCode.create({
          data: {
            code: `${prefix}-${random}`,
            type: parsed.data.type,
            remaining: getDefaultRemaining(parsed.data.type)
          }
        });
      })
    );

    return res.status(201).json({ data: records });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/license-codes', requireAdmin, async (req, res, next) => {
  try {
    const page = Math.max(Number(req.query.page || 1), 1);
    const pageSize = Math.min(Math.max(Number(req.query.pageSize || 50), 1), 200);
    const [data, totalItems] = await Promise.all([
      prisma.licenseCode.findMany({
        include: { user: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize
      }),
      prisma.licenseCode.count()
    ]);

    return res.json({
      data,
      pagination: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / pageSize)
      }
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/users', requireAdmin, async (req, res, next) => {
  try {
    const page = Math.max(Number(req.query.page || 1), 1);
    const pageSize = Math.min(Math.max(Number(req.query.pageSize || 50), 1), 200);
    const [data, totalItems] = await Promise.all([
      prisma.user.findMany({
        include: {
          licenseCodes: true,
          _count: { select: { practiceRecords: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize
      }),
      prisma.user.count()
    ]);

    return res.json({
      data,
      pagination: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / pageSize)
      }
    });
  } catch (error) {
    return next(error);
  }
});

app.patch('/api/users/:id/expert', requireAdmin, async (req, res, next) => {
  try {
    const userId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!userId) {
      return sendError(res, 422, 'VALIDATION_ERROR', '学员 ID 不正确');
    }

    const parsed = updateUserExpertSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 422, 'VALIDATION_ERROR', '专家权限参数不正确', parsed.error.flatten());
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: { isExpert: parsed.data.isExpert },
      include: {
        licenseCodes: true,
        _count: { select: { practiceRecords: true } }
      }
    });

    return res.json({ user });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return sendError(res, 404, 'USER_NOT_FOUND', '学员不存在');
    }
    return next(error);
  }
});

app.get('/api/practice-records', requireAdmin, async (req, res, next) => {
  try {
    const page = Math.max(Number(req.query.page || 1), 1);
    const pageSize = Math.min(Math.max(Number(req.query.pageSize || 50), 1), 200);
    const [data, totalItems] = await Promise.all([
      prisma.practiceRecord.findMany({
        include: { user: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize
      }),
      prisma.practiceRecord.count()
    ]);

    return res.json({
      data,
      pagination: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / pageSize)
      }
    });
  } catch (error) {
    return next(error);
  }
});

app.use(express.static(clientDistDir));

app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api')) {
    return next();
  }

  return res.sendFile(path.join(clientDistDir, 'index.html'));
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  return sendError(res, 500, 'INTERNAL_SERVER_ERROR', '服务器内部错误');
});

app.listen(port, () => {
  console.log(`AI Quiz API running at http://127.0.0.1:${port}`);
});
