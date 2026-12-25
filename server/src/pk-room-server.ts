import { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';

/**
 * 联网 PK 临时房间服务（进程内存）。
 *
 * 设计边界：
 * - 房间只服务一局对战，不做房间表迁移；服务器重启后未结束的房间会消失（可接受）。
 * - 进入页面前的授权/扣次仍由 /api/practice/start 完成；本模块只在结束时通过 sink 写成绩。
 * - 服务器只同步分数/进度/阶段，不接收或转发答案。
 * - 学生进行中只能看到自己的分数，其他同学仅显示进度；教师凭后台密码可看全部分数。
 * - 单实例部署足够；若以后改成多实例/Serverless，需要把房间状态迁到 PostgreSQL 或 Redis。
 */

export type PkRoomGroup = 'primary' | 'junior';
export type PkRoomStatus = 'waiting' | 'playing' | 'finished';

export const PK_MAX_PLAYERS = 8;
export const PK_MIN_START_PLAYERS = 2;
export const PK_QUESTION_COUNT = 42;

export interface PkResultEntry {
  roomCode: string;
  seed: string;
  group: PkRoomGroup;
  userId?: string;
  licenseCodeId?: string;
  name: string;
  score: number;
  totalScore: number;
  questionCount: number;
  answeredCount: number;
  durationSec: number | null;
  rank: number;
  playerCount: number;
  finished: boolean;
}

export interface PkResultSink {
  savePkResults(entries: PkResultEntry[]): Promise<void> | void;
}

interface PkPlayer {
  token: string;
  userId?: string;
  licenseCodeId?: string;
  name: string;
  scoreTenths: number;
  answeredCount: number;
  index: number;
  finished: boolean;
  connected: boolean;
  joinedAt: number;
  updatedAt: number;
}

interface PkRoom {
  code: string;
  group: PkRoomGroup;
  status: PkRoomStatus;
  seed: string;
  hostToken: string;
  players: PkPlayer[];
  createdAt: number;
  startedAt: number | null;
  endsAt: number | null;
  finishedAt: number | null;
  persisted: boolean;
}

export interface PkPublicPlayer {
  name: string;
  isHost: boolean;
  self: boolean;
  // 进行中仅本人和教师能拿到分数；其他学生视图该字段缺省。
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

const ROOM_TTL_MS = 3 * 60 * 60_000;
const FINISHED_KEEP_MS = 60 * 60_000;
const PK_BASE_TIME_MS: Record<PkRoomGroup, number> = {
  primary: 30 * 60_000,
  junior: 20 * 60_000
};

// 去掉容易混淆的 0/O、1/I/L。
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const rooms = new Map<string, PkRoom>();

class PkRoomError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'PkRoomError';
  }
}

function cleanName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const name = value.trim().replace(/\s+/g, ' ').slice(0, 12);
  return name || fallback;
}

function optionalId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 80) : undefined;
}

function normalizeGroup(value: unknown): PkRoomGroup {
  return value === 'junior' ? 'junior' : 'primary';
}

function generateCode(): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return randomUUID().replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase();
}

function createPlayer(body: Request['body'], fallback: string): PkPlayer {
  const now = Date.now();
  return {
    token: randomUUID(),
    userId: optionalId(body?.userId),
    licenseCodeId: optionalId(body?.licenseCodeId),
    name: cleanName(body?.name, fallback),
    scoreTenths: 0,
    answeredCount: 0,
    index: 0,
    finished: false,
    connected: true,
    joinedAt: now,
    updatedAt: now
  };
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(min, Math.min(max, n));
}

function getRoomOrThrow(code: string): PkRoom {
  const normalized = code.trim().toUpperCase();
  const room = rooms.get(normalized);
  if (!room) throw new PkRoomError(404, 'PK_ROOM_NOT_FOUND', '房间不存在或已关闭，请核对房间号');
  return room;
}

