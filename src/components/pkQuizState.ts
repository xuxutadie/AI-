import type { PKMatchResult, PKPlayer, Question } from '../types';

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
type PlayerPhase = 'answering' | 'scoring' | 'feedback' | 'finished';
type RunningClock = 'baseRemainingMs' | 'turnRemainingMs';

interface Feedback {
  points: number;
  message?: string;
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
  | { type: 'submit' }
  | { type: 'score'; points: number; message?: string };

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
  const normalizeText = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\u4e00-\u9fa5a-z0-9]/g, '');
  if (question.type === 'fill_in_the_blanks') {
    const answer = normalizeText(answers[0] ?? '');
    const accepted = String(question.answer).split(/[或/|,，]/).map(normalizeText).filter(Boolean);
    const fullReference = normalizeText(String(question.answer));
    return answer && (accepted.includes(answer) || fullReference === answer) ? question.points : 0;
  }

  const correct = getPKAnswerKeys(question);
  return answers.length === correct.length && answers.every(answer => correct.includes(answer))
    ? question.points
    : 0;
}

function setFeedback(turn: PKTurn, question: Question, points: number, message?: string): PKTurn {
  const safePoints = Number.isFinite(points) ? Math.max(0, Math.min(question.points, points)) : 0;
  const earnedTenths = Math.round(safePoints * 10);

  return {
    ...turn,
    phase: 'feedback',
    scoreTenths: turn.scoreTenths + earnedTenths,
    turnRemainingMs: earnedTenths > 0 ? 500 : 1_000,
    feedback: { points: earnedTenths / 10, message }
  };
}

function submitTurn(turn: PKTurn, question: Question): PKTurn {
  const submitted = {
    ...turn,
    answeredCount: turn.answeredCount + 1
  };

  if (question.type === 'short_answer' && turn.answers[0]?.trim()) {
    return { ...submitted, phase: 'scoring' };
  }
  const points = question.type === 'short_answer' ? 0 : scoreObjective(question, turn.answers);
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

  let updatedTurn: PKTurn;
  if (action.type === 'score') {
    if (turn.phase !== 'scoring') return next;
    updatedTurn = setFeedback(turn, question, action.points, action.message);
  } else {
    if (turn.phase !== 'answering' || isPKPaused(next, side)) return next;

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
  }
  return { ...next, turns: { ...next.turns, [side]: updatedTurn } };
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
