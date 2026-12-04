import { useEffect, useReducer, useRef, useState } from 'react';
import { ArrowLeft, Clock, Loader2, Trophy } from 'lucide-react';
import questionsData from '../data/questions.json';
import { scoreWithAI } from '../services/aiScoring';
import type { PKMatchResult, PKPlayer, Question } from '../types';
import {
  canPKSubmit,
  createPKDecks,
  createPKMatchState,
  getPKAnswerKeys,
  getPKMatchResult,
  isPKPaused,
  isPKTextQuestion,
  PK_PLAYERS,
  PK_RULES,
  reducePKMatch
} from './pkQuizState';
import type { PKAction, PKGroup, PKMatchState } from './pkQuizState';

const TIMER_INTERVAL_MS = 200;
const SCORING_TIMEOUT_MS = 20_000;

const sideStyles = {
  left: {
    label: '左方',
    border: 'border-sky-400/30',
    text: 'text-sky-200',
    selected: 'border-sky-300/80 bg-sky-500/25',
    button: 'bg-sky-600 hover:bg-sky-500'
  },
  right: {
    label: '右方',
    border: 'border-rose-400/30',
    text: 'text-rose-200',
    selected: 'border-rose-300/80 bg-rose-500/25',
    button: 'bg-rose-700 hover:bg-rose-600'
  }
};

const typeLabels: Partial<Record<Question['type'], string>> = {
  single: '单选题',
  multiple: '多选题',
  boolean: '判断题',
  fill_in_the_blanks: '填空题',
  short_answer: '简答题'
};

interface PKQuizProps {
  group: PKGroup;
  onFinish: (result: PKMatchResult) => void;
  onExit: () => void;
}

interface ScoreRequest {
  questionId: string;
  timer: number;
  settled: boolean;
}

type PlayerAction =
  | { type: 'select'; value: string }
  | { type: 'write'; value: string }
  | { type: 'submit' };

