import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import type { LicenseType, LicenseWithUser, Page, PageInput, PracticeTrack, QuizStore, StudentGroup } from './store';
import {
  activateSchema,
  adminLoginSchema,
  createLicenseSchema,
  loginSchema,
  practiceRecordSchema,
  refreshAuthSchema,
  registerSchema,
  startPracticeSchema,
  updateUserExpertSchema
} from './schemas';
import { createPkRoomRouter, type PkResultSink } from './pk-room-server';

interface AppRuntime {
  getAdminPassword: () => string | undefined;
  createStore: () => QuizStore;
}

interface Pagination {
  page: number;
  pageSize: number;
  range: PageInput;
}

type ApiError = [status: number, code: string, message: string];
type AuthType = 'PAID_5' | 'UNLIMITED' | 'ADMIN' | 'PK_SPECIAL';
type RequestedTrack = 'track1' | 'track2' | 'track3' | 'pk';

const api = express.Router();

function getRuntime(res: Response): AppRuntime {
  return res.locals.runtime as AppRuntime;
}

function sendError(res: Response, status: number, code: string, message: string, details?: unknown) {
  return res.status(status).json({ error: { code, message, details } });
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

function mapTrack(track: RequestedTrack): PracticeTrack {
  const map = { track1: 'TRACK1', track2: 'TRACK2', track3: 'TRACK3', pk: 'PK' } as const;
  return map[track];
}

function mapGroup(group: 'primary' | 'junior'): StudentGroup {
  return group === 'primary' ? 'PRIMARY' : 'JUNIOR';
}

function toAuthType(type: LicenseType): AuthType {
  return type === 'UNLIMITED_1Y' ? 'UNLIMITED' : type;
}

function buildAuthStatus(licenseCode: LicenseWithUser) {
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

function compactName(name: string): string {
  return name.replace(/\s+/g, '');
}

function isLicenseUsable(license: LicenseWithUser, now: Date): boolean {
  return license.remaining > 0 && (!license.expiresAt || license.expiresAt >= now);
}

// 同一学员名下可能有多张码：优先年卡/次卡等可用于普通练习的授权，再比较有效期与剩余次数。
function pickLoginLicense(licenses: LicenseWithUser[], now: Date): LicenseWithUser | null {
  const usable = licenses.filter(license => license.userId && isLicenseUsable(license, now));
  if (!usable.length) return null;

  const typeRank = (type: LicenseType): number => {
    if (type === 'UNLIMITED_1Y') return 0;
    if (type === 'PAID_5') return 1;
    if (type === 'PK_SPECIAL') return 2;
    return 3;
  };
  const farFuture = Number.MAX_SAFE_INTEGER;
  return usable.sort((a, b) => {
    const byType = typeRank(a.type) - typeRank(b.type);
    if (byType !== 0) return byType;
    const aExpire = a.expiresAt ? a.expiresAt.getTime() : farFuture;
    const bExpire = b.expiresAt ? b.expiresAt.getTime() : farFuture;
    if (bExpire !== aExpire) return bExpire - aExpire;
    if (b.remaining !== a.remaining) return b.remaining - a.remaining;
    return b.updatedAt.getTime() - a.updatedAt.getTime();
  })[0];
}

function describeLicenseIssue(licenses: LicenseWithUser[], now: Date): 'EXPIRED' | 'DEPLETED' | 'NONE' {
  if (licenses.some(license => license.expiresAt && license.expiresAt < now)) return 'EXPIRED';
  if (licenses.some(license => license.remaining <= 0)) return 'DEPLETED';
  return 'NONE';
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const adminPassword = getRuntime(res).getAdminPassword();
  if (!adminPassword) {
    return sendError(res, 500, 'ADMIN_PASSWORD_NOT_CONFIGURED', '后台密码未配置');
  }

  const password = req.header('x-admin-password');
  if (!password || password !== adminPassword) {
    return sendError(res, 401, 'UNAUTHORIZED', '后台密码不正确');
  }
  return next();
}

function getPagination(req: Request): Pagination {
  const page = Math.max(Number(req.query.page || 1), 1);
  const pageSize = Math.min(Math.max(Number(req.query.pageSize || 50), 1), 200);
  return { page, pageSize, range: { skip: (page - 1) * pageSize, take: pageSize } };
}

function sendPage<T>(res: Response, pagination: Pagination, result: Page<T>) {
  const { page, pageSize } = pagination;
  return res.json({
    data: result.data,
    pagination: {
      page,
      pageSize,
      totalItems: result.totalItems,
      totalPages: Math.ceil(result.totalItems / pageSize)
    }
  });
}

function practiceDenial(
  license: LicenseWithUser | null,
  userId: string,
  track: RequestedTrack,
  now: Date
): ApiError | undefined {
  if (!license || license.userId !== userId) {
    return [403, 'LICENSE_NOT_BOUND', '授权信息不匹配，请重新激活'];
  }
  if (license.expiresAt && license.expiresAt < now) {
    return [409, 'LICENSE_EXPIRED', '授权已过期'];
  }
  if (license.type === 'PK_SPECIAL' && track !== 'pk') {
    return [403, 'TRACK_NOT_ALLOWED', '该授权码仅支持 PK 赛'];
  }
  // 管理员走独立入口，绑定学员只允许 PK 专项码和有效年卡参加 PK。
  if (track === 'pk' && license.type !== 'PK_SPECIAL' && license.type !== 'UNLIMITED_1Y') {
    return [403, 'TRACK_NOT_ALLOWED', '双人 PK 赛需要 PK 专项码或有效年卡'];
  }
  if (license.type === 'PAID_5' && license.remaining <= 0) {
    return [409, 'LICENSE_DEPLETED', '剩余次数不足'];
  }
}

api.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'ai-quiz-api' });
});

