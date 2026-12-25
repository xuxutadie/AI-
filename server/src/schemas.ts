import { z } from 'zod';

const phoneSchema = z.string().trim().regex(/^1[3-9]\d{9}$/, '手机号格式不正确');

export const registerSchema = z.object({
  name: z.string().trim().min(2, '姓名至少 2 个字').max(20, '姓名过长'),
  phone: phoneSchema,
  school: z.string().trim().min(2, '请填写学校').max(80, '学校名称过长'),
  grade: z.string().trim().min(1, '请选择或填写年级').max(20, '年级过长'),
  className: z.string().trim().max(30, '班级过长').optional().or(z.literal(''))
});

export const activateSchema = z.object({
  phone: phoneSchema,
  code: z.string().trim().min(4, '请填写授权码').max(60, '授权码过长')
});

export const loginSchema = z.object({
  phone: phoneSchema,
  name: z.string().trim().min(2, '请填写注册时的姓名').max(20, '姓名过长')
});

export const refreshAuthSchema = z.object({
  userId: z.string().min(1),
  licenseCodeId: z.string().min(1)
});

export const adminLoginSchema = z.object({
  password: z.string().min(1, '请填写后台密码')
});

export const createLicenseSchema = z.object({
  type: z.enum(['PAID_5', 'UNLIMITED_1Y', 'PK_SPECIAL']),
  count: z.number().int().min(1).max(200).default(1)
});

export const updateUserExpertSchema = z.object({
  isExpert: z.boolean()
});

export const startPracticeSchema = z.object({
  userId: z.string().min(1),
  licenseCodeId: z.string().min(1),
  track: z.enum(['track1', 'track2', 'track3', 'pk'])
});

export const practiceRecordSchema = z.object({
  userId: z.string().min(1),
  licenseCodeId: z.string().min(1).optional(),
  track: z.enum(['track1', 'track2', 'track3', 'pk']),
  group: z.enum(['primary', 'junior']),
  score: z.number(),
  totalScore: z.number(),
  questionCount: z.number().int().min(0),
  durationSec: z.number().int().min(0).optional(),
  resultSummary: z.unknown().optional()
});
