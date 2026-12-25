import type { AuthStatus, UserProfile } from '../types';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';
const ADMIN_PASSWORD_KEY = 'ai_quiz_admin_password';

interface ApiErrorBody {
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class ApiRequestError extends Error {
  code?: string;
  details?: unknown;

  constructor(message: string, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.details = details;
  }
}

export interface RegisterInput {
  name: string;
  phone: string;
  school: string;
  grade: string;
  className?: string;
}

export interface LicenseCodeRecord {
  id: string;
  code: string;
  type: 'PAID_5' | 'UNLIMITED_1Y' | 'PK_SPECIAL' | 'ADMIN';
  remaining: number;
  isUsed: boolean;
  activatedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  user?: UserProfile | null;
}

export type IssuableLicenseType = 'PAID_5' | 'UNLIMITED_1Y' | 'PK_SPECIAL';

export interface PkResultSummary {
  mode?: string;
  roomCode?: string;
  seed?: string;
  rank?: number;
  playerCount?: number;
  answeredCount?: number;
  finished?: boolean;
  [key: string]: unknown;
}

export interface PracticeRecord {
  id: string;
  track: 'TRACK1' | 'TRACK2' | 'TRACK3' | 'PK';
  studentGroup: 'PRIMARY' | 'JUNIOR';
  score: number;
  totalScore: number;
  questionCount: number;
  durationSec?: number | null;
  resultSummary?: PkResultSummary | null;
  createdAt: string;
  user?: UserProfile;
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  if (!response.ok) {
    let body: ApiErrorBody | null = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    throw new ApiRequestError(
      body?.error?.message || '请求失败，请稍后重试',
      body?.error?.code,
      body?.error?.details
    );
  }