api.post('/api/auth/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 422, 'VALIDATION_ERROR', '注册信息不完整', parsed.error.flatten());
  }

  const store = getRuntime(res).createStore();
  const user = await store.upsertUser({
    ...parsed.data,
    className: parsed.data.className || null
  });
  return res.status(201).json({ user });
});

api.post('/api/auth/activate', async (req, res) => {
  const parsed = activateSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 422, 'VALIDATION_ERROR', '激活信息不完整', parsed.error.flatten());
  }

  const store = getRuntime(res).createStore();
  const user = await store.findUserByPhone(parsed.data.phone);
  if (!user) {
    return sendError(res, 404, 'USER_NOT_FOUND', '请先完成用户注册');
  }

  const license = await store.findLicenseByCode(normalizeCode(parsed.data.code));
  if (!license) {
    return sendError(res, 404, 'LICENSE_NOT_FOUND', '授权码不存在');
  }

  const now = new Date();
  const yearExpiresAt = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
  const activated = await store.activateLicense(license.id, user.id, now, yearExpiresAt);
  if (activated) return res.json({ authStatus: buildAuthStatus(activated) });

  // 竞争中可能已有其他学员完成绑定，按存储中的最新状态返回原有错误。
  const latest = await store.findLicenseById(license.id);
  if (!latest) {
    return sendError(res, 404, 'LICENSE_NOT_FOUND', '授权码不存在');
  }
  if (latest.userId && latest.userId !== user.id) {
    return sendError(res, 409, 'LICENSE_BOUND_TO_OTHER_USER', '该授权码已绑定其他手机号');
  }
  if (latest.expiresAt && latest.expiresAt < new Date()) {
    return sendError(res, 409, 'LICENSE_EXPIRED', '该授权码已过期');
  }
  if (latest.remaining <= 0) {
    return sendError(res, 409, 'LICENSE_DEPLETED', '该授权码次数已用完');
  }
  return sendError(res, 409, 'LICENSE_NOT_BOUND', '授权状态已变化，请重新激活');
});

api.post('/api/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 422, 'VALIDATION_ERROR', '请填写手机号和姓名', parsed.error.flatten());
  }

  const store = getRuntime(res).createStore();
  const user = await store.findUserByPhone(parsed.data.phone);
  if (!user) {
    return sendError(res, 404, 'USER_NOT_FOUND', '未找到该手机号，请先填写学员信息注册激活');
  }

  if (compactName(user.name) !== compactName(parsed.data.name)) {
    return sendError(res, 401, 'NAME_MISMATCH', '姓名与该手机号的注册信息不一致，请核对后重试，或联系老师');
  }

  const now = new Date();
  const licenses = await store.listLicensesByUser(user.id);
  const active = pickLoginLicense(licenses, now);
  if (active) {
    return res.json({ authStatus: buildAuthStatus(active) });
  }

  // 老学员身份核验通过，但名下授权已用完/过期：前端只需引导输入新授权码，不再重填资料。
  return res.json({
    needActivation: true,
    reason: describeLicenseIssue(licenses, now),
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      school: user.school,
      grade: user.grade,
      className: user.className,
      isExpert: user.isExpert
    }
  });
});

api.post('/api/auth/admin-login', (req, res) => {
  const adminPassword = getRuntime(res).getAdminPassword();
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
    authStatus: { code: 'ADMIN', type: 'ADMIN', remaining: 999, isExpert: true }
  });
});

api.post('/api/auth/status', async (req, res) => {
  const parsed = refreshAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 422, 'VALIDATION_ERROR', '授权状态参数不完整', parsed.error.flatten());
  }

  const store = getRuntime(res).createStore();
  const licenseCode = await store.findLicenseById(parsed.data.licenseCodeId);
  if (!licenseCode || licenseCode.userId !== parsed.data.userId) {
    return sendError(res, 403, 'LICENSE_NOT_BOUND', '授权信息不匹配，请重新激活');
  }
  if (licenseCode.expiresAt && licenseCode.expiresAt < new Date()) {
    return sendError(res, 409, 'LICENSE_EXPIRED', '授权已过期');
  }
  return res.json({ authStatus: buildAuthStatus(licenseCode) });
});

