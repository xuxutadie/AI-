import assert from 'node:assert/strict';
import test from 'node:test';
import { answerDefense, checkArrival, nearestZombie, pauseDefense, readingBonus, resumeDefense, startDefense, timeNextQuestion, walkProgress, WALK_TIME } from '../src/components/defenseRound';

test('第五次连对立即增加伤害，第十题额外出现一只僵尸', () => {
  let round = startDefense(0);
  for (let n = 1; n <= 10; n++) {
    const before = round;
    round = answerDefense(round, true, n * 900);
    assert.equal(round.correct, n);
    assert.equal(round.streak, n);
    assert.equal(round.level, 1 + Math.floor(n / 5));
    assert.equal(round.zombies.length, 1 + Math.floor(n / 10));
    assert.equal(round.shot?.target.id, nearestZombie(before).id);
    assert.equal(round.shot?.lethal, nearestZombie(before).hp <= round.level);
    assert.equal(before.correct, n - 1);
  }
  assert.equal(new Set(round.zombies.map(zombie => zombie.id)).size, 2);
});

test('错误答案断开连击，累计答对数和炮台等级保留', () => {
  let round = startDefense(0);
  for (let n = 1; n <= 7; n++) round = answerDefense(round, true, n * 1000);
  const after = answerDefense(round, false, 8000);
  assert.deepEqual([after.correct, after.streak, after.level], [7, 0, 2]);
  assert.equal(after.shot, round.shot);
  assert.deepEqual(after.zombies, round.zombies);
  let next = after;
  for (let n = 1; n <= 5; n++) next = answerDefense(next, true, 8000 + n * 1000);
  assert.deepEqual([next.correct, next.streak, next.level, next.zombies.length], [12, 5, 3, 2]);
});

test('僵尸行走满 50 秒才会到达炮台', () => {
  const round = startDefense(0);
  assert.equal(checkArrival(round, 49_999).phase, 'active');
  assert.equal(checkArrival(round, 50_000).phase, 'lost');
});

test('切到普通练习时冻结剩余路程，恢复后到达边界优先判负', () => {
  const paused = pauseDefense(startDefense(0), 15000);
  assert.equal(checkArrival(paused, 88888).phase, 'paused');
  const resumed = resumeDefense(paused, 90000);
  assert.equal(resumed.zombies[0].startedAt, 75000);
  const deadline = 75_000 + WALK_TIME;
  assert.equal(checkArrival(resumed, deadline - 1).phase, 'active');
  const lost = answerDefense(resumed, true, deadline, true);
  assert.deepEqual([lost.phase, lost.correct, lost.shot], ['lost', 0, null]);
  assert.equal(answerDefense(lost, true, deadline + 1000), lost);
  assert.equal(resumeDefense(lost, deadline + 2000), lost);
});

test('超过 50 字后每满 10 字加 10 秒，忽略题号和空白，包含情境', () => {
  for (const [count, seconds] of [[0, 0], [50, 0], [51, 0], [59, 0], [60, 10], [69, 10], [70, 20], [103, 50]]) {
    assert.equal(readingBonus('12、  ' + '字'.repeat(count) + '\n　'), seconds * 1000);
  }
  assert.equal(readingBonus('题'.repeat(10), '境'.repeat(50)), 10_000);
  assert.equal(readingBonus('𠀀'.repeat(59)), 0);
});

test('长题按加时后的速度推进，抵达、判负和恢复共用同一个截止时刻', () => {
  const round = startDefense(100, readingBonus('字'.repeat(70)));
  assert.equal(nearestZombie(round).arrivesAt, 70_100);
  assert.equal(walkProgress(nearestZombie(round), 35_100), 0.5);
  const resumed = resumeDefense(pauseDefense(round, 35_100), 40_100);
  assert.equal(walkProgress(nearestZombie(resumed), 40_100), 0.5);
  assert.equal(checkArrival(resumed, 75_099).phase, 'active');
  assert.equal(checkArrival(resumed, 75_100).phase, 'lost');
});

test('换题时从当前位置按新题加时，普通模式换题也不叠加上一题余量', () => {
  const round = startDefense(0, 20_000);
  const long = timeNextQuestion(round, 35_000, 10_000);
  assert.equal(walkProgress(nearestZombie(long), 35_000), 0.5);
  assert.equal(nearestZombie(long).arrivesAt, 70_000);
  const paused = pauseDefense(long, 35_000);
  const short = timeNextQuestion(paused, 46_000, 0);
  const resumed = resumeDefense(short, 49_000);
  assert.equal(nearestZombie(resumed).arrivesAt, 74_000);
  assert.equal(walkProgress(nearestZombie(resumed), 49_000), 0.5);
  assert.equal(timeNextQuestion(round, 70_000, 30_000).phase, 'lost');
});

test('多只僵尸同时获得新题加时，保留各自的路程和顺序', () => {
  let round = startDefense(0);
  for (let n = 1; n <= 11; n++) round = answerDefense(round, true, n * 1000);
  const now = 15_000;
  const next = timeNextQuestion(round, now, 30_000);
  assert.deepEqual(next.zombies.map(z => z.arrivesAt), [90_000, 91_000]);
  next.zombies.forEach((zombie, index) => {
    assert.equal(walkProgress(zombie, now), walkProgress(round.zombies[index], now));
  });
  assert.equal(checkArrival(next, 89_999).phase, 'active');
  assert.equal(checkArrival(next, 90_000).phase, 'lost');
});

test('最后一题在抵达前提交即可完成防守，结算时停止推进', () => {
  const first = startDefense(100);
  const win = answerDefense(first, true, 100 + WALK_TIME - 1, true);
  assert.equal(win.phase, 'won');
  assert.equal(win.correct, 1);
  assert.equal(checkArrival(win, 240000), win);
  assert.equal(pauseDefense(first, 100 + WALK_TIME).phase, 'lost');
});
