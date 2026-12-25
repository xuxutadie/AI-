import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Clock, Gamepad2, Music2, RotateCcw, Shield, Volume2, VolumeX, Zap } from 'lucide-react';
import { nearestZombie, SHOT_TIME, visibleQuestionText, walkProgress, type DefenseRound, type Zombie } from './defenseRound';
import type { Question, SubQuestion } from '../types';
import './DefenseGame.css';

export function PracticeModeSwitch({ game, onChange, disabled }: {
  game: boolean; onChange: (game: boolean) => void; disabled: boolean;
}) {
  return <div className="practice-modes" aria-label="练习模式" role="group">
    <button type="button" disabled={disabled} aria-pressed={!game} onClick={() => onChange(false)}>普通模式</button>
    <button type="button" disabled={disabled} aria-pressed={game} onClick={() => onChange(true)}><Gamepad2 size={17} />游戏模式</button>
  </div>;
}

function position(zombie: Zombie, now: number, count: number, index = 0) {
  const progress = walkProgress(zombie, now);
  // 同批出场的僵尸在右侧错开。
  const spacing = Math.min(15, 40 / Math.max(1, count - 1));
  const start = 89 - spacing * (count - 1 - index);
  // 手碰到炮口即为终点，随屏幕尺寸和精灵大小调整。
  return `calc(${start * (1 - progress)}% + (var(--muzzle-x) + var(--zombie-size) * 0.3) * ${progress})`;
}

function ZombieSprite({ zombie, now, count, index = 0, defeated = false, incoming = false }: {
  zombie: Zombie; now: number; count: number; index?: number; defeated?: boolean; incoming?: boolean;
}) {
  const style = {
    left: position(zombie, now, count, index),
    '--lane': zombie.lane % 5,
    zIndex: 2 + zombie.lane % 5,
  } as CSSProperties;
  return <div className={'def-zombie' + (defeated ? ' defeated' : '') + (incoming ? ' incoming' : '')} style={style}
    role="img" aria-label={defeated ? '僵尸被击倒' : '正在走向炮台的僵尸'}>
    <span className="def-hp" aria-hidden="true"><i style={{ width: zombie.hp / zombie.maxHp * 100 + '%' }} /></span>
    <span className="def-walk" />
  </div>;
}