  return response.json() as Promise<T>;
}

function getAdminHeaders() {
  const password = localStorage.getItem(ADMIN_PASSWORD_KEY) || '';
  return { 'x-admin-password': password };
}

export function saveAdminPassword(password: string) {
  localStorage.setItem(ADMIN_PASSWORD_KEY, password);
}

export function clearAdminPassword() {
  localStorage.removeItem(ADMIN_PASSWORD_KEY);
}

export async function registerUser(input: RegisterInput) {
  return apiRequest<{ user: UserProfile }>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function activateUser(input: { phone: string; code: string }) {
  return apiRequest<{ authStatus: AuthStatus }>('/auth/activate', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export interface LoginResult {
  authStatus?: AuthStatus;
  needActivation?: boolean;
  reason?: 'EXPIRED' | 'DEPLETED' | 'NONE' | string;
  user?: UserProfile;
}

export async function loginByName(input: { phone: string; name: string }) {
  return apiRequest<LoginResult>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function adminLogin(password: string) {
  const data = await apiRequest<{ authStatus: AuthStatus }>('/auth/admin-login', {
    method: 'POST',
    body: JSON.stringify({ password })
  });
  saveAdminPassword(password);
  return data;
}

export async function refreshAuthStatus(input: { userId: string; licenseCodeId: string }) {
  return apiRequest<{ authStatus: AuthStatus }>('/auth/status', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function startPractice(input: {
  userId: string;
  licenseCodeId: string;
  track: 'track1' | 'track2' | 'track3' | 'pk';
}) {
  return apiRequest<{ authStatus: AuthStatus }>('/practice/start', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function savePracticeRecord(input: {
  userId: string;
  licenseCodeId?: string;
  track: 'track1' | 'track2' | 'track3' | 'pk';
  group: 'primary' | 'junior';
  score: number;
  totalScore: number;
  questionCount: number;
  durationSec?: number;
  resultSummary?: unknown;
}) {
  return apiRequest<{ record: PracticeRecord }>('/practice-records', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function createLicenseCodes(type: IssuableLicenseType, count = 1) {
  return apiRequest<{ data: LicenseCodeRecord[] }>('/license-codes', {
    method: 'POST',
    headers: getAdminHeaders(),
    body: JSON.stringify({ type, count })
  });
}

export async function listLicenseCodes() {
  return apiRequest<{ data: LicenseCodeRecord[] }>('/license-codes?pageSize=100', {
    headers: getAdminHeaders()
  });
}

export async function listUsers() {
  return apiRequest<{ data: (UserProfile & { licenseCodes: LicenseCodeRecord[]; _count: { practiceRecords: number } })[] }>('/users?pageSize=100', {
    headers: getAdminHeaders()
  });
}

export async function updateUserExpertStatus(userId: string, isExpert: boolean) {
  return apiRequest<{ user: UserProfile & { licenseCodes: LicenseCodeRecord[]; _count: { practiceRecords: number } } }>(`/users/${userId}/expert`, {
    method: 'PATCH',
    headers: getAdminHeaders(),
    body: JSON.stringify({ isExpert })
  });
}

export async function listPracticeRecords() {
  return apiRequest<{ data: PracticeRecord[] }>('/practice-records?pageSize=100', {
    headers: getAdminHeaders()
  });
}

// ===== 联网多人 PK 房间（临时内存房间，仅同步分数/进度） =====

export type PkRoomGroup = 'primary' | 'junior';
export type PkRoomStatus = 'waiting' | 'playing' | 'finished';

export interface PkPublicPlayer {
  name: string;
  isHost: boolean;
  self: boolean;
  // 进行中其他学生的分数缺省；本人、教师或结束后才有值。
  score?: number;
  answeredCount: number;
  index: number;
  finished: boolean;
  connected: boolean;
}

export interface PkRoomView {
  code: string;
  group: PkRoomGroup;
  status: PkRoomStatus;
  seed: string;
  startedAt: number | null;
  endsAt: number | null;
  serverNow: number;
  isHost: boolean;
  isTeacher: boolean;
  players: PkPublicPlayer[];
}

interface PkRoomResponse {
  token: string;
  room: PkRoomView;
}

export interface PkIdentity {
  userId?: string;
  licenseCodeId?: string;
}

export async function createPkRoom(input: { group: PkRoomGroup; name: string } & PkIdentity) {
  return apiRequest<PkRoomResponse>('/pk/rooms', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function joinPkRoom(input: { code: string; name: string } & PkIdentity) {
  return apiRequest<PkRoomResponse>(`/pk/rooms/${encodeURIComponent(input.code)}/join`, {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export async function fetchPkRoom(code: string, token: string) {
  return apiRequest<{ room: PkRoomView }>(
    `/pk/rooms/${encodeURIComponent(code)}?playerId=${encodeURIComponent(token)}`
  );
}

export async function fetchTeacherPkRoom(code: string, adminPassword: string) {
  return apiRequest<{ room: PkRoomView }>(
    `/pk/rooms/${encodeURIComponent(code)}/teacher/view`,
    {
      method: 'POST',
      body: JSON.stringify({ adminPassword })
    }
  );
}

export async function startPkRoom(
  code: string,
  auth: { token?: string; adminPassword?: string }
) {
  return apiRequest<{ room: PkRoomView }>(
    `/pk/rooms/${encodeURIComponent(code)}/start`,
    {
      method: 'POST',
      body: JSON.stringify(auth)
    }
  );
}

export async function finishPkRoom(
  code: string,
  auth: { token?: string; adminPassword?: string }
) {
  return apiRequest<{ room: PkRoomView }>(
    `/pk/rooms/${encodeURIComponent(code)}/finish`,
    {
      method: 'POST',
      body: JSON.stringify(auth)
    }
  );
}

export async function reportPkProgress(
  code: string,
  token: string,
  progress: { scoreTenths: number; answeredCount: number; index: number; finished: boolean }
) {
  return apiRequest<{ room: PkRoomView }>(
    `/pk/rooms/${encodeURIComponent(code)}/progress`,
    {
      method: 'POST',
      body: JSON.stringify({ token, ...progress })
    }
  );
}

export async function leavePkRoom(code: string, token: string) {
  return apiRequest<{ ok: boolean }>(
    `/pk/rooms/${encodeURIComponent(code)}/leave`,
    {
      method: 'POST',
      body: JSON.stringify({ token })
    }
  ).catch(() => ({ ok: true }));
}
