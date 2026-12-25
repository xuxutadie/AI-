import type { PKMatchResult, PKPlayer, Question } from '../types';
import { calculateFillInBlanksScore } from '../services/fillInScoring';
import { calculateShortAnswerScore } from '../services/shortAnswerScoring';

export const PK_PLAYERS = ['left', 'right'] as const;
export type PKGroup = 'primary' | 'junior';

export const PK_RULES = {
  primary: { title: '小学组 PK 赛', baseTimeMs: 30 * 60_000 },
  junior: { title: '初中组 PK 赛', baseTimeMs: 20 * 60_000 }
};

const questionPlan = [
  { type: 'single', quantity: 10, points: 2 },
  { type: 'multiple', quantity: 10, points: 2 },
  { type: 'boolean', quantity: 10, points: 2 },
  { type: 'fill_in_the_blanks', quantity: 10, points: 2 },
  { type: 'short_answer', quantity: 2, points: 10 }
] as const;

type PKDecks = Record<PKPlayer, Question[]>;
type PlayerPhase = 'answering' | 'feedback' | 'finished';
type RunningClock = 'baseRemainingMs' | 'turnRemainingMs';

interface Feedback {
  points: number;
}

export interface PKTurn {
  index: number;
  phase: PlayerPhase;
  answers: string[];
  scoreTenths: number;
  answeredCount: number;
  baseRemainingMs: number;
  turnRemainingMs: number | null;
  feedback: Feedback | null;
}

export interface PKMatchState {
  decks: PKDecks;
  turns: Record<PKPlayer, PKTurn>;
  clockAt: number;
}

type QuestionAction =
  | { type: 'select'; value: string }
  | { type: 'write'; value: string }
  | { type: 'submit' };

export type PKAction =
  | { type: 'tick'; at: number }
  | (QuestionAction & { side: PKPlayer; questionId: string; at: number });

function shuffle<T>(items: T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function normalizeBoolean(answer: string): string {
  const normalized = answer.trim().toLowerCase();
  if (['true', '正确', '√', '对'].includes(normalized)) return '对';
  if (['false', '错误', '×', '错'].includes(normalized)) return '错';
  return '';
}

export function getPKAnswerKeys(question: Question): string[] {
  if (question.type === 'boolean') {
    return [normalizeBoolean(String(question.answer))].filter(Boolean);
  }
  return Array.isArray(question.answer) ? question.answer : [question.answer];
}

function isUsableQuestion(question: Question): boolean {
  const answers = getPKAnswerKeys(question);
  if (question.type === 'single' || question.type === 'multiple') {
    return answers.length > 0 && answers.every(answer => Boolean(question.options?.[answer]));
  }
  return answers.some(answer => answer.trim().length > 0);
}

export function createPKDecks(
  bank: Question[],
  group: PKGroup,
  random = Math.random
): PKDecks | null {
  const pool = bank.filter(question => question.group === group);
  const decks: PKDecks = { left: [], right: [] };
  const usedText = new Set<string>();
  const usedIds = new Set<string>();

  // 两侧从同一个去重后的题池中抽取，并按一致的题型顺序追加。
  for (const { type, quantity, points } of questionPlan) {
    const candidates = shuffle(pool.filter(question => question.type === type), random);
    const selected: Question[] = [];
    for (const question of candidates) {
      const text = question.question.normalize('NFKC').replace(/\s+/g, '');
      if (!text || usedText.has(text) || usedIds.has(question.id) || !isUsableQuestion(question)) continue;

      usedText.add(text);
      usedIds.add(question.id);
      selected.push({ ...question, points });
      if (selected.length === quantity * 2) break;
    }

    if (selected.length !== quantity * 2) return null;
    decks.left.push(...selected.slice(0, quantity));
    decks.right.push(...selected.slice(quantity));
  }

  return decks;
}

// 把房间种子字符串稳定映射成 32 位随机种子（两台设备生成同一套题）。
function hashRoomSeed(seed: string): number {
  let hash = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    hash = Math.imul(hash ^ seed.charCodeAt(i), 3432918353);
    hash = (hash << 13) | (hash >>> 19);
  }
  return hash >>> 0;
}

