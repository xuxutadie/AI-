import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Crown,
  Loader2,
  LogOut,
  Swords,
  Trophy,
  Users,
  WifiOff
} from 'lucide-react';
import questionsData from '../data/questions.json';
import type { Question } from '../types';
import {
  canPKSubmit,
  createOnlineMatchState,
  createPKSharedDeck,
  getPKAnswerKeys,
  isPKTextQuestion,
  PK_RULES,
  reducePKMatch
} from './pkQuizState';
import type { PKAction, PKGroup, PKMatchState, PKProgressSnapshot } from './pkQuizState';
import {
  ApiRequestError,
  createPkRoom,
  fetchPkRoom,
  joinPkRoom,
  leavePkRoom,
  reportPkProgress,
  startPkRoom
} from '../services/api';
import type { PkIdentity, PkPublicPlayer, PkRoomView } from '../services/api';

const POLL_INTERVAL_MS = 2000;
const TIMER_INTERVAL_MS = 200;
const SESSION_KEY = 'pk_session_v2';
const QUESTION_COUNT = 42;

const typeLabels: Partial<Record<Question['type'], string>> = {
  single: '单选题',
  multiple: '多选题',
  boolean: '判断题',
  fill_in_the_blanks: '填空题',
  short_answer: '简答题'
};

function showTime(milliseconds: number): string {
  const seconds = Math.ceil(milliseconds / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

interface Session {
  code: string;
  token: string;
  name: string;
}

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    if (parsed.code && parsed.token) return parsed;
    return null;
  } catch {
    return null;
  }
}

function saveSession(session: Session) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // 隐私模式等场景忽略持久化失败。
  }
}

function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

function draftStorageKey(code: string, token: string, seed: string) {
  return `pk_draft_${code}_${token}_${seed}`;
}

function readDraft(key: string): PKProgressSnapshot | null {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as PKProgressSnapshot) : null;
  } catch {
    return null;
  }
}

interface OnlinePKProps {
  group: PKGroup;
  defaultName?: string;
  identity?: PkIdentity;
  onFinish?: () => void;
  onExit: () => void;
  onBack?: () => void;
}

