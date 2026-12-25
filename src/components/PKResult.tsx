import { ArrowLeft, Trophy } from 'lucide-react';
import type { PKMatchResult, PKPlayer } from '../types';

const sideColors: Record<PKPlayer, string> = {
  left: 'border-sky-300/40 bg-sky-950/80 text-sky-100',
  right: 'border-rose-300/40 bg-rose-950/80 text-rose-100'
};

export default function PKResult({ result, onBack }: { result: PKMatchResult; onBack: () => void }) {
  const names: Record<PKPlayer, string> = {
    left: result.names?.left || '左方',
    right: result.names?.right || '右方'
  };
  const players: Array<{ side: PKPlayer; name: string; color: string }> = [
    { side: 'left', name: names.left, color: sideColors.left },
    { side: 'right', name: names.right, color: sideColors.right }
  ];
  const outcome = result.winner === 'draw'
    ? '平局'
    : result.winner === 'left'
      ? `${names.left}获胜`
      : `${names.right}获胜`;

  return (
    <div className="flex h-full min-h-0 w-full items-center justify-center overflow-y-auto py-4">
      <section aria-labelledby="pk-result-title" className="m-auto w-full max-w-xl rounded-2xl border border-white/20 bg-slate-950/90 p-4 text-center text-white shadow-xl sm:p-8">
        <Trophy aria-hidden="true" className="mx-auto mb-3 h-9 w-9 text-amber-300" />
        <h1 id="pk-result-title" className="text-2xl font-bold sm:text-3xl">双人对战结果</h1>
        <p className="mb-5 mt-2 text-lg font-semibold text-amber-200">{outcome}</p>

        <div className="grid grid-cols-2 gap-2 sm:gap-4">
          {players.map(({ side, name, color }) => (
            <section key={side} aria-label={name} className={'min-w-0 rounded-xl border p-3 sm:p-4 ' + color}>
              <h2 className="font-semibold">{name}</h2>
              <p className="my-2 font-mono text-2xl font-bold sm:text-3xl">{result.scores[side]} <span className="text-sm font-normal">分</span></p>
              <p className="text-xs sm:text-sm">已交 {result.answeredCounts[side]} 题</p>
            </section>
          ))}
        </div>

        <button
          type="button"
          onClick={onBack}
          className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 text-sm font-semibold hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          返回学段选择
        </button>
      </section>
    </div>
  );
}
