import React, { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Eye,
  Flame,
  HelpCircle,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { ChessBoard } from '../components/ChessBoard';
import { TRAINING_PUZZLES } from '../data/puzzles';
import { stockfishEngine } from '../services/stockfishEngine';
import type {
  AppSettings,
  TrainingCategory,
  TrainingProgress,
  TrainingPuzzle,
} from '../types/chess';
import { soundFx } from '../utils/soundEffects';
import { formatEvalScore } from '../utils/uciParser';

interface TrainingViewProps {
  settings: AppSettings;
  progress: TrainingProgress;
  onUpdateProgress: (next: TrainingProgress) => void;
}

const CATEGORIES: { id: TrainingCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All Drills' },
  { id: 'tactics', label: 'Tactical Puzzles' },
  { id: 'checkmate', label: 'Checkmate' },
  { id: 'opening', label: 'Openings' },
  { id: 'endgame', label: 'Endgames' },
  { id: 'calculation', label: 'Calculation' },
  { id: 'evaluation', label: 'Evaluation' },
];

export const TrainingView: React.FC<TrainingViewProps> = ({
  settings,
  progress,
  onUpdateProgress,
}) => {
  const [category, setCategory] = useState<TrainingCategory | 'all'>('all');
  const filteredPuzzles = useMemo(
    () =>
      category === 'all'
        ? TRAINING_PUZZLES
        : TRAINING_PUZZLES.filter((p) => p.category === category),
    [category]
  );

  const [puzzleIdx, setPuzzleIdx] = useState<number>(0);
  const puzzle: TrainingPuzzle = filteredPuzzles[puzzleIdx] ?? TRAINING_PUZZLES[0];

  const [fen, setFen] = useState<string>(puzzle.fen);
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [status, setStatus] = useState<'active' | 'solved' | 'wrong'>('active');
  const [showHint, setShowHint] = useState<boolean>(false);
  const [showExplanation, setShowExplanation] = useState<boolean>(false);
  const [madeMistake, setMadeMistake] = useState<boolean>(false);
  const [evalGuess, setEvalGuess] = useState<string | null>(null);
  const [engineCheckText, setEngineCheckText] = useState<string | null>(null);
  const [checkingEngine, setCheckingEngine] = useState<boolean>(false);

  const resetPuzzle = (p: TrainingPuzzle) => {
    setFen(p.fen);
    setStepIndex(0);
    setStatus('active');
    setShowHint(false);
    setShowExplanation(false);
    setMadeMistake(false);
    setEvalGuess(null);
    setEngineCheckText(null);
  };

  useEffect(() => {
    resetPuzzle(puzzle);
  }, [puzzle.id]);

  const recordCompletion = (solvedCleanly: boolean) => {
    const completedSet = new Set(progress.completedIds);
    completedSet.add(puzzle.id);

    const attemptedSet = new Set(progress.attemptedIds);
    attemptedSet.add(puzzle.id);

    const firstTrySet = new Set(progress.solvedFirstTryIds);
    if (solvedCleanly) firstTrySet.add(puzzle.id);

    const nextStreak = solvedCleanly ? progress.streak + 1 : 0;
    onUpdateProgress({
      completedIds: Array.from(completedSet),
      attemptedIds: Array.from(attemptedSet),
      solvedFirstTryIds: Array.from(firstTrySet),
      streak: nextStreak,
      bestStreak: Math.max(progress.bestStreak, nextStreak),
      lastPracticedAt: new Date().toISOString(),
    });
  };

  const handleMove = (
    from: string,
    to: string,
    promotion?: 'q' | 'r' | 'b' | 'n'
  ): boolean => {
    if (status === 'solved') return false;
    const chess = new Chess(fen);
    const expectedUci = puzzle.solutionUci[stepIndex];
    const playedUci = `${from}${to}${promotion ?? ''}`;

    // Verify move legality first
    let move;
    try {
      move = chess.move({ from, to, promotion });
    } catch {
      return false;
    }
    if (!move) return false;

    const matchesExpected =
      expectedUci &&
      (playedUci === expectedUci || `${from}${to}` === expectedUci.slice(0, 4));

    if (!matchesExpected) {
      soundFx.play('error', settings.soundEnabled);
      setStatus('wrong');
      setMadeMistake(true);
      return false;
    }

    // Valid solution move!
    soundFx.playMove(move, chess.inCheck(), settings.soundEnabled);
    setFen(chess.fen());
    setStatus('active');

    const nextStep = stepIndex + 1;
    if (nextStep >= puzzle.solutionUci.length) {
      setStatus('solved');
      setShowExplanation(true);
      soundFx.play('gameOver', settings.soundEnabled);
      recordCompletion(!madeMistake);
      return true;
    }

    // Play forced opponent response automatically after short beat
    setStepIndex(nextStep);
    window.setTimeout(() => {
      const oppUci = puzzle.solutionUci[nextStep];
      if (!oppUci) return;
      const oppChess = new Chess(chess.fen());
      const oppMove = oppChess.move({
        from: oppUci.slice(0, 2),
        to: oppUci.slice(2, 4),
        promotion: oppUci.length > 4 ? oppUci[4] : undefined,
      });
      if (oppMove) {
        setFen(oppChess.fen());
        setStepIndex(nextStep + 1);
        soundFx.playMove(oppMove, oppChess.inCheck(), settings.soundEnabled);
      }
    }, 350);

    return true;
  };

  const handleRevealSolution = () => {
    const chess = new Chess(puzzle.fen);
    for (const uci of puzzle.solutionUci) {
      chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
    }
    setFen(chess.fen());
    setStepIndex(puzzle.solutionUci.length);
    setStatus('solved');
    setShowExplanation(true);
    setMadeMistake(true);
  };

  const handleAskStockfish = async () => {
    setCheckingEngine(true);
    try {
      const line = await stockfishEngine.evaluatePositionOnce(fen, 13, 700);
      if (line) {
        setEngineCheckText(
          `Stockfish 19 (d${line.depth}): ${formatEvalScore(line.score)} · Best ${line.pvSan.slice(0, 4).join(' ')}`
        );
      }
    } finally {
      setCheckingEngine(false);
    }
  };

  const hintSquares = showHint && puzzle.solutionUci[stepIndex]
    ? {
        from: puzzle.solutionUci[stepIndex].slice(0, 2),
        to: puzzle.solutionUci[stepIndex].slice(2, 4),
      }
    : null;

  return (
    <div className="space-y-5">
      {/* Header + Stats */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Chess Training Center
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Sharpen calculation, tactical vision, openings, and endgame technique
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs">
          <div className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2 tabular-nums">
            <Flame className="w-4 h-4 text-amber-500" />
            <span>
              Streak: <strong className="font-mono">{progress.streak}</strong>
            </span>
          </div>
          <div className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 tabular-nums">
            Solved:{' '}
            <strong className="font-mono">
              {progress.completedIds.length}/{TRAINING_PUZZLES.length}
            </strong>
          </div>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              setCategory(c.id);
              setPuzzleIdx(0);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              category === c.id
                ? 'bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Main Training Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 flex flex-col items-center">
          <ChessBoard
            fen={fen}
            flipped={puzzle.sideToMove === 'b'}
            interactive={status !== 'solved'}
            allowedColor={puzzle.sideToMove}
            boardTheme={settings.boardTheme}
            pieceStyle={settings.pieceStyle}
            showCoordinates={settings.showCoordinates}
            showLegalMoves={settings.showLegalMoves}
            hintSquares={hintSquares}
            onMove={handleMove}
            sizeClassName="w-full max-w-[540px]"
          />
        </div>

        <div className="lg:col-span-5 space-y-4">
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-amber-600 dark:text-amber-400">
                  {puzzle.theme} · Rating {puzzle.rating}
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                  {puzzle.title}
                </h2>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {puzzleIdx + 1}/{filteredPuzzles.length}
              </span>
            </div>

            <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2">
              <span
                className={`w-3.5 h-3.5 rounded-sm border ${
                  puzzle.sideToMove === 'w'
                    ? 'bg-white border-slate-300'
                    : 'bg-slate-800 border-slate-700'
                }`}
              />
              {puzzle.sideToMove === 'w' ? 'White to move' : 'Black to move'} — find the strongest continuation
            </div>

            {/* Position Evaluation Check if evaluation puzzle */}
            {puzzle.category === 'evaluation' && puzzle.evaluationTarget && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Step 1: Assess the position balance:
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'winning_white', label: 'White Winning' },
                      { id: 'equal', label: 'Equal / Dynamic' },
                      { id: 'winning_black', label: 'Black Winning' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEvalGuess(opt.id)}
                      className={`py-2 px-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                        evalGuess === opt.id
                          ? opt.id === puzzle.evaluationTarget
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-rose-600 text-white border-rose-600'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-transparent'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Status Feedback */}
            {status === 'solved' && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <div>
                  <div className="font-semibold">Exercise Completed!</div>
                  <p className="mt-1">{puzzle.explanation}</p>
                </div>
              </div>
            )}

            {status === 'wrong' && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
                <XCircle className="w-4 h-4 shrink-0" />
                Not quite — try a different candidate move or use a hint.
              </div>
            )}

            {showHint && status !== 'solved' && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                <strong>Hint:</strong> {puzzle.hint}
              </div>
            )}

            {showExplanation && status !== 'solved' && (
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200">
                {puzzle.explanation}
              </div>
            )}

            {engineCheckText && (
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 font-mono text-xs text-slate-800 dark:text-slate-200">
                {engineCheckText}
              </div>
            )}

            {/* Controls */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowHint(true)}
                className="py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Hint
              </button>
              <button
                type="button"
                onClick={handleRevealSolution}
                className="py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                Solution
              </button>
              <button
                type="button"
                onClick={handleAskStockfish}
                disabled={checkingEngine}
                className="py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Cpu className="w-3.5 h-3.5" />
                {checkingEngine ? 'Checking...' : 'Verify Engine'}
              </button>
              <button
                type="button"
                onClick={() => resetPuzzle(puzzle)}
                className="py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                setPuzzleIdx((idx) => (idx + 1) % filteredPuzzles.length)
              }
              className="w-full py-2.5 px-4 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-amber-400 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              Next Exercise
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </section>

          {/* Exercise Picker List */}
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Drills in Category ({filteredPuzzles.length})
            </h3>
            <div className="space-y-1 max-h-[180px] overflow-y-auto thin-scrollbar">
              {filteredPuzzles.map((item, idx) => {
                const isDone = progress.completedIds.includes(item.id);
                const isCurrent = item.id === puzzle.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPuzzleIdx(idx)}
                    className={`w-full px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isCurrent
                        ? 'bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 font-semibold'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span className="truncate">{item.title}</span>
                    <span className="font-mono text-[11px] shrink-0 flex items-center gap-1.5">
                      {item.rating}
                      {isDone && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