export function Battlefield({ round, modes, audioControls, onRestart, onReturn }: {
  round: DefenseRound; modes: ReactNode; onRestart: () => void; onReturn: () => void;
  audioControls: { music: boolean; effects: boolean; toggleMusic: () => void; toggleEffects: () => void };
}) {
  const [clock, setClock] = useState(() => performance.now());
  useEffect(() => {
    if (round.phase !== 'active') return;
    const timer = window.setInterval(() => setClock(performance.now()), 65);
    return () => window.clearInterval(timer);
  }, [round.phase]);
  const nearest = nearestZombie(round);
  const now = round.phase === 'active' ? Math.max(clock, round.stoppedAt, nearest.startedAt) : round.stoppedAt;
  const seconds = Math.max(0, Math.ceil((nearest.arrivesAt - now) / 1000));
  const shot = round.shot && now - round.shot.at < SHOT_TIME ? round.shot : null;
  return <section className="def-battle" data-phase={round.phase} aria-label="炮台防守战场">
    <div className="def-scene" data-count={round.zombies.length}>
      <div className="def-hud">{modes}
        <span className={'def-timer' + (seconds <= 7 ? ' urgent' : '')}><Clock size={18} />距炮台 <b>{seconds}</b> 秒</span>
        <div className="def-audio" role="group" aria-label="游戏声音控制">
          <button type="button" aria-label="背景音乐" aria-pressed={audioControls.music} onClick={audioControls.toggleMusic}>
            <Music2 size={16} aria-hidden="true" />音乐<span>{audioControls.music ? '开' : '关'}</span>
          </button>
          <button type="button" aria-label="游戏音效" aria-pressed={audioControls.effects} onClick={audioControls.toggleEffects}>
            {audioControls.effects ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
            音效<span>{audioControls.effects ? '开' : '关'}</span>
          </button>
        </div>
      </div>
      <div className="def-turret" role="img" aria-label={'炮台等级 ' + round.level}>
        <img key={round.correct} className={shot ? 'firing' : ''} src="/game/turret.webp" alt="" />
        <span>炮台 <b>Lv.{round.level}</b></span>
      </div>
      {round.zombies.map((zombie, index) => <ZombieSprite key={zombie.id} zombie={zombie}
        count={round.zombies.length} index={index} now={now} incoming={zombie.startedAt === shot?.at} />)}
      {shot && <>
        {shot.lethal && <ZombieSprite key={'hit' + shot.at} zombie={shot.target} now={shot.at} count={shot.formationSize} defeated />}
        <div key={shot.at} className="def-shot" style={{
          '--target-x': position(shot.target, shot.at, shot.formationSize),
          '--lane': shot.target.lane % 5,
        } as CSSProperties}><i /></div>
      </>}
    </div>
    <div className="def-progress">
      <div><Zap size={16} /><span>连对 <b>{round.streak}</b> 题</span><span className="def-rule">每 5 题升级</span><meter aria-label="连对升级进度" min={0} max={5} value={round.streak && (round.streak % 5 || 5)} /></div>
      <div><Shield size={16} /><span>答对 <b>{round.correct}</b> 题</span><span className="def-rule">每 10 题增援一只僵尸</span><meter aria-label="僵尸增援进度" min={0} max={10} value={round.correct && (round.correct % 10 || 10)} /></div>
    </div>
    {round.phase === 'lost' && <div className="def-loss">
      <div role="alert" className="def-loss-card"><Shield size={27} />
        <h2>炮台失守</h2><p>僵尸已到达炮台。本轮答对 {round.correct} 题，炮台达到 Lv.{round.level}。</p>
        <div><button type="button" onClick={onRestart}><RotateCcw size={15} />再守一轮</button>
          <button type="button" onClick={onReturn}>继续普通练习</button></div>
      </div>
    </div>}
  </section>;
}

interface GameQuestionProps {
  question: Question | SubQuestion;
  scenario?: string;
  bonus: number;
  number: string;
  typeLabel: string;
  selected: string[];
  feedback: 'correct' | 'partial' | 'wrong' | null;
  locked: boolean;
  shortScore: number | null;
  onChoose: (key: string) => void;
  onText: (text: string) => void;
  onConfirm: () => void;
  onExit: () => void;
}

export function GameQuestion({ question, scenario, number, typeLabel, selected, feedback, bonus,
  locked, shortScore, onChoose, onText, onConfirm, onExit }: GameQuestionProps) {
  const written = question.type === 'fill_in_the_blanks' || question.type === 'short_answer';
  const options = question.type === 'boolean' ? { True: '正确', False: '错误' } : question.options;
  const answer = question.type === 'boolean'
    ? [/^(True|正确|√|对)$/.test(String(question.answer).trim()) ? 'True' : 'False']
    : ([] as string[]).concat(question.answer);
  const status = feedback === 'correct' ? '答对，已发射炮弹' : feedback === 'partial' ? '部分正确' : feedback === 'wrong' ? '回答错误' : '';
  return <section className="def-question" aria-label="游戏答题区">
    <header><span className="def-question-no">第 {number} 题</span><span>{typeLabel}</span>
      <span role="status" className={'def-feedback ' + (feedback || '')}>
        {status || (bonus > 0 ? '长题加时 ' + bonus / 1000 + ' 秒' : '')}
      </span>
      <button type="button" className="def-exit" onClick={onExit}>退出练习</button>
      <button type="button" className="def-confirm" disabled={locked || (!written && !selected.length)} onClick={onConfirm}>确认答案</button>
    </header>
    <div className="def-question-scroll" key={number}>
      {scenario && <p className="def-scenario">{scenario}</p>}
      <h2>{visibleQuestionText(question.question)}</h2>
      {written ? <>
        <textarea aria-label="输入答案" placeholder={question.type === 'fill_in_the_blanks' ? '可填写同义答案，请遵守题目格式要求' : '请输入你的答案…'} disabled={locked} value={selected[0] || ''} onChange={event => onText(event.target.value)} />
        {feedback && question.type === 'fill_in_the_blanks' && <p>参考答案　{answer.join(' / ')}</p>}
        {shortScore !== null && <p>本题得分　{shortScore} / {question.points}</p>}
      </> : <div className="def-options">
        {Object.entries(options || {}).map(([key, label]) => {
          const picked = selected.includes(key);
          const mark = feedback && answer.includes(key) ? ' right' : feedback && picked ? ' wrong' : '';
          return <button key={key} type="button" disabled={locked} aria-pressed={picked}
            className={(picked ? 'picked' : '') + mark} onClick={() => onChoose(key)}>
            {question.type !== 'boolean' && <b>{key}</b>}{label}
          </button>;
        })}
      </div>}
    </div>
  </section>;
}