function useSharedMatch(
  group: PKGroup,
  seed: string,
  remainingMs: number,
  draftKey: string
) {
  const deck = useMemo(
    () => createPKSharedDeck(questionsData as Question[], group, seed),
    [group, seed]
  );
  const initialDraft = useMemo(() => readDraft(draftKey), [draftKey]);

  const [match, dispatch] = useReducer(
    reducePKMatch,
    { deck, remainingMs, initialDraft },
    ({ deck: currentDeck, remainingMs: base, initialDraft: draft }) =>
      createOnlineMatchState(currentDeck ?? [], base, draft)
  );

  useEffect(() => {
    if (!deck) return;
    const timer = window.setInterval(() => {
      dispatch({ type: 'tick', at: performance.now() });
    }, TIMER_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [deck]);

  return { match, dispatch, deckReady: deck !== null };
}

// 学生端进度榜：只显示进度/交卷/掉线，不显示任何分数。
function ProgressBoard({ room }: { room: PkRoomView }) {
  const ordered = [...room.players].sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? 1 : -1;
    return b.answeredCount - a.answeredCount;
  });

  return (
    <div className="flex shrink-0 gap-2 overflow-x-auto pb-1 custom-scrollbar">
      {ordered.map((player, index) => (
        <div
          key={`${player.name}-${index}`}
          className={
            'flex min-w-[8.5rem] flex-1 items-center gap-2 rounded-xl border px-3 py-2 text-sm ' +
            (player.self
              ? 'border-sky-300/60 bg-sky-950/60 text-sky-100'
              : 'border-white/12 bg-slate-950/50 text-white/75')
          }
        >
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 truncate font-semibold">
              {player.isHost && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300" />}
              <span className="truncate">{player.name}</span>
              {player.self && <span className="shrink-0 text-xs text-sky-300">（我）</span>}
              {!player.connected && <WifiOff className="h-3.5 w-3.5 shrink-0 text-white/40" />}
            </span>
            <span className="mt-0.5 block text-xs text-white/55">
              {player.finished
                ? '已交卷'
                : `第 ${Math.min(player.index + 1, QUESTION_COUNT)} / ${QUESTION_COUNT} 题`}
            </span>
          </span>
          {player.finished && <Check className="h-4 w-4 shrink-0 text-emerald-300" />}
        </div>
      ))}
    </div>
  );
}

// 结束名次榜：仅在房间结束后展示所有人分数与名次。
function FinalBoard({
  room,
  selfName,
  onExit
}: {
  room: PkRoomView;
  selfName: string;
  onExit: () => void;
}) {
  const ranked = [...room.players].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const myRank = ranked.findIndex(p => p.self) + 1;

  return (
    <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-y-auto py-4">
      <section className="w-full max-w-lg rounded-2xl border border-amber-300/30 bg-slate-950/75 p-6 text-white sm:p-8">
        <div className="text-center">
          <Trophy className="mx-auto h-10 w-10 text-amber-300" />
          <h1 className="mt-2 text-2xl font-black">对战结束</h1>
          {myRank > 0 && (
            <p className="mt-1 text-sm text-amber-200">
              {selfName.trim() || '我'}，你的名次：第 {myRank} / {ranked.length} 名
            </p>
          )}
        </div>

        <div className="mt-6 space-y-2">
          {ranked.map((player, index) => (
            <div
              key={`${player.name}-${index}`}
              className={
                'flex items-center justify-between rounded-xl border px-4 py-3 ' +
                (player.self
                  ? 'border-sky-300/60 bg-sky-950/60'
                  : index === 0
                    ? 'border-amber-300/40 bg-amber-950/30'
                    : 'border-white/12 bg-white/5')
              }
            >
              <span className="flex min-w-0 items-center gap-2 font-semibold">
                <span
                  className={
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-black ' +
                    (index === 0
                      ? 'bg-amber-400 text-slate-950'
                      : index === 1
                        ? 'bg-slate-300 text-slate-950'
                        : index === 2
                          ? 'bg-amber-700 text-white'
                          : 'bg-white/10 text-white/70')
                  }
                >
                  {index + 1}
                </span>
                {player.isHost && <Crown className="h-4 w-4 shrink-0 text-amber-300" />}
                <span className="truncate">{player.name}</span>
                {player.self && <span className="text-xs text-sky-300">（我）</span>}
              </span>
              <span className="shrink-0 font-mono text-lg font-bold tabular-nums">
                {player.score ?? 0}
                <span className="ml-0.5 text-xs text-white/50">分</span>
              </span>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onExit}
          className="mt-6 min-h-11 w-full rounded-xl bg-sky-600 font-bold text-white transition-colors hover:bg-sky-500"
        >
          返回首页
        </button>
      </section>
    </div>
  );
}

interface MatchProps {
  group: PKGroup;
  name: string;
  room: PkRoomView;
  remainingMs: number;
  draftKey: string;
  onReport: (progress: {
    scoreTenths: number;
    answeredCount: number;
    index: number;
    finished: boolean;
  }) => void;
  onExit: () => void;
}

function OnlinePKMatch({ group, name, room, remainingMs, draftKey, onReport, onExit }: MatchProps) {
  const { match, dispatch, deckReady } = useSharedMatch(group, room.seed, remainingMs, draftKey);
  const turn: PKMatchState['turns']['left'] = match.turns.left;
  const question = match.decks.left[turn.index];
  const reportedSignature = useRef('');

  // 分数/进度变化时上报，并把答题草稿写入 sessionStorage 供刷新恢复。
  useEffect(() => {
    const signature = [
      turn.scoreTenths,
      turn.answeredCount,
      turn.index,
      turn.phase === 'finished'
    ].join('|');
    if (signature !== reportedSignature.current) {
      reportedSignature.current = signature;
      onReport({
        scoreTenths: turn.scoreTenths,
        answeredCount: turn.answeredCount,
        index: turn.index,
        finished: turn.phase === 'finished'
      });
    }

    try {
      const draft: PKProgressSnapshot = {
        index: turn.index,
        answers: turn.answers,
        scoreTenths: turn.scoreTenths,
        answeredCount: turn.answeredCount,
        finished: turn.phase === 'finished'
      };
      sessionStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {
      // ignore
    }
  }, [
    turn.scoreTenths,
    turn.answeredCount,
    turn.index,
    turn.answers,
    turn.phase,
    draftKey,
    onReport
  ]);

  const handleAction = (
    action: { type: 'select'; value: string } | { type: 'write'; value: string } | { type: 'submit' }
  ) => {
    if (!question) return;
    dispatch({ ...action, side: 'left', questionId: question.id, at: performance.now() } as PKAction);
  };

  if (!deckReady || !question) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center text-white">
        <h1 className="text-xl font-bold">{PK_RULES[group].title}</h1>
        <p role="alert" className="max-w-sm text-white/70">当前题库不足以生成完整试题，请联系老师。</p>
        <button type="button" onClick={onExit} className="rounded-xl border border-white/30 px-4 py-2 hover:bg-white/10">返回</button>
      </div>
    );
  }

  const textQuestion = isPKTextQuestion(question);
  const options: [string, string][] = question.type === 'boolean'
    ? [['对', '正确'], ['错', '错误']]
    : Object.entries(question.options ?? {});
  const locked = turn.phase !== 'answering';
  const feedback = turn.feedback;
  const selfFinished = turn.phase === 'finished';

  return (
    <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-3 text-white">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-slate-950/55 px-4 py-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-lg font-bold sm:text-xl">
            <Swords className="h-5 w-5 text-amber-300" />
            {PK_RULES[group].title}
            <span className="hidden rounded-md bg-white/10 px-2 py-0.5 font-mono text-xs tracking-widest text-white/70 sm:inline">
              {room.code}
            </span>
          </h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-white/60">
            <Clock className="h-3.5 w-3.5" />
            剩余 {showTime(turn.baseRemainingMs)}
            {textQuestion && turn.phase === 'answering' && turn.turnRemainingMs !== null && (
              <span className="text-amber-200">· 本题限时 {showTime(turn.turnRemainingMs)}</span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="rounded-xl border border-sky-300/30 bg-sky-950/40 px-4 py-2 text-right">
            <p className="text-[11px] text-sky-200/70">{name.trim() || '我'}</p>
            <p className="font-mono text-lg font-bold leading-tight text-sky-200">
              {turn.scoreTenths / 10}
              <span className="ml-0.5 text-xs text-white/50">分</span>
            </p>
          </div>
          <button type="button" onClick={onExit} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/20 px-3 text-sm font-semibold hover:bg-white/10">
            <LogOut className="h-4 w-4" /> 退出
          </button>
        </div>
      </header>

      <ProgressBoard room={room} />

      {selfFinished ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-white/15 bg-slate-950/60 text-center">
          <Loader2 className="h-9 w-9 animate-spin text-amber-300" />
          <p className="text-lg font-bold">你已交卷，等待其他同学完成…</p>
          <p className="text-sm text-white/60">所有人交卷、老师结束或时间到后自动公布名次</p>
        </div>
      ) : (
        <section className="flex min-h-0 flex-1 flex-col rounded-2xl border border-sky-400/30 bg-slate-950/60">
          <div className="min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5 custom-scrollbar">
            <p className="mb-2 text-sm font-semibold text-sky-200">
              {typeLabels[question.type]} · {question.points} 分 · 第 {turn.index + 1} 题
            </p>
            <p className="mb-4 whitespace-pre-wrap break-words text-base font-medium leading-relaxed sm:text-lg">
              {question.question}
            </p>

            {textQuestion ? (
              question.type === 'short_answer' ? (
                <textarea
                  aria-label="输入答案"
                  value={turn.answers[0] ?? ''}
                  onChange={e => handleAction({ type: 'write', value: e.target.value })}
                  disabled={locked}
                  placeholder="写下你的回答"
                  rows={4}
                  className="min-h-24 w-full resize-y rounded-xl border border-white/20 bg-black/25 px-3 py-2 text-base outline-none placeholder:text-white/50 focus:ring-2 focus:ring-sky-300 disabled:opacity-70"
                />
              ) : (
                <input
                  aria-label="输入答案"
                  value={turn.answers[0] ?? ''}
                  onChange={e => handleAction({ type: 'write', value: e.target.value })}
                  disabled={locked}
                  placeholder="填写答案，可用同义词"
                  className="w-full rounded-xl border border-white/20 bg-black/25 px-3 py-2 text-base outline-none placeholder:text-white/50 focus:ring-2 focus:ring-sky-300 disabled:opacity-70"
                />
              )
            ) : (
              <div className="space-y-2">
                {options.map(([value, label]) => {
                  const selected = turn.answers.includes(value);
                  const correct = feedback && getPKAnswerKeys(question).includes(value);
                  const color = correct
                    ? 'border-emerald-400/70 bg-emerald-500/20'
                    : selected && feedback
                      ? 'border-amber-400/70 bg-amber-500/15'
                      : selected
                        ? 'border-sky-300/80 bg-sky-500/25'
                        : 'border-white/15 bg-white/5 enabled:hover:bg-white/10';
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={selected}
                      disabled={locked}
                      onClick={() => handleAction({ type: 'select', value })}
                      className={`flex min-h-11 w-full items-start gap-3 rounded-xl border px-3 py-2 text-left leading-relaxed transition-colors disabled:cursor-default ${color}`}
                    >
                      {question.type !== 'boolean' && (
                        <span className="shrink-0 font-semibold text-white/70">{value}</span>
                      )}
                      <span className="min-w-0 whitespace-pre-wrap break-words">{label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <footer className="border-t border-white/10 px-4 py-3 sm:px-5">
            {feedback && (
              <div role="status" className="mb-2 text-sm text-white/80">
                本题获得 {feedback.points} 分
              </div>
            )}
            <button
              type="button"
              disabled={locked || !canPKSubmit(turn, question)}
              onClick={() => handleAction({ type: 'submit' })}
              className="min-h-11 w-full rounded-xl bg-sky-600 px-4 py-2 font-semibold text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              确认答案
            </button>
          </footer>
        </section>
      )}
    </div>
  );
}

export default function OnlinePK({
  group,
  defaultName,
  identity,
  onExit,
  onBack
}: OnlinePKProps) {
  const [name, setName] = useState(defaultName || '');
  const [joinCode, setJoinCode] = useState('');
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const [room, setRoom] = useState<PkRoomView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [fatal, setFatal] = useState('');
  const leaving = useRef(false);

  // 房间轮询。
  useEffect(() => {
    if (!session) return;
    let active = true;

    const poll = async () => {
      try {
        const data = await fetchPkRoom(session.code, session.token);
        if (active) {
          setRoom(data.room);
          setFatal('');
        }
      } catch (err) {
        if (!active) return;
        if (
          err instanceof ApiRequestError &&
          (err.code === 'PK_ROOM_NOT_FOUND' || err.code === 'PK_TOKEN_INVALID')
        ) {
          clearSession();
          setFatal(err.message);
        }
      }
    };

    poll();
    const timer = window.setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [session]);

  const handleCreate = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await createPkRoom({
        group,
        name: name.trim() || '房主',
        userId: identity?.userId,
        licenseCodeId: identity?.licenseCodeId
      });
      const next = { code: data.room.code, token: data.token, name: name.trim() || '房主' };
      saveSession(next);
      setSession(next);
      setRoom(data.room);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建房间失败');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 6) {
      setError('请输入 6 位房间号');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const finalName = name.trim() || '同学';
      const data = await joinPkRoom({
        code,
        name: finalName,
        userId: identity?.userId,
        licenseCodeId: identity?.licenseCodeId
      });
      const next = { code: data.room.code, token: data.token, name: finalName };
      saveSession(next);
      setSession(next);
      setRoom(data.room);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加入房间失败');
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    if (!session) return;
    setBusy(true);
    setError('');
    try {
      const data = await startPkRoom(session.code, { token: session.token });
      setRoom(data.room);
    } catch (err) {
      setError(err instanceof Error ? err.message : '开始失败');
    } finally {
      setBusy(false);
    }
  };

  const handleReport = async (progress: {
    scoreTenths: number;
    answeredCount: number;
    index: number;
    finished: boolean;
  }) => {
    if (!session) return;
    try {
      const data = await reportPkProgress(session.code, session.token, progress);
      setRoom(data.room);
    } catch {
      // 单次上报失败不打断答题，轮询会补齐。
    }
  };

  const handleExit = async () => {
    if (leaving.current) return;
    leaving.current = true;
    if (session) await leavePkRoom(session.code, session.token);
    clearSession();
    onExit();
  };

  const copyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  if (fatal) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center text-white">
        <WifiOff className="h-10 w-10 text-amber-300" />
        <h1 className="text-xl font-bold">房间已关闭或身份失效</h1>
        <p className="max-w-sm text-sm text-white/70">{fatal}</p>
        <button type="button" onClick={onExit} className="rounded-xl border border-white/30 px-5 py-2.5 font-semibold hover:bg-white/10">
          返回
        </button>
      </div>
    );
  }

  // 大厅：创建 / 加入
  if (!session || !room) {
    return (
      <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-y-auto py-4">
        <section className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-950/70 p-5 text-white sm:p-7">
          <button type="button" onClick={onBack ?? onExit} className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/70 hover:text-white">
            <ArrowLeft className="h-4 w-4" /> 返回对战方式
          </button>
          <h1 className="flex items-center gap-2 text-2xl font-black">
            <Swords className="h-6 w-6 text-amber-300" />
            多人联网 PK · {PK_RULES[group].title}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/70">
            最多 8 名同学各自用电脑加入同一房间，独立答题；答题时只能看到彼此进度，结束后统一公布名次。
          </p>

          <label className="mt-5 block text-sm font-semibold text-white/80">你的昵称</label>
          <input
            value={name}
            onChange={e => setName(e.target.value.slice(0, 12))}
            placeholder="例如：小明"
            className="mt-1.5 w-full rounded-xl border border-white/20 bg-black/25 px-3 py-2.5 text-base outline-none placeholder:text-white/40 focus:ring-2 focus:ring-sky-300"
          />

          <button
            type="button"
            disabled={busy}
            onClick={handleCreate}
            className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 font-bold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Crown className="h-5 w-5" />}
            创建房间（我是房主）
          </button>

          <div className="my-4 flex items-center gap-3 text-xs text-white/40">
            <span className="h-px flex-1 bg-white/10" />
            或输入房间号加入
            <span className="h-px flex-1 bg-white/10" />
          </div>

          <div className="flex gap-2">
            <input
              value={joinCode}
              onChange={e => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              placeholder="6 位房间号"
              className="min-w-0 flex-1 rounded-xl border border-white/20 bg-black/25 px-3 py-2.5 text-center font-mono text-lg font-bold tracking-[0.3em] outline-none placeholder:tracking-normal placeholder:font-normal placeholder:text-white/40 focus:ring-2 focus:ring-sky-300"
            />
            <button
              type="button"
              disabled={busy}
              onClick={handleJoin}
              className="shrink-0 rounded-xl bg-sky-600 px-5 font-bold text-white transition-colors hover:bg-sky-500 disabled:opacity-50"
            >
              加入
            </button>
          </div>

          {error && <p role="alert" className="mt-3 text-sm font-medium text-rose-300">{error}</p>}
        </section>
      </div>
    );
  }

  // 等待大厅
  if (room.status === 'waiting') {
    const isHost = room.isHost;
    return (
      <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-y-auto py-4">
        <section className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-950/70 p-6 text-center text-white sm:p-8">
          <p className="text-sm text-white/70">
            {isHost ? '把房间号告诉同学，至少 2 人即可开始（最多 8 人）' : '等待房主或老师开始对战'}
          </p>
          <button
            type="button"
            onClick={copyCode}
            className="mx-auto mt-4 flex items-center gap-3 rounded-2xl border border-dashed border-amber-300/50 bg-amber-950/30 px-6 py-4 transition-colors hover:bg-amber-950/50"
          >
            <span className="font-mono text-4xl font-black tracking-[0.25em] text-amber-200">{room.code}</span>
            {copied ? <Check className="h-5 w-5 text-emerald-300" /> : <Copy className="h-5 w-5 text-amber-200/70" />}
          </button>

          <div className="mt-6 space-y-2 text-left">
            {room.players.map((player: PkPublicPlayer, index) => (
              <div
                key={`${player.name}-${index}`}
                className={
                  'flex items-center justify-between rounded-xl border px-4 py-3 ' +
                  (player.self
                    ? 'border-sky-300/50 bg-sky-950/50'
                    : 'border-white/12 bg-white/5')
                }
              >
                <span className="flex min-w-0 items-center gap-2 font-semibold">
                  {player.isHost && <Crown className="h-4 w-4 shrink-0 text-amber-300" />}
                  <span className="truncate">{player.name}</span>
                  {player.self && <span className="text-xs text-sky-300">（我）</span>}
                </span>
                <span className="text-xs text-emerald-200/80">已就绪</span>
              </div>
            ))}
            {room.players.length < 8 && (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/5 px-4 py-3 text-sm text-white/45">
                <Users className="h-4 w-4" /> 等待同学输入房间号加入（{room.players.length}/8）
              </div>
            )}
          </div>

          {isHost ? (
            <button
              type="button"
              disabled={busy || room.players.length < 2}
              onClick={handleStart}
              className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Swords className="h-5 w-5" />}
              {room.players.length >= 2 ? `开始对战（${room.players.length} 人）` : '至少 2 人才能开始'}
            </button>
          ) : (
            <p className="mt-6 flex items-center justify-center gap-2 text-sm text-white/60">
              <Loader2 className="h-4 w-4 animate-spin" /> 开始后会自动进入答题
            </p>
          )}

          {error && <p role="alert" className="mt-3 text-sm font-medium text-rose-300">{error}</p>}
          <button type="button" onClick={handleExit} className="mt-4 inline-flex items-center gap-1.5 text-sm text-white/60 hover:text-white">
            <LogOut className="h-4 w-4" /> 离开房间
          </button>
        </section>
      </div>
    );
  }

  if (room.status === 'finished') {
    return <FinalBoard room={room} selfName={session.name} onExit={handleExit} />;
  }

  // playing：以服务器结束时间校准总倒计时。
  const remainingMs = room.endsAt
    ? Math.max(1000, room.endsAt - room.serverNow)
    : PK_RULES[group].baseTimeMs;
  const draftKey = draftStorageKey(session.code, session.token, room.seed);

  return (
    <OnlinePKMatch
      key={room.seed}
      group={group}
      name={session.name}
      room={room}
      remainingMs={remainingMs}
      draftKey={draftKey}
      onReport={handleReport}
      onExit={handleExit}
    />
  );
}
