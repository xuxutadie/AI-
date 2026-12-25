// 时间统一使用 performance.now() 的毫秒值，切回普通模式时冻结整场战斗。
export const WALK_TIME = 50_000;
export const SHOT_TIME = 420;

export function visibleQuestionText(text: string) {
  return text.replace(/^\d+[.、：:]\s*/, '');
}

// 只计学生需要阅读的题干和情境。题号、空白和备选答案不计入字数。
export function readingBonus(text: string, scenario = '') {
  const length = Array.from((scenario + visibleQuestionText(text)).replace(/\s/g, '')).length;
  return Math.floor(Math.max(0, length - 50) / 10) * 10_000;
}

export interface Zombie {
  id: number;
  lane: number;
  startedAt: number;
  startProgress: number;
  arrivesAt: number;
  hp: number;
  maxHp: number;
}

export interface DefenseRound {
  phase: 'active' | 'paused' | 'lost' | 'won';
  stoppedAt: number;
  level: number;
  streak: number;
  correct: number;
  nextId: number;
  zombies: Zombie[];
  shot: { at: number; target: Zombie; lethal: boolean; formationSize: number } | null;
}

function spawn(id: number, lane: number, now: number, correct: number, bonus = 0): Zombie {
  const maxHp = 2 + Math.floor(correct / 10);
  return { id, lane, startedAt: now, startProgress: 0, arrivesAt: now + WALK_TIME + bonus, hp: maxHp, maxHp };
}

export function startDefense(now: number, bonus = 0): DefenseRound {
  return { phase: 'active', stoppedAt: now, level: 1, streak: 0, correct: 0, nextId: 2,
    zombies: [spawn(1, 0, now, 0, bonus)], shot: null };
}

export function nearestZombie(round: DefenseRound): Zombie {
  return round.zombies[0];
}

export function checkArrival(round: DefenseRound, now: number): DefenseRound {
  const deadline = nearestZombie(round).arrivesAt;
  if (round.phase !== 'active' || now < deadline) return round;
  return { ...round, phase: 'lost', stoppedAt: deadline };
}

export function walkProgress(zombie: Zombie, now: number) {
  const elapsed = Math.max(0, now - zombie.startedAt);
  const fraction = Math.min(1, elapsed / (zombie.arrivesAt - zombie.startedAt));
  return zombie.startProgress + (1 - zombie.startProgress) * fraction;
}

export function timeNextQuestion(round: DefenseRound, now: number, bonus: number): DefenseRound {
  const checked = checkArrival(round, now);
  if (checked.phase === 'lost' || checked.phase === 'won') return checked;
  // 暂停时也可能在普通模式答完一道题，切题应以暂停那一刻的位置为准。
  const startedAt = checked.phase === 'paused' ? checked.stoppedAt : now;
  return {
    ...checked,
    shot: null,
    zombies: checked.zombies.map(zombie => {
      const startProgress = walkProgress(zombie, startedAt);
      const remaining = (1 - startProgress) * WALK_TIME;
      return { ...zombie, startedAt, startProgress, arrivesAt: startedAt + remaining + bonus };
    }),
  };
}

export function pauseDefense(round: DefenseRound, now: number): DefenseRound {
  const checked = checkArrival(round, now);
  return checked.phase === 'active' ? { ...checked, phase: 'paused', stoppedAt: now } : checked;
}

export function resumeDefense(round: DefenseRound, now: number): DefenseRound {
  if (round.phase !== 'paused') return round;
  const pauseLength = now - round.stoppedAt;
  return { ...round, phase: 'active', shot: null,
    zombies: round.zombies.map(zombie => ({
      ...zombie, startedAt: zombie.startedAt + pauseLength, arrivesAt: zombie.arrivesAt + pauseLength,
    })) };
}

export function answerDefense(round: DefenseRound, correctAnswer: boolean, now: number, last = false): DefenseRound {
  const checked = checkArrival(round, now);
  if (checked.phase !== 'active') return checked;
  const next: DefenseRound = { ...checked, phase: last ? 'won' : 'active', stoppedAt: now,
    streak: correctAnswer ? checked.streak + 1 : 0 };
  if (!correctAnswer) return next;
  next.correct++;
  if (next.streak % 5 === 0) next.level++;
  const target = nearestZombie(checked);
  const hp = target.hp - next.level;
  next.shot = { at: now, target, lethal: hp <= 0, formationSize: checked.zombies.length };
  // 队列始终按出场时间排序，最前面的一只最先到达；击倒后从队尾补位。
  next.zombies = checked.zombies.slice();
  if (hp > 0) next.zombies[0] = { ...target, hp };
  else {
    next.zombies.shift();
    next.zombies.push(spawn(next.nextId++, target.lane, now, next.correct));
  }
  if (next.correct % 10 === 0) next.zombies.push(spawn(next.nextId++, next.zombies.length, now, next.correct));
  return next;
}