api.post('/api/practice/start', async (req, res) => {
  const parsed = startPracticeSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 422, 'VALIDATION_ERROR', '练习启动信息不完整', parsed.error.flatten());
  }

  const { licenseCodeId, userId, track } = parsed.data;
  const store = getRuntime(res).createStore();
  const license = await store.findLicenseById(licenseCodeId);
  const now = new Date();
  const denial = practiceDenial(license, userId, track, now);
  if (denial) return sendError(res, ...denial);

  if (license?.type !== 'PAID_5') {
    return license
      ? res.json({ authStatus: buildAuthStatus(license) })
      : sendError(res, 403, 'LICENSE_NOT_BOUND', '授权信息不匹配，请重新激活');
  }

  const updated = await store.consumePractice(licenseCodeId, userId, now);
  if (updated) return res.json({ authStatus: buildAuthStatus(updated) });

  const latest = await store.findLicenseById(licenseCodeId);
  const conflict = practiceDenial(latest, userId, track, new Date());
  if (conflict) return sendError(res, ...conflict);
  return sendError(res, 409, 'LICENSE_NOT_BOUND', '授权状态已变化，请重新激活');
});

api.post('/api/practice-records', async (req, res) => {
  const parsed = practiceRecordSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 422, 'VALIDATION_ERROR', '练习记录信息不完整', parsed.error.flatten());
  }

  const { group, track, ...input } = parsed.data;
  const store = getRuntime(res).createStore();
  const record = await store.createPractice({
    ...input,
    track: mapTrack(track),
    studentGroup: mapGroup(group)
  });
  return res.status(201).json({ record });
});

api.post('/api/license-codes', requireAdmin, async (req, res) => {
  const parsed = createLicenseSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 422, 'VALIDATION_ERROR', '授权码参数不正确', parsed.error.flatten());
  }

  const { type, count } = parsed.data;
  const prefix = type === 'PAID_5' ? 'AI5' : type === 'UNLIMITED_1Y' ? 'AI1Y' : 'PK';
  const remaining = type === 'PAID_5' ? 5 : 999;
  const codes = new Set<string>();
  while (codes.size < count) {
    const suffix = Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0').toUpperCase();
    codes.add(prefix + '-' + suffix);
  }

  const store = getRuntime(res).createStore();
  const records = await store.createLicenses([...codes].map(code => ({ code, type, remaining })));
  return res.status(201).json({ data: records });
});

api.get('/api/license-codes', requireAdmin, async (req, res) => {
  const pagination = getPagination(req);
  const store = getRuntime(res).createStore();
  return sendPage(res, pagination, await store.listLicenses(pagination.range));
});

api.get('/api/users', requireAdmin, async (req, res) => {
  const pagination = getPagination(req);
  const store = getRuntime(res).createStore();
  return sendPage(res, pagination, await store.listUsers(pagination.range));
});

api.patch('/api/users/:id/expert', requireAdmin, async (req, res) => {
  const userId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!userId) {
    return sendError(res, 422, 'VALIDATION_ERROR', '学员 ID 不正确');
  }

  const parsed = updateUserExpertSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 422, 'VALIDATION_ERROR', '专家权限参数不正确', parsed.error.flatten());
  }

  const store = getRuntime(res).createStore();
  const user = await store.updateUserExpert(userId, parsed.data.isExpert);
  if (!user) return sendError(res, 404, 'USER_NOT_FOUND', '学员不存在');
  return res.json({ user });
});

api.get('/api/practice-records', requireAdmin, async (req, res) => {
  const pagination = getPagination(req);
  const store = getRuntime(res).createStore();
  return sendPage(res, pagination, await store.listPracticeRecords(pagination.range));
});

export function createApp(runtime: AppRuntime, configureFrontend?: (app: Express) => void): Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));
  app.use((_req, res, next) => {
    res.locals.runtime = runtime;
    next();
  });
  app.use(api);

  // 联网 PK 房间为内存状态；房间结束时把每人成绩复用写入 PracticeRecord（track=PK）。
  const pkResultSink: PkResultSink = {
    savePkResults: async entries => {
      const store = runtime.createStore();
      for (const entry of entries) {
        // 未关联学员账号（如管理员测试局）不写练习记录。
        if (!entry.userId) continue;
        await store.createPractice({
          userId: entry.userId,
          licenseCodeId: entry.licenseCodeId,
          track: 'PK',
          studentGroup: entry.group === 'primary' ? 'PRIMARY' : 'JUNIOR',
          score: entry.score,
          totalScore: entry.totalScore,
          questionCount: entry.questionCount,
          durationSec: entry.durationSec ?? undefined,
          resultSummary: {
            mode: 'online-multi',
            roomCode: entry.roomCode,
            seed: entry.seed,
            rank: entry.rank,
            playerCount: entry.playerCount,
            answeredCount: entry.answeredCount,
            finished: entry.finished
          }
        });
      }
    }
  };
  app.use('/api', createPkRoomRouter({ getAdminPassword: runtime.getAdminPassword, sink: pkResultSink }));
  configureFrontend?.(app);

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API 请求失败', error instanceof Error ? error.name : 'UnknownError');
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', '服务器内部错误');
  });

  return app;
}