function findPlayer(room: PkRoom, token: string): { player: PkPlayer; isHost: boolean } {
  if (token && token === room.hostToken) {
    const host = room.players.find(p => p.token === room.hostToken);
    if (host) return { player: host, isHost: true };
  }
  const player = room.players.find(p => p.token === token);
  if (!player) throw new PkRoomError(403, 'PK_TOKEN_INVALID', '房间身份无效，请重新进入房间');
  return { player, isHost: player.token === room.hostToken };
}

// 名次：分数降序，同分按答题数降序；顺序排名 1..n。
function rankMap(room: PkRoom): Map<string, number> {
  const sorted = [...room.players].sort((a, b) => {
    if (b.scoreTenths !== a.scoreTenths) return b.scoreTenths - a.scoreTenths;
    if (b.answeredCount !== a.answeredCount) return b.answeredCount - a.answeredCount;
    return a.joinedAt - b.joinedAt;
  });
  const result = new Map<string, number>();
  sorted.forEach((player, index) => result.set(player.token, index + 1));
  return result;
}

function buildEntries(room: PkRoom): PkResultEntry[] {
  const ranks = rankMap(room);
  const durationSec = room.startedAt && room.finishedAt
    ? Math.max(0, Math.round((room.finishedAt - room.startedAt) / 1000))
    : null;
  return room.players.map(player => ({
    roomCode: room.code,
    seed: room.seed,
    group: room.group,
    userId: player.userId,
    licenseCodeId: player.licenseCodeId,
    name: player.name,
    score: player.scoreTenths / 10,
    totalScore: 100,
    questionCount: PK_QUESTION_COUNT,
    answeredCount: player.answeredCount,
    durationSec,
    rank: ranks.get(player.token) ?? room.players.length,
    playerCount: room.players.length,
    finished: player.finished
  }));
}

// 到达统一结束时间后冻结房间；结束只落库一次。
function finishRoom(room: PkRoom, now: number, sink?: PkResultSink): void {
  if (room.status !== 'playing') return;
  room.status = 'finished';
  room.finishedAt = now;
  for (const player of room.players) player.finished = true;

  if (!room.persisted) {
    room.persisted = true;
    const entries = buildEntries(room);
    try {
      void Promise.resolve(sink?.savePkResults(entries)).catch(error => {
        console.error('PK 成绩落库失败', error);
      });
    } catch (error) {
      console.error('PK 成绩落库异常', error);
    }
  }
}

function freezeIfExpired(room: PkRoom, now: number, sink?: PkResultSink): void {
  if (room.status === 'playing' && room.endsAt !== null && now >= room.endsAt) {
    finishRoom(room, now, sink);
  }
}

function toPlayerJson(
  room: PkRoom,
  player: PkPlayer,
  options: { revealScore: boolean; selfToken?: string }
): PkPublicPlayer {
  const base: PkPublicPlayer = {
    name: player.name,
    isHost: player.token === room.hostToken,
    self: options.selfToken === player.token,
    answeredCount: player.answeredCount,
    index: player.index,
    finished: player.finished,
    connected: player.connected
  };
  // 进行中只向本人/教师公开分数；房间结束后向所有人公布。
  if (options.revealScore) base.score = player.scoreTenths / 10;
  return base;
}

function toView(
  room: PkRoom,
  options: { selfToken?: string; asTeacher?: boolean; sink?: PkResultSink } = {}
): PkRoomView {
  freezeIfExpired(room, Date.now(), options.sink);
  const revealAllScores = Boolean(options.asTeacher) || room.status === 'finished';
  return {
    code: room.code,
    group: room.group,
    status: room.status,
    seed: room.seed,
    startedAt: room.startedAt,
    endsAt: room.endsAt,
    serverNow: Date.now(),
    isHost: options.selfToken ? room.hostToken === options.selfToken : false,
    isTeacher: Boolean(options.asTeacher),
    players: room.players.map(player =>
      toPlayerJson(room, player, {
        // 进行中仅本人和教师可见分数，其他学生只看到进度；结束后全部公开。
        revealScore: revealAllScores || player.token === options.selfToken,
        selfToken: options.selfToken
      })
    )
  };
}