function seededRandom(seed: string): () => number {
  let a = hashRoomSeed(seed);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 联网 PK：按房间种子生成单套共享试题（题序、选项顺序两端一致）。
 * 题量与本机 PK 每一方相同：10 单选/10 多选/10 判断/10 填空/2 简答。
 */
export function createPKSharedDeck(
  bank: Question[],
  group: PKGroup,
  seed: string
): Question[] | null {
  const random = seededRandom(seed);
  const pool = bank.filter(question => question.group === group);
  const deck: Question[] = [];
  const usedText = new Set<string>();
  const usedIds = new Set<string>();

  for (const { type, quantity, points } of questionPlan) {
    const candidates = shuffle(pool.filter(question => question.type === type), random);
    let picked = 0;
    for (const question of candidates) {
      const text = question.question.normalize('NFKC').replace(/\s+/g, '');
      if (!text || usedText.has(text) || usedIds.has(question.id) || !isUsableQuestion(question)) continue;

      usedText.add(text);
      usedIds.add(question.id);
      deck.push({ ...question, points });
      picked += 1;
      if (picked === quantity) break;
    }
    if (picked !== quantity) return null;
  }

  return deck;
}

export function isPKTextQuestion(question?: Question): boolean {
  return question?.type === 'fill_in_the_blanks' || question?.type === 'short_answer';
}

function textTimeLimit(question?: Question): number | null {
  if (question?.type === 'fill_in_the_blanks') return 60_000;
  if (question?.type === 'short_answer') return 300_000;
  return null;
}

export function createPKMatchState(decks: PKDecks, baseTimeMs: number, clockAt: number): PKMatchState {
  const initialTurn = (side: PKPlayer): PKTurn => ({
    index: 0,
    phase: decks[side].length > 0 ? 'answering' : 'finished',
    answers: [],
    scoreTenths: 0,
    answeredCount: 0,
    baseRemainingMs: baseTimeMs,
    turnRemainingMs: textTimeLimit(decks[side][0]),
    feedback: null
  });

  return { decks, turns: { left: initialTurn('left'), right: initialTurn('right') }, clockAt };
}

export function isPKPaused(state: PKMatchState, side: PKPlayer): boolean {
  const otherSide = side === 'left' ? 'right' : 'left';
  const activeTurn = state.turns[side];
  const otherTurn = state.turns[otherSide];

  return activeTurn.phase === 'answering' &&
    otherTurn.phase !== 'finished' &&
    !isPKTextQuestion(state.decks[side][activeTurn.index]) &&
    isPKTextQuestion(state.decks[otherSide][otherTurn.index]);
}

export function canPKSubmit(turn: PKTurn, question: Question): boolean {
  return turn.phase === 'answering' && (turn.answers.length > 0 || isPKTextQuestion(question));
}

function activeClock(state: PKMatchState, side: PKPlayer): RunningClock | null {
  const turn = state.turns[side];
  if (turn.phase === 'feedback') return 'turnRemainingMs';
  if (turn.phase !== 'answering' || isPKPaused(state, side)) return null;
  return turn.turnRemainingMs === null ? 'baseRemainingMs' : 'turnRemainingMs';
}

function scoreObjective(question: Question, answers: string[]): number {
  if (question.type === 'fill_in_the_blanks') {
    return calculateFillInBlanksScore(question, answers[0] ?? '');
  }

  const correct = getPKAnswerKeys(question);
  return answers.length === correct.length && answers.every(answer => correct.includes(answer))
    ? question.points
    : 0;
}

function setFeedback(turn: PKTurn, question: Question, points: number): PKTurn {
  const safePoints = Number.isFinite(points) ? Math.max(0, Math.min(question.points, points)) : 0;
  const earnedTenths = Math.round(safePoints * 10);

  return {
    ...turn,
    phase: 'feedback',
    scoreTenths: turn.scoreTenths + earnedTenths,
    turnRemainingMs: earnedTenths > 0 ? 500 : 1_000,
    feedback: { points: earnedTenths / 10 }
  };
}

function submitTurn(turn: PKTurn, question: Question): PKTurn {
  const submitted = {
    ...turn,
    answeredCount: turn.answeredCount + 1
  };

  const points = question.type === 'short_answer'
    ? calculateShortAnswerScore(turn.answers[0] ?? '', String(question.answer), question.points)
    : scoreObjective(question, turn.answers);
  return setFeedback(submitted, question, points);
}

function finishTurn(turn: PKTurn): PKTurn {
  return { ...turn, phase: 'finished', answers: [], turnRemainingMs: null, feedback: null };
}

function elapseTurn(turn: PKTurn, deck: Question[], clock: RunningClock | null, elapsed: number): PKTurn {
  if (clock === null) return turn;
  const remaining = (turn[clock] ?? 0) - elapsed;
  if (remaining > 0) return { ...turn, [clock]: remaining };
  if (clock === 'baseRemainingMs') return finishTurn({ ...turn, baseRemainingMs: 0 });

  if (turn.phase === 'feedback') {
    const nextIndex = turn.index + 1;
    const advanced = { ...turn, index: nextIndex, answers: [], feedback: null };
    return nextIndex >= deck.length
      ? finishTurn(advanced)
      : { ...advanced, phase: 'answering', turnRemainingMs: textTimeLimit(deck[nextIndex]) };
  }

  return submitTurn({ ...turn, turnRemainingMs: 0 }, deck[turn.index]);
}

function advanceClock(state: PKMatchState, at: number): PKMatchState {
  if (at <= state.clockAt) return state;
  let elapsed = at - state.clockAt;
  let next = state;

  // 按最近的时间边界推进。即使浏览器暂停计时回调，两侧也不会把等待时间错误扣掉。
  while (elapsed > 0) {
    const leftClock = activeClock(next, 'left');
    const rightClock = activeClock(next, 'right');
    if (!leftClock && !rightClock) break;

    const leftRemaining = leftClock ? next.turns.left[leftClock] ?? 0 : Infinity;
    const rightRemaining = rightClock ? next.turns.right[rightClock] ?? 0 : Infinity;
    const step = Math.min(elapsed, leftRemaining, rightRemaining);

    next = {
      ...next,
      turns: {
        left: elapseTurn(next.turns.left, state.decks.left, leftClock, step),
        right: elapseTurn(next.turns.right, state.decks.right, rightClock, step)
      }
    };
    elapsed -= step;
  }

  return { ...next, clockAt: at };
}

export function reducePKMatch(state: PKMatchState, action: PKAction): PKMatchState {
  const next = advanceClock(state, action.at);
  if (action.type === 'tick') return next;

  const { side } = action;
  const turn = next.turns[side];
  const question = next.decks[side][turn.index];
  if (!question || question.id !== action.questionId) return next;

  if (turn.phase !== 'answering' || isPKPaused(next, side)) return next;

  let updatedTurn: PKTurn;
  if (action.type === 'submit') {
    if (!canPKSubmit(turn, question)) return next;
    updatedTurn = submitTurn(turn, question);
  } else if (action.type === 'write') {
    if (!isPKTextQuestion(question)) return next;
    updatedTurn = { ...turn, answers: [action.value] };
  } else {
    const available = question.type === 'boolean'
      ? ['对', '错'].includes(action.value)
      : Boolean(question.options?.[action.value]);
    if (!available) return next;

    const selected = turn.answers.includes(action.value);
    const answers = question.type === 'multiple'
      ? selected ? turn.answers.filter(answer => answer !== action.value) : [...turn.answers, action.value]
      : [action.value];
    updatedTurn = { ...turn, answers };
  }

  return { ...next, turns: { ...next.turns, [side]: updatedTurn } };
}

export interface PKProgressSnapshot {
  index: number;
  answers: string[];
  scoreTenths: number;
  answeredCount: number;
  finished: boolean;
}

// 联网模式：用共享题卷初始化本机状态，并可按刷新前保存的进度快照恢复。
// 总剩余时间以服务器结束时间校准；单题计时在恢复时重新给满，避免刷新误判超时。
export function createOnlineMatchState(
  deck: Question[],
  baseRemainingMs: number,
  snapshot?: PKProgressSnapshot | null,
  at: number = performance.now()
): PKMatchState {
  const safeBase = Math.max(0, baseRemainingMs);
  const state = createPKMatchState({ left: deck, right: deck }, safeBase, at);
  // 联网模式只驱动 left；right 占位并结束，解除同屏引擎的互相暂停。
  state.turns.right.phase = 'finished';

  if (snapshot) {
    const total = deck.length;
    const index = Number.isFinite(snapshot.index)
      ? Math.max(0, Math.min(total, Math.round(snapshot.index)))
      : 0;
    const finished = Boolean(snapshot.finished) || index >= total;
    state.turns.left = {
      ...state.turns.left,
      index: finished ? total : index,
      answers: finished ? [] : Array.isArray(snapshot.answers) ? snapshot.answers.slice(0, 20) : [],
      scoreTenths: Number.isFinite(snapshot.scoreTenths)
        ? Math.max(0, Math.min(1000, Math.round(snapshot.scoreTenths)))
        : 0,
      answeredCount: Number.isFinite(snapshot.answeredCount)
        ? Math.max(0, Math.min(total, Math.round(snapshot.answeredCount)))
        : 0,
      phase: finished ? 'finished' : 'answering',
      baseRemainingMs: safeBase,
      turnRemainingMs: finished ? null : textTimeLimit(deck[index]),
      feedback: null
    };
  }

  return state;
}

export function getPKMatchResult(state: PKMatchState): PKMatchResult | null {
  const { left, right } = state.turns;
  if (left.phase !== 'finished' || right.phase !== 'finished') return null;

  const scores = { left: left.scoreTenths / 10, right: right.scoreTenths / 10 };
  return {
    winner: scores.left === scores.right ? 'draw' : scores.left > scores.right ? 'left' : 'right',
    scores,
    answeredCounts: { left: left.answeredCount, right: right.answeredCount }
  };
}
