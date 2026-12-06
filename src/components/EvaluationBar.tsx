import React from 'react';
import type { EvalScore } from '../types/chess';
import { evalToWhitePercent, formatEvalScore } from '../utils/uciParser';

interface EvaluationBarProps {
  score: EvalScore | null;
  flipped?: boolean;
  heightClassName?: string;
}

export const EvaluationBar: React.FC<EvaluationBarProps> = ({
  score,
  flipped = false,
  heightClassName = 'h-auto',
}) => {
  const effectiveScore: EvalScore = score ?? { type: 'cp', value: 0 };
  const whitePct = evalToWhitePercent(effectiveScore);
  const label = score ? formatEvalScore(score) : '0.00';
  const whiteAdvantage =
    effectiveScore.type === 'mate'
      ? effectiveScore.value >= 0
      : effectiveScore.value >= 0;

  return (
    <div
      className={`relative w-8 sm:w-9 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-800 flex flex-col shrink-0 ${heightClassName}`}
      data-testid="evaluation-bar"
      aria-label={`Engine evaluation ${label}`}
    >
      {flipped ? (
        <>
          <div
            className="w-full bg-slate-100 transition-all duration-300 ease-out"
            style={{ height: `${whitePct}%` }}
          />
          <div className="flex-1 w-full bg-slate-800" />
        </>
      ) : (
        <>
          <div
            className="w-full bg-slate-800 transition-all duration-300 ease-out"
            style={{ height: `${100 - whitePct}%` }}
          />
          <div className="flex-1 w-full bg-slate-100" />
        </>
      )}

      {/* Score Readout anchored near advantaged side */}
      <span
        className={`absolute left-0 right-0 text-center text-[10px] font-mono font-bold tabular-nums px-0.5 pointer-events-none ${
          whiteAdvantage
            ? flipped
              ? 'top-1.5 text-slate-900'
              : 'bottom-1.5 text-slate-900'
            : flipped
              ? 'bottom-1.5 text-white'
              : 'top-1.5 text-white'
        }`}
      >
        {label}
      </span>
    </div>
  );
};