// 定期清理过期房间。
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.status === 'finished' && room.finishedAt && now - room.finishedAt > FINISHED_KEEP_MS) {
      rooms.delete(code);
      continue;
    }
    if (now - room.createdAt > ROOM_TTL_MS) rooms.delete(code);
  }
}, 10 * 60_000);
cleanupTimer.unref?.();

function sendError(res: Response, error: unknown): void {
  if (error instanceof PkRoomError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  console.error('PK 房间服务异常', error);
  res.status(500).json({ error: { code: 'PK_ROOM_INTERNAL', message: '房间服务异常，请稍后重试' } });
}

function codeParam(req: Request): string {
  const raw = req.params.code;
  return (Array.isArray(raw) ? raw[0] : raw || '').trim().toUpperCase();
}

function hasAdminPassword(req: Request, expected: string | undefined): boolean {
  if (!expected) return false;
  const header = req.header('x-admin-password');
  const bodyPassword = typeof req.body?.adminPassword === 'string' ? req.body.adminPassword : '';
  return header === expected || bodyPassword === expected;
}

export interface CreatePkRoomRouterOptions {
  getAdminPassword?: () => string | undefined;
  sink?: PkResultSink;
}

export function createPkRoomRouter(options: CreatePkRoomRouterOptions = {}): Router {
  const router = Router();
  const sink = options.sink;

  // 房主创建房间。
  router.post('/pk/rooms', (req, res) => {
    try {
      const group = normalizeGroup(req.body?.group);
      const code = generateCode();
      const host = createPlayer(req.body, '房主');
      const now = Date.now();
      const room: PkRoom = {
        code,
        group,
        status: 'waiting',
        seed: randomUUID(),
        hostToken: host.token,
        players: [host],
        createdAt: now,
        startedAt: null,
        endsAt: null,
        finishedAt: null,
        persisted: false
      };
      rooms.set(code, room);
      res.status(201).json({ token: host.token, room: toView(room, { selfToken: host.token, sink }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  // 学生凭房间号加入；开局后锁定，不能再加入。
  router.post('/pk/rooms/:code/join', (req, res) => {
    try {
      const room = getRoomOrThrow(codeParam(req));
      if (room.status !== 'waiting') {
        throw new PkRoomError(409, 'PK_ROOM_STARTED', '对战已经开始，无法再加入');
      }
      if (room.players.length >= PK_MAX_PLAYERS) {
        throw new PkRoomError(409, 'PK_ROOM_FULL', `房间已满（最多 ${PK_MAX_PLAYERS} 人）`);
      }
      const player = createPlayer(req.body, '同学');
      room.players.push(player);
      res.status(201).json({ token: player.token, room: toView(room, { selfToken: player.token, sink }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  // 学生轮询自己的房间视图（他人不含分数）。
  router.get('/pk/rooms/:code', (req, res) => {
    try {
      const room = getRoomOrThrow(codeParam(req));
      const token = String(req.query.playerId || '');
      findPlayer(room, token);
      res.json({ room: toView(room, { selfToken: token, sink }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  // 教师凭后台密码查看全班（含分数）。
  router.post('/pk/rooms/:code/teacher/view', (req, res) => {
    try {
      const room = getRoomOrThrow(codeParam(req));
      if (!hasAdminPassword(req, options.getAdminPassword?.())) {
        throw new PkRoomError(401, 'UNAUTHORIZED', '教师密码不正确');
      }
      res.json({ room: toView(room, { asTeacher: true, sink }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  // 房主或教师开始；服务器记录统一结束时间和题目种子。
  router.post('/pk/rooms/:code/start', (req, res) => {
    try {
      const room = getRoomOrThrow(codeParam(req));
      const token = String(req.body?.token || '');
      const isAdmin = hasAdminPassword(req, options.getAdminPassword?.());
      let isHost = false;
      if (token) {
        try {
          isHost = findPlayer(room, token).isHost;
        } catch {
          if (!isAdmin) throw new PkRoomError(403, 'PK_TOKEN_INVALID', '房间身份无效，请重新进入房间');
        }
      }
      if (!isHost && !isAdmin) throw new PkRoomError(403, 'PK_NOT_HOST', '只有房主或老师可以开始对战');
      if (room.players.length < PK_MIN_START_PLAYERS) {
        throw new PkRoomError(409, 'PK_ROOM_NOT_READY', `至少 ${PK_MIN_START_PLAYERS} 名学生才能开始`);
      }
      if (room.status !== 'waiting') throw new PkRoomError(409, 'PK_ROOM_STARTED', '对战已经开始');

      const now = Date.now();
      room.status = 'playing';
      room.startedAt = now;
      room.endsAt = now + PK_BASE_TIME_MS[room.group];
      room.seed = randomUUID();
      room.persisted = false;
      const selfToken = isHost ? room.hostToken : undefined;
      res.json({ room: toView(room, { selfToken, asTeacher: isAdmin && !isHost, sink }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  // 教师强制结束 / 收卷。
  router.post('/pk/rooms/:code/finish', (req, res) => {
    try {
      const room = getRoomOrThrow(codeParam(req));
      const token = String(req.body?.token || '');
      const isAdmin = hasAdminPassword(req, options.getAdminPassword?.());
      let isHost = false;
      if (token) {
        try {
          isHost = findPlayer(room, token).isHost;
        } catch {
          if (!isAdmin) throw new PkRoomError(403, 'PK_TOKEN_INVALID', '房间身份无效');
        }
      }
      if (!isHost && !isAdmin) throw new PkRoomError(403, 'PK_NOT_HOST', '只有房主或老师可以结束对战');
      finishRoom(room, Date.now(), sink);
      const selfToken = isHost ? room.hostToken : undefined;
      res.json({ room: toView(room, { selfToken, asTeacher: isAdmin && !isHost, sink }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  // 学生上报自己的分数/进度/完成状态。
  router.post('/pk/rooms/:code/progress', (req, res) => {
    try {
      const room = getRoomOrThrow(codeParam(req));
      const token = String(req.body?.token || '');
      const { player } = findPlayer(room, token);
      freezeIfExpired(room, Date.now(), sink);

      const body = req.body || {};
      if (typeof body.scoreTenths !== 'undefined') {
        player.scoreTenths = clampInt(body.scoreTenths, 0, 1000, player.scoreTenths);
      }
      if (typeof body.answeredCount !== 'undefined') {
        player.answeredCount = clampInt(body.answeredCount, 0, PK_QUESTION_COUNT, player.answeredCount);
      }
      if (typeof body.index !== 'undefined') {
        player.index = clampInt(body.index, 0, PK_QUESTION_COUNT, player.index);
      }
      if (typeof body.finished === 'boolean') player.finished = body.finished;
      player.connected = true;
      player.updatedAt = Date.now();

      if (room.status === 'playing' && room.players.every(p => p.finished)) {
        finishRoom(room, Date.now(), sink);
      }

      res.json({ room: toView(room, { selfToken: token, sink }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  // 主动离开：等待大厅房主离开关闭房间，其他学生移除；对局中离开则冻结成绩。
  router.post('/pk/rooms/:code/leave', (req, res) => {
    try {
      const code = codeParam(req);
      const room = rooms.get(code);
      if (!room) {
        res.json({ ok: true });
        return;
      }
      const token = String(req.body?.token || '');
      let isHost = false;
      let player: PkPlayer | undefined;
      try {
        const found = findPlayer(room, token);
        isHost = found.isHost;
        player = found.player;
      } catch {
        res.json({ ok: true });
        return;
      }

      if (isHost) {
        rooms.delete(code);
        res.json({ ok: true });
        return;
      }

      if (player) {
        if (room.status === 'waiting') {
          room.players = room.players.filter(p => p.token !== token);
        } else {
          if (room.status === 'playing') player.finished = true;
          player.connected = false;
          player.updatedAt = Date.now();
          if (room.status === 'playing' && room.players.every(p => p.finished)) {
            finishRoom(room, Date.now(), sink);
          }
        }
      }
      res.json({ ok: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
