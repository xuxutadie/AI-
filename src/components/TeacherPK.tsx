import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Crown,
  Download,
  Loader2,
  Lock,
  MonitorPlay,
  XCircle,
  RefreshCw,
  Trophy,
  Users,
  WifiOff
} from 'lucide-react';
import {
  ApiRequestError,
  fetchTeacherPkRoom,
  finishPkRoom,
  startPkRoom
} from '../services/api';
import type { PkRoomView } from '../services/api';

const POLL_INTERVAL_MS = 2000;
const ADMIN_PASSWORD_KEY = 'ai_quiz_admin_password';
const QUESTION_COUNT = 42;

function showTime(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function exportCsv(room: PkRoomView) {
  const ranked = [...room.players].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const header = ['名次', '姓名', '分数', '答题数', '状态', '掉线'];
  const rows = ranked.map((p, i) => [
    String(i + 1),
    p.name,
    String(p.score ?? 0),
    String(p.answeredCount),
    p.finished ? '已交卷' : '答题中',
    p.connected ? '在线' : '掉线'
  ]);
  const metaRow = [
    `房间号 ${room.code}`,
    `学段 ${room.group === 'primary' ? '小学' : '初中'}`,
    `导出时间 ${new Date().toLocaleString()}`
  ];
  const lines: string[][] = [metaRow, header, ...rows];
  const csv = lines
    .map(cols => cols.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `PK成绩单_${room.code}_${Date.now()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export default function TeacherPK({ onExit, onBack }: { onExit: () => void; onBack?: () => void }) {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState(() => {
    try {
      return localStorage.getItem(ADMIN_PASSWORD_KEY) || '';
    } catch {
      return '';
    }
  });
  const [room, setRoom] = useState<PkRoomView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fatal, setFatal] = useState('');
  const enteredCode = useRef('');
  const enteredPassword = useRef('');

  useEffect(() => {
    if (!room || !enteredCode.current) return;
    let active = true;

    const poll = async () => {
      try {
        const data = await fetchTeacherPkRoom(enteredCode.current, enteredPassword.current);
        if (active) {
          setRoom(data.room);
          setError('');
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiRequestError && err.code === 'UNAUTHORIZED') {
          setError('教师密码不正确');
        }
      }
    };

    const timer = window.setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [room?.code]);

  const handleEnter = async () => {
    const normalized = code.trim().toUpperCase();
    if (normalized.length !== 6) {
      setError('请输入 6 位房间号');
      return;
    }
    if (!password) {
      setError('请输入后台管理密码');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await fetchTeacherPkRoom(normalized, password);
      enteredCode.current = normalized;
      enteredPassword.current = password;
      try {
        localStorage.setItem(ADMIN_PASSWORD_KEY, password);
      } catch {
        // ignore
      }
      setRoom(data.room);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'PK_ROOM_NOT_FOUND') {
        setFatal(err.message);
      } else {
        setError(err instanceof Error ? err.message : '进入失败');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    if (!room) return;
    setBusy(true);
    try {
      const data = await startPkRoom(room.code, { adminPassword: password });
      setRoom(data.room);
    } catch (err) {
      setError(err instanceof Error ? err.message : '开始失败');
    } finally {
      setBusy(false);
    }
  };

  const handleFinish = async () => {
    if (!room) return;
    if (!window.confirm('确定提前结束本局并收卷吗？结束后将公布名次并保存成绩。')) return;
    setBusy(true);
    try {
      const data = await finishPkRoom(room.code, { adminPassword: password });
      setRoom(data.room);
    } catch (err) {
      setError(err instanceof Error ? err.message : '结束失败');
    } finally {
      setBusy(false);
    }
  };

  if (fatal) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center text-white">
        <WifiOff className="h-10 w-10 text-amber-300" />
        <h1 className="text-xl font-bold">房间不存在</h1>
        <p className="max-w-sm text-sm text-white/70">{fatal}</p>
        <button type="button" onClick={onExit} className="rounded-xl border border-white/30 px-5 py-2.5 font-semibold hover:bg-white/10">
          返回
        </button>
      </div>
    );
  }

  // 入口：房间号 + 管理密码
  if (!room) {
    return (
      <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-y-auto py-4">
        <section className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-950/75 p-6 text-white sm:p-8">
          <button type="button" onClick={onBack ?? onExit} className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/70 hover:text-white">
            <ArrowLeft className="h-4 w-4" /> 返回
          </button>
          <h1 className="flex items-center gap-2 text-2xl font-black">
            <MonitorPlay className="h-6 w-6 text-emerald-300" />
            教师观战看板
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/70">
            输入学生房间号和后台管理密码，即可实时查看全班进度与分数；教师不占学生名额、不答题。
          </p>

          <label className="mt-5 block text-sm font-semibold text-white/80">房间号</label>
          <input
            value={code}
            onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            placeholder="6 位房间号"
            className="mt-1.5 w-full rounded-xl border border-white/20 bg-black/25 px-3 py-2.5 text-center font-mono text-lg font-bold tracking-[0.3em] outline-none placeholder:tracking-normal placeholder:font-normal placeholder:text-white/40 focus:ring-2 focus:ring-emerald-300"
          />

          <label className="mt-4 block text-sm font-semibold text-white/80">后台管理密码</label>
          <div className="relative mt-1.5">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') void handleEnter(); }}
              placeholder="与后台管理密码一致"
              className="w-full rounded-xl border border-white/20 bg-black/25 py-2.5 pl-9 pr-3 text-base outline-none placeholder:text-white/40 focus:ring-2 focus:ring-emerald-300"
            />
          </div>

          {error && <p role="alert" className="mt-3 text-sm font-medium text-rose-300">{error}</p>}

          <button
            type="button"
            disabled={busy}
            onClick={handleEnter}
            className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <MonitorPlay className="h-5 w-5" />}
            进入看板
          </button>
        </section>
      </div>
    );
  }

  const remainingMs = room.endsAt ? Math.max(0, room.endsAt - room.serverNow) : null;
  const ranked = [...room.players].sort((a, b) => {
    if (room.status === 'finished') return (b.score ?? 0) - (a.score ?? 0);
    if (a.finished !== b.finished) return a.finished ? 1 : -1;
    return b.answeredCount - a.answeredCount;
  });
  const finishedCount = room.players.filter(p => p.finished).length;

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col gap-3 text-white">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300/30 bg-slate-950/65 px-4 py-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-lg font-bold sm:text-xl">
            <MonitorPlay className="h-5 w-5 text-emerald-300" />
            教师看板 · {room.group === 'primary' ? '小学组' : '初中组'}
            <span className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-xs tracking-widest text-white/70">
              {room.code}
            </span>
          </h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-white/60">
            <span className="inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5" /> {room.players.length}/8 人
            </span>
            {room.status === 'playing' && (
              <>
                <span className="inline-flex items-center gap-1">
                  <Check className="h-3.5 w-3.5 text-emerald-300" /> 已交卷 {finishedCount}
                </span>
                {remainingMs !== null && (
                  <span className="inline-flex items-center gap-1 text-amber-200">
                    <Clock className="h-3.5 w-3.5" /> 剩余 {showTime(remainingMs)}
                  </span>
                )}
              </>
            )}
            {room.status === 'finished' && <span className="text-amber-200">本局已结束，成绩已保存</span>}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { enteredCode.current = ''; setRoom(null); }}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/20 px-3 text-sm font-semibold hover:bg-white/10"
          >
            <RefreshCw className="h-4 w-4" /> 换房间
          </button>
          {room.status === 'waiting' && (
            <button
              type="button"
              disabled={busy || room.players.length < 2}
              onClick={handleStart}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {room.players.length >= 2 ? '开始对战' : '至少 2 人'}
            </button>
          )}
          {room.status === 'playing' && (
            <button
              type="button"
              disabled={busy}
              onClick={handleFinish}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" /> 提前收卷
            </button>
          )}
          {room.status === 'finished' && (
            <button
              type="button"
              onClick={() => exportCsv(room)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-sm font-bold text-white hover:bg-sky-500"
            >
              <Download className="h-4 w-4" /> 导出 CSV
            </button>
          )}
          <button type="button" onClick={onExit} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/20 px-3 text-sm font-semibold hover:bg-white/10">
            返回首页
          </button>
        </div>
      </header>

      {error && <p role="alert" className="shrink-0 rounded-lg bg-rose-950/50 px-3 py-2 text-sm text-rose-200">{error}</p>}

      <div className="min-h-0 flex-1 overflow-y-auto pr-1 custom-scrollbar">
        {room.players.length === 0 ? (
          <div className="flex h-full items-center justify-center text-white/50">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" /> 等待学生加入…
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {ranked.map((player, index) => (
              <div
                key={`${player.name}-${index}`}
                className={
                  'rounded-2xl border p-4 ' +
                  (player.finished
                    ? 'border-emerald-300/30 bg-emerald-950/30'
                    : 'border-white/12 bg-slate-950/60')
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 font-bold">
                    {room.status === 'finished' && (
                      <span
                        className={
                          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-black ' +
                          (index === 0 ? 'bg-amber-400 text-slate-950' : 'bg-white/15 text-white/80')
                        }
                      >
                        {index + 1}
                      </span>
                    )}
                    {player.isHost && <Crown className="h-4 w-4 shrink-0 text-amber-300" />}
                    <span className="truncate">{player.name}</span>
                    {!player.connected && <WifiOff className="h-4 w-4 shrink-0 text-white/45" />}
                  </span>
                  {room.status === 'finished' ? (
                    <span className="shrink-0 font-mono text-xl font-black text-amber-200">
                      {player.score ?? 0}
                      <span className="ml-0.5 text-xs text-white/50">分</span>
                    </span>
                  ) : (
                    <span className={'shrink-0 text-xs font-semibold ' + (player.finished ? 'text-emerald-300' : 'text-sky-200')}>
                      {player.finished ? '已交卷' : `第 ${Math.min(player.index + 1, QUESTION_COUNT)} 题`}
                    </span>
                  )}
                </div>

                <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
                  <div
                    className={
                      'h-full rounded-full transition-all ' +
                      (player.finished ? 'bg-emerald-400' : 'bg-sky-400')
                    }
                    style={{ width: `${Math.min(100, (player.answeredCount / QUESTION_COUNT) * 100)}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-white/55">
                  <span>已答 {player.answeredCount}/{QUESTION_COUNT}</span>
                  {room.status !== 'waiting' && (
                    <span className="font-mono text-sm font-bold text-white/85">
                      {player.score ?? 0} 分
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {room.status === 'finished' && (
          <div className="mt-4 flex items-center justify-center gap-2 text-sm text-amber-200/90">
            <Trophy className="h-4 w-4" /> 成绩已在房间结束时统一保存到后台练习记录
          </div>
        )}
      </div>
    </div>
  );
}