function showTime(milliseconds: number): string {
  const seconds = Math.ceil(milliseconds / 1_000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function PlayerPanel({
  side,
  match,
  onAction
}: {
  side: PKPlayer;
  match: PKMatchState;
  onAction: (side: PKPlayer, questionId: string, action: PlayerAction) => void;
}) {
  const turn = match.turns[side];
  const sideStyle = sideStyles[side];
  const questions = match.decks[side];
  const question = questions[turn.index];
  const paused = isPKPaused(match, side);
  const finished = turn.phase === 'finished';
  const locked = paused || turn.phase !== 'answering';
  const textQuestion = isPKTextQuestion(question);
  const isScoring = turn.phase === 'scoring';
  const feedback = turn.feedback;
  const options: [string, string][] = question?.type === 'boolean'
    ? [['对', '正确'], ['错', '错误']]
    : Object.entries(question?.options ?? {});
  const status = finished
    ? turn.baseRemainingMs === 0 ? '基础时间已用完' : '已完成答题'
    : paused ? '对方正在答文字题，本方暂停'
      : isScoring ? '正在评分'
        : feedback ? '本题获得 ' + feedback.points + ' 分' : null;

  return (
    <section
      aria-label={sideStyle.label}
      className={'flex min-w-0 flex-col rounded-2xl border bg-slate-950/60 text-white lg:min-h-0 ' + sideStyle.border}
    >
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-white/10 px-4 py-4 sm:px-5">
        <div>
          <h2 className={'text-lg font-bold ' + sideStyle.text}>{sideStyle.label}</h2>
          <p className="mt-1 text-sm text-white/70">
            {finished ? '已提交 ' + turn.answeredCount + ' / ' + questions.length + ' 题' : '第 ' + (turn.index + 1) + ' / ' + questions.length + ' 题'}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2 sm:gap-x-6">
          <div>
            <p className="text-xs text-white/70">基础时间</p>
            <p className="mt-1 font-mono text-lg font-semibold tabular-nums">{showTime(turn.baseRemainingMs)}</p>
          </div>
          {textQuestion && !finished && (
            <div>
              <p className="text-xs text-white/70">专项限时</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-200">
                {turn.phase === 'answering' && turn.turnRemainingMs !== null ? showTime(turn.turnRemainingMs) : '—'}
              </p>
            </div>
          )}
          <div>
            <p className="text-xs text-white/70">当前得分</p>
            <p className={'mt-1 font-mono text-lg font-semibold tabular-nums ' + sideStyle.text}>
              {turn.scoreTenths / 10}<span className="ml-1 text-xs text-white/60">/ 100</span>
            </p>
          </div>
        </div>
      </header>

      {finished ? (
        <div className="flex min-h-36 flex-1 flex-col items-center justify-center gap-2 px-4 py-8 text-center">
          <p role="status" className="font-semibold">{status}</p>
          <p className="text-sm text-white/70">等待对方结束</p>
        </div>
      ) : question && (
        <>
          <div key={question.id} className="min-w-0 flex-1 px-4 py-4 sm:px-5 lg:min-h-0 lg:overflow-y-auto custom-scrollbar">
            <p className={'mb-2 text-sm font-semibold ' + sideStyle.text}>
              {typeLabels[question.type]} · {question.points} 分
            </p>
            <p className="mb-4 whitespace-pre-wrap break-words text-base font-medium leading-relaxed sm:text-lg">{question.question}</p>

            {textQuestion ? (
              question.type === 'short_answer' ? (
                <textarea
                  aria-label="输入答案"
                  value={turn.answers[0] ?? ''}
                  onChange={event => onAction(side, question.id, { type: 'write', value: event.target.value })}
                  disabled={locked}
                  placeholder="写下你的回答"
                  rows={4}
                  className="min-h-24 w-full resize-y rounded-xl border border-white/20 bg-black/25 px-3 py-2 text-base outline-none placeholder:text-white/50 focus-visible:ring-2 focus-visible:ring-sky-300 disabled:opacity-70"
                />
              ) : (
                <input
                  aria-label="输入答案"
                  value={turn.answers[0] ?? ''}
                  onChange={event => onAction(side, question.id, { type: 'write', value: event.target.value })}
                  disabled={locked}
                  placeholder="输入填空答案"
                  className="w-full rounded-xl border border-white/20 bg-black/25 px-3 py-2 text-base outline-none placeholder:text-white/50 focus-visible:ring-2 focus-visible:ring-sky-300 disabled:opacity-70"
                />
              )
            ) : (
              <div className="space-y-2">
                {options.map(([value, label]) => {
                  const selected = turn.answers.includes(value);
                  const correct = feedback && getPKAnswerKeys(question).includes(value);
                  const color = correct
                    ? 'border-emerald-400/70 bg-emerald-500/20'
                    : selected && feedback ? 'border-amber-400/70 bg-amber-500/15'
                      : selected ? sideStyle.selected : 'border-white/15 bg-white/5 enabled:hover:bg-white/10';

                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={selected}
                      disabled={locked}
                      onClick={() => onAction(side, question.id, { type: 'select', value })}
                      className={'flex min-h-11 w-full min-w-0 items-start gap-3 rounded-xl border px-3 py-2 text-left leading-relaxed transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ' + color}
                    >
                      {question.type !== 'boolean' && <span className="shrink-0 font-semibold text-white/70">{value}</span>}
                      <span className="min-w-0 whitespace-pre-wrap break-words">{label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <footer className="border-t border-white/10 px-4 py-3 sm:px-5">
            {status && (
              <div role="status" className="mb-2 flex min-w-0 items-start gap-2 text-sm text-white/80">
                {isScoring && <Loader2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />}
                <span className="min-w-0 break-words">{status}{feedback?.message && ' · ' + feedback.message}</span>
              </div>
            )}
            <button
              type="button"
              disabled={locked || !canPKSubmit(turn, question)}
              onClick={() => onAction(side, question.id, { type: 'submit' })}
              className={'min-h-11 w-full rounded-xl px-4 py-2 font-semibold text-white transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-45 ' + sideStyle.button}
            >
              确认答案
            </button>
          </footer>
        </>
      )}
    </section>
  );
}

function PKRoom({ group, decks, onFinish, onExit }: PKQuizProps & { decks: PKMatchState['decks'] }) {
  const rules = PK_RULES[group];
  const [match, dispatch] = useReducer(reducePKMatch, decks, initialDecks =>
    createPKMatchState(initialDecks, rules.baseTimeMs, performance.now())
  );
  const active = useRef(true);
  const finishReported = useRef(false);
  const requests = useRef(new Map<PKPlayer, ScoreRequest>());
  const finished = PK_PLAYERS.every(side => match.turns[side].phase === 'finished');

  useEffect(() => {
    active.current = true;
    const pending = requests.current;
    return () => {
      active.current = false;
      for (const request of pending.values()) window.clearTimeout(request.timer);
      pending.clear();
    };
  }, []);

  useEffect(() => {
    if (finished) return;
    const timer = window.setInterval(() => {
      if (active.current) dispatch({ type: 'tick', at: performance.now() });
    }, TIMER_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [finished]);

  useEffect(() => {
    for (const side of PK_PLAYERS) {
      const turn = match.turns[side];
      const question = match.decks[side][turn.index];
      if (!active.current || turn.phase !== 'scoring' || !question) continue;
      if (requests.current.get(side)?.questionId === question.id) continue;

      const settle = (points: number, message?: string) => {
        const request = requests.current.get(side);
        if (!active.current || !request || request.questionId !== question.id || request.settled) return;

        request.settled = true;
        window.clearTimeout(request.timer);
        dispatch({ type: 'score', side, questionId: question.id, points, message, at: performance.now() });
      };

      // 等待超时后恢复比赛，迟到的评分不会写入后续题目或已结束的对局。
      const timer = window.setTimeout(() => settle(0, '评分等待超时，本题记 0 分'), SCORING_TIMEOUT_MS);
      requests.current.set(side, { questionId: question.id, timer, settled: false });
      void scoreWithAI(question.question, String(question.answer), turn.answers[0] ?? '', question.points)
        .then(result => settle(result.score, result.feedback))
        .catch(() => settle(0, '评分暂时不可用，本题记 0 分'));
    }
  }, [match]);

  useEffect(() => {
    if (!active.current || finishReported.current || !finished) return;
    const result = getPKMatchResult(match);
    if (!result) return;

    finishReported.current = true;
    onFinish(result);
  }, [finished, match, onFinish]);

  const handlePlayerAction = (side: PKPlayer, questionId: string, action: PlayerAction) => {
    if (!active.current) return;
    const nextAction: PKAction = { ...action, side, questionId, at: performance.now() };
    dispatch(nextAction);
  };

  const handleExit = () => {
    active.current = false;
    onExit();
  };

  return (
    <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-3 text-white">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-slate-950/55 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold sm:text-2xl">
            <Trophy aria-hidden="true" className="h-5 w-5 shrink-0 text-amber-300 sm:h-6 sm:w-6" />
            {rules.title}
          </h1>
          <p className="mt-1 flex items-center gap-1.5 text-xs leading-relaxed text-white/75 sm:text-sm">
            <Clock aria-hidden="true" className="h-4 w-4 shrink-0" />
            填空 60 秒，简答 5 分钟。对方答文字题时，本方选择题和判断题暂停。
          </p>
        </div>
        <button
          type="button"
          onClick={handleExit}
          className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-white/20 px-3 text-sm font-semibold transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          退出对战
        </button>
      </header>
      <div className="grid min-h-0 min-w-0 flex-1 content-start gap-3 overflow-y-auto custom-scrollbar lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
        {PK_PLAYERS.map(side => <PlayerPanel key={side} side={side} match={match} onAction={handlePlayerAction} />)}
      </div>
    </div>
  );
}

function PKGroupRoom(props: PKQuizProps) {
  const [decks] = useState(() => createPKDecks(questionsData as Question[], props.group));
  if (decks) return <PKRoom {...props} decks={decks} />;

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center text-white">
      <h1 className="text-xl font-bold">{PK_RULES[props.group].title}</h1>
      <p role="alert">当前题库不足以生成两套完整且互不重复的试题。</p>
      <button type="button" onClick={props.onExit} className="rounded-xl border border-white/30 px-4 py-2 hover:bg-white/10">
        返回
      </button>
    </div>
  );
}

export default function PKQuiz(props: PKQuizProps) {
  return <PKGroupRoom key={props.group} {...props} />;
}
