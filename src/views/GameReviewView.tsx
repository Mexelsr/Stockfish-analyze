import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Microscope,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import { ChessBoard } from '../components/ChessBoard';
import { EvaluationBar } from '../components/EvaluationBar';
import {
  CLASSIFICATION_ORDER,
  MOVE_CLASSIFICATION_META,
  createEmptyClassificationCounts,
} from '../constants/moveBadges';
import { stockfishEngine } from '../services/stockfishEngine';
import type {
  AppSettings,
  EvalScore,
  GameReviewSummary,
  ReviewedMove,
  StoredGame,
} from '../types/chess';
import {
  calculateAccuracyFromMoves,
  calculateAcplFromMoves,
  classifyMove,
  describeMoveClassification,
  detectOpeningFromSan,
  estimatePerformanceRating,
  isOpeningBookMove,
  isSacrificeMove,
} from '../utils/chessAnalytics';
import { parsePgnToMovesAndMeta } from '../utils/chessHelpers';
import { soundFx } from '../utils/soundEffects';
import { evalToNumericCp, formatEvalScore, uciLineToSan } from '../utils/uciParser';

interface GameReviewViewProps {
  games: StoredGame[];
  selectedGameId: string | null;
  settings: AppSettings;
  onSelectGame: (gameId: string) => void;
  onSaveGameReview: (gameId: string, review: GameReviewSummary) => void;
  onImportGame: (game: StoredGame) => void;
  onOpenInAnalysis: (fen: string) => void;
}

export const GameReviewView: React.FC<GameReviewViewProps> = ({
  games,
  selectedGameId,
  settings,
  onSelectGame,
  onSaveGameReview,
  onImportGame,
  onOpenInAnalysis,
}) => {
  const activeGame = useMemo(() => {
    if (games.length === 0) return null;
    return games.find((g) => g.id === selectedGameId) ?? games[0];
  }, [games, selectedGameId]);

  const [plyIndex, setPlyIndex] = useState<number>(0);
  const [flipped, setFlipped] = useState<boolean>(false);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [pgnInputOpen, setPgnInputOpen] = useState<boolean>(false);
  const [pgnDraft, setPgnDraft] = useState<string>('');
  const [pgnError, setPgnError] = useState<string | null>(null);

  const cancelRef = useRef<boolean>(false);

  // Build move snapshots from active game's PGN
  const gameTimeline = useMemo(() => {
    if (!activeGame) return { fens: [new Chess().fen()], sans: [], movesVerbose: [] };
    const loader = new Chess();
    try {
      loader.loadPgn(activeGame.pgn);
    } catch {
      return { fens: [new Chess().fen()], sans: [], movesVerbose: [] };
    }
    const verbose = loader.history({ verbose: true });
    const replay = new Chess();
    const fens: string[] = [replay.fen()];
    const sans: string[] = [];
    for (const m of verbose) {
      replay.move(m);
      sans.push(m.san);
      fens.push(replay.fen());
    }
    return { fens, sans, movesVerbose: verbose };
  }, [activeGame]);

  useEffect(() => {
    if (activeGame) {
      setPlyIndex(gameTimeline.fens.length - 1);
      setFlipped(activeGame.playerColor === 'b');
    }
  }, [activeGame?.id]);

  useEffect(() => {
    return () => {
      cancelRef.current = true;
      stockfishEngine.stopSearch();
    };
  }, []);

  const jumpToPly = (targetPly: number) => {
    const clamped = Math.max(0, Math.min(gameTimeline.fens.length - 1, targetPly));
    if (clamped !== plyIndex) {
      if (clamped > 0) {
        const mv = gameTimeline.movesVerbose[clamped - 1];
        soundFx.playMove(mv, false, settings.soundEnabled);
      } else {
        soundFx.play('move', settings.soundEnabled);
      }
    }
    setPlyIndex(clamped);
  };

  const runFullReview = async () => {
    if (!activeGame || gameTimeline.movesVerbose.length === 0) return;

    cancelRef.current = false;
    setAnalyzing(true);
    setProgressPct(0);

    try {
      const fens = gameTimeline.fens;
      const evals: {
        score: EvalScore;
        bestMoveUci: string;
        secondBestScore?: EvalScore;
      }[] = [];

      // Evaluate each position sequentially using real Stockfish 19 WASM (MultiPV 2 for Great-Move detection)
      for (let i = 0; i < fens.length; i++) {
        if (cancelRef.current) {
          setAnalyzing(false);
          return;
        }
        const c = new Chess(fens[i]);
        if (c.isCheckmate()) {
          evals.push({
            score: { type: 'mate', value: c.turn() === 'w' ? -0 : 0 },
            bestMoveUci: '',
          });
        } else if (c.isDraw()) {
          evals.push({ score: { type: 'cp', value: 0 }, bestMoveUci: '' });
        } else {
          const pvLines = await stockfishEngine.evaluatePositionMultiPvOnce(fens[i], 2, 10, 220);
          const top = pvLines[0];
          const second = pvLines[1];
          evals.push({
            score: top?.score ?? { type: 'cp', value: 0 },
            bestMoveUci: top?.pvUci[0] ?? '',
            secondBestScore: second?.score,
          });
        }
        setProgressPct(Math.round(((i + 1) / fens.length) * 100));
      }

      const reviewedMoves: ReviewedMove[] = [];
      const counts = createEmptyClassificationCounts();
      const whiteCounts = createEmptyClassificationCounts();
      const blackCounts = createEmptyClassificationCounts();
      const criticalPlies: number[] = [];

      for (let i = 0; i < gameTimeline.movesVerbose.length; i++) {
        const m = gameTimeline.movesVerbose[i];
        const fenBefore = fens[i];
        const fenAfter = fens[i + 1];
        const evalBefore = evals[i].score;
        const evalAfter = evals[i + 1].score;
        const bestMoveUci = evals[i].bestMoveUci || `${m.from}${m.to}${m.promotion ?? ''}`;
        const bestMoveSan = uciLineToSan(fenBefore, [bestMoveUci], 1)[0] ?? m.san;
        const playedUci = `${m.from}${m.to}${m.promotion ?? ''}`;

        const isBook = isOpeningBookMove(gameTimeline.sans.slice(0, i + 1));
        const isSacrifice = !isBook && isSacrificeMove(fenBefore, playedUci);

        const result = classifyMove({
          playedUci,
          bestMoveUci,
          evalBefore,
          evalAfter,
          secondBestEval: evals[i].secondBestScore,
          color: m.color,
          isSacrifice,
          isBook,
        });

        counts[result.classification] += 1;
        if (m.color === 'w') whiteCounts[result.classification] += 1;
        else blackCounts[result.classification] += 1;

        const isCritical =
          result.classification === 'blunder' ||
          result.classification === 'mistake' ||
          result.classification === 'missed_win' ||
          result.classification === 'brilliant' ||
          result.classification === 'great';

        if (isCritical) criticalPlies.push(i + 1);

        reviewedMoves.push({
          ply: i + 1,
          moveNumber: Math.floor(i / 2) + 1,
          color: m.color,
          san: m.san,
          uci: playedUci,
          fenBefore,
          fenAfter,
          evalBefore,
          evalAfter,
          bestMoveUci,
          bestMoveSan,
          classification: result.classification,
          cpLoss: result.cpLoss,
          winProbBefore: result.winProbBefore,
          winProbAfter: result.winProbAfter,
          winProbLoss: result.winProbLoss,
          isCritical,
        });
      }

      const whiteAccuracy = calculateAccuracyFromMoves(reviewedMoves, 'w');
      const blackAccuracy = calculateAccuracyFromMoves(reviewedMoves, 'b');

      const playerBaseRating =
        activeGame.ratingAfter ?? activeGame.ratingBefore ?? activeGame.opponentRating;
      const oppBaseRating = activeGame.opponentRating;
      const whiteAnchor = activeGame.playerColor === 'w' ? oppBaseRating : playerBaseRating;
      const blackAnchor = activeGame.playerColor === 'b' ? oppBaseRating : playerBaseRating;

      const summary: GameReviewSummary = {
        analyzedAt: new Date().toISOString(),
        whiteAccuracy,
        blackAccuracy,
        whiteAcpl: calculateAcplFromMoves(reviewedMoves, 'w'),
        blackAcpl: calculateAcplFromMoves(reviewedMoves, 'b'),
        whiteEstimatedRating: estimatePerformanceRating(whiteAccuracy, whiteAnchor),
        blackEstimatedRating: estimatePerformanceRating(blackAccuracy, blackAnchor),
        counts,
        whiteCounts,
        blackCounts,
        moves: reviewedMoves,
        criticalPlies,
      };

      onSaveGameReview(activeGame.id, summary);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleImportExternalPgn = () => {
    const parsed = parsePgnToMovesAndMeta(pgnDraft);
    if (!parsed.valid) {
      setPgnError(parsed.error ?? 'Invalid PGN');
      return;
    }
    const opening = detectOpeningFromSan(parsed.sans);
    const resHeader = parsed.headers.Result;
    const result =
      resHeader === '1-0' ? 'win' : resHeader === '0-1' ? 'loss' : 'draw';

    const imported: StoredGame = {
      id: `imp-${Date.now()}`,
      playedAt: new Date().toISOString(),
      opponentName:
        parsed.headers.Black && parsed.headers.Black !== '?'
          ? parsed.headers.Black
          : 'Imported Opponent',
      opponentRating: Number(parsed.headers.BlackElo) || 1500,
      difficulty: 'medium',
      playerColor: 'w',
      result,
      resultReason: 'Imported PGN',
      timeControl: 'rapid',
      moveCount: Math.ceil(parsed.sans.length / 2),
      pgn: pgnDraft.trim(),
      finalFen: parsed.finalFen,
      opening: opening.name,
      openingEco: opening.eco,
      ratingBefore: null,
      ratingAfter: null,
      ratingDelta: null,
      source: 'imported',
    };

    onImportGame(imported);
    onSelectGame(imported.id);
    setPgnDraft('');
    setPgnError(null);
    setPgnInputOpen(false);
  };

  const review = activeGame?.review;
  const currentFen = gameTimeline.fens[plyIndex] ?? new Chess().fen();
  const currentMoveInfo = plyIndex > 0 ? review?.moves[plyIndex - 1] : undefined;
  const currentVerbose = plyIndex > 0 ? gameTimeline.movesVerbose[plyIndex - 1] : undefined;

  const playerMatchupMeta = useMemo(() => {
    if (!activeGame) {
      return {
        whiteLabel: 'White',
        blackLabel: 'Black',
        whiteEstRating: 1500,
        blackEstRating: 1500,
      };
    }
    const whiteLabel =
      activeGame.source === 'imported'
        ? 'White'
        : activeGame.playerColor === 'w'
          ? 'You (White)'
          : activeGame.opponentName;
    const blackLabel =
      activeGame.source === 'imported'
        ? activeGame.opponentName && activeGame.opponentName !== '?'
          ? activeGame.opponentName
          : 'Black'
        : activeGame.playerColor === 'b'
          ? 'You (Black)'
          : activeGame.opponentName;

    const whiteEstRating =
      review?.whiteEstimatedRating ??
      (review
        ? estimatePerformanceRating(
            review.whiteAccuracy,
            activeGame.playerColor === 'w'
              ? activeGame.opponentRating
              : activeGame.ratingAfter ?? activeGame.opponentRating
          )
        : 1500);
    const blackEstRating =
      review?.blackEstimatedRating ??
      (review
        ? estimatePerformanceRating(
            review.blackAccuracy,
            activeGame.playerColor === 'b'
              ? activeGame.opponentRating
              : activeGame.ratingAfter ?? activeGame.opponentRating
          )
        : 1500);

    return { whiteLabel, blackLabel, whiteEstRating, blackEstRating };
  }, [activeGame, review]);

  const evalChartData = useMemo(() => {
    if (!review) return [];
    return review.moves.map((m) => ({
      ply: m.ply,
      label: `${m.moveNumber}${m.color === 'w' ? '.' : '...'}${m.san}`,
      cp: evalToNumericCp(m.evalAfter, 900) / 100,
      classification: m.classification,
    }));
  }, [review]);

  const arrows = useMemo(() => {
    if (!currentMoveInfo || !currentMoveInfo.bestMoveUci) return [];
    if (currentMoveInfo.bestMoveUci === currentMoveInfo.uci) return [];
    return [
      {
        from: currentMoveInfo.bestMoveUci.slice(0, 2),
        to: currentMoveInfo.bestMoveUci.slice(2, 4),
        color: '#16A34A',
        opacity: 0.85,
      },
    ];
  }, [currentMoveInfo]);

  if (!activeGame) {
    return (
      <>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
          <Microscope className="w-10 h-10 text-slate-400 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">No Games to Review</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Connect your Chess.com account, play a match against Stockfish, or import a PGN game to inspect move classifications and accuracy.
          </p>
          <button
            type="button"
            onClick={() => setPgnInputOpen(true)}
            className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
          >
            Import PGN to Review
          </button>
        </div>

        {pgnInputOpen && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
            role="dialog"
            aria-label="Import PGN for Game Review"
          >
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-5 shadow-xl space-y-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Import PGN for Stockfish Review
              </h2>
              <textarea
                rows={6}
                value={pgnDraft}
                onChange={(e) => setPgnDraft(e.target.value)}
                placeholder="Paste complete PGN..."
                className="w-full p-3 text-xs font-mono rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 focus:outline-none"
              />
              {pgnError && <p className="text-xs text-rose-600">{pgnError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPgnInputOpen(false);
                    setPgnError(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleImportExternalPgn}
                  className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  Import &amp; Review
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Game Review
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {activeGame.openingEco} · {activeGame.opening} · vs {activeGame.opponentName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select game to review"
            value={activeGame.id}
            onChange={(e) => onSelectGame(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 max-w-[240px]"
          >
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.result.toUpperCase()} · {g.opening} ({g.moveCount}m)
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setPgnInputOpen(true)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Import PGN
          </button>

          {analyzing ? (
            <button
              type="button"
              onClick={() => {
                cancelRef.current = true;
                stockfishEngine.stopSearch();
                setAnalyzing(false);
              }}
              className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop ({progressPct}%)
            </button>
          ) : (
            <button
              type="button"
              onClick={runFullReview}
              className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-amber-400 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {review ? 'Re-Run Stockfish Review' : 'Run Stockfish Review'}
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Board + Eval Bar + Move Controls */}
        <div className="lg:col-span-6 flex flex-col items-center space-y-3">
          <div className="w-full max-w-[540px] flex items-stretch gap-3">
            <EvaluationBar
              score={currentMoveInfo?.evalAfter ?? { type: 'cp', value: 15 }}
              flipped={flipped}
            />
            <div className="flex-1 min-w-0">
              <ChessBoard
                fen={currentFen}
                flipped={flipped}
                interactive={false}
                boardTheme={settings.boardTheme}
                pieceStyle={settings.pieceStyle}
                showCoordinates={settings.showCoordinates}
                lastMove={
                  currentVerbose
                    ? { from: currentVerbose.from, to: currentVerbose.to }
                    : null
                }
                arrows={arrows}
                squareBadge={
                  currentMoveInfo && currentVerbose
                    ? {
                        square: currentVerbose.to,
                        classification: currentMoveInfo.classification,
                      }
                    : null
                }
                sizeClassName="w-full"
              />
            </div>
          </div>

          {/* Stepper Bar */}
          <div className="w-full max-w-[540px] flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl px-3 py-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Start of game"
                onClick={() => jumpToPly(0)}
                disabled={plyIndex === 0}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Previous ply"
                onClick={() => jumpToPly(plyIndex - 1)}
                disabled={plyIndex === 0}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {plyIndex}/{gameTimeline.fens.length - 1}
              </span>
              <button
                type="button"
                aria-label="Next ply"
                onClick={() => jumpToPly(plyIndex + 1)}
                disabled={plyIndex >= gameTimeline.fens.length - 1}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="End of game"
                onClick={() => jumpToPly(gameTimeline.fens.length - 1)}
                disabled={plyIndex >= gameTimeline.fens.length - 1}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium cursor-pointer"
              >
                Flip
              </button>
              <button
                type="button"
                onClick={() => onOpenInAnalysis(currentFen)}
                className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs font-semibold cursor-pointer"
              >
                Open in Analysis
              </button>
            </div>
          </div>

          {/* Current Move Coach Feedback Card */}
          {currentMoveInfo && (
            <div
              data-testid="review-move-coach"
              className={`w-full max-w-[540px] rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                MOVE_CLASSIFICATION_META[currentMoveInfo.classification].surfaceClass
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  style={{
                    borderColor: MOVE_CLASSIFICATION_META[currentMoveInfo.classification].hex,
                  }}
                  className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 border-2 text-lg flex items-center justify-center shrink-0 shadow-sm"
                  aria-hidden="true"
                >
                  {MOVE_CLASSIFICATION_META[currentMoveInfo.classification].emoji}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    <span className="font-mono text-slate-900 dark:text-white">
                      {currentMoveInfo.moveNumber}
                      {currentMoveInfo.color === 'w' ? '.' : '...'}
                      {currentMoveInfo.san}
                    </span>
                    <span className={MOVE_CLASSIFICATION_META[currentMoveInfo.classification].textClass}>
                      {MOVE_CLASSIFICATION_META[currentMoveInfo.classification].emoji}{' '}
                      {MOVE_CLASSIFICATION_META[currentMoveInfo.classification].label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                    {describeMoveClassification(currentMoveInfo)}
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs font-bold tabular-nums px-2.5 py-1 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-700 text-slate-800 dark:text-slate-200 shrink-0">
                {formatEvalScore(currentMoveInfo.evalAfter)}
              </span>
            </div>
          )}
        </div>

        {/* Right: Accuracy Summary, Eval Chart, Move Breakdown */}
        <div className="lg:col-span-6 space-y-4">
          {analyzing && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-300 dark:border-amber-700 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-900 dark:text-white">
                  Stockfish 19 analyzing every ply...
                </span>
                <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  {progressPct}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {!review && !analyzing ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 text-center space-y-3">
              <Play className="w-8 h-8 text-amber-500 mx-auto" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Ready for Full Stockfish Game Review
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                Click Run Stockfish Review to compute real accuracy percentages, Chess.com-style move ratings (💎 Brilliant, ❗ Great, ⭐ Best, 💥 Blunder), and estimated game ratings for all {gameTimeline.sans.length} half-moves.
              </p>
              <button
                type="button"
                onClick={runFullReview}
                className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
              >
                Analyze Game Now
              </button>
            </div>
          ) : review ? (
            <>
              {/* Chess.com-Style Players Accuracy & Game Rating Matchup */}
              <div
                data-testid="review-accuracy-card"
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
                    Accuracy &amp; Estimated Game Rating
                  </h2>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    Stockfish 19 Review
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {/* White Summary */}
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-3 h-3 rounded-sm bg-white border border-slate-300 shrink-0" />
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {playerMatchupMeta.whiteLabel}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400 shrink-0">
                        Rating {playerMatchupMeta.whiteEstRating}
                      </span>
                    </div>
                    <div
                      data-testid="white-accuracy-value"
                      className="text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums mt-1.5"
                    >
                      {review.whiteAccuracy}%
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      Accuracy · Avg Loss {review.whiteAcpl} cp
                    </div>
                  </div>

                  {/* Black Summary */}
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-3 h-3 rounded-sm bg-slate-900 border border-slate-600 shrink-0" />
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {playerMatchupMeta.blackLabel}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400 shrink-0">
                        Rating {playerMatchupMeta.blackEstRating}
                      </span>
                    </div>
                    <div
                      data-testid="black-accuracy-value"
                      className="text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums mt-1.5"
                    >
                      {review.blackAccuracy}%
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      Accuracy · Avg Loss {review.blackAcpl} cp
                    </div>
                  </div>
                </div>
              </div>

              {/* Eval Timeline Graph */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-white mb-3">
                  Evaluation Advantage Graph (Pawns)
                </h2>
                <div className="h-[140px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={evalChartData}
                      onClick={(state) => {
                        if (state && state.activeTooltipIndex != null) {
                          const idx = Number(state.activeTooltipIndex);
                          if (!Number.isNaN(idx)) jumpToPly(idx + 1);
                        }
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" strokeOpacity={0.5} />
                      <XAxis dataKey="label" hide />
                      <YAxis domain={[-8, 8]} tick={{ fontSize: 10, fill: '#64748B' }} width={28} />
                      <ReferenceLine y={0} stroke="#94A3B8" strokeWidth={1} />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const d = payload[0].payload;
                          const clsMeta = MOVE_CLASSIFICATION_META[d.classification as keyof typeof MOVE_CLASSIFICATION_META];
                          return (
                            <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs shadow">
                              <div className="font-mono font-semibold">
                                {clsMeta?.emoji} {d.label}
                              </div>
                              <div className="text-slate-500 dark:text-slate-300 tabular-nums">
                                Eval: {d.cp >= 0 ? `+${d.cp.toFixed(2)}` : d.cp.toFixed(2)} · {clsMeta?.label}
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="cp"
                        stroke="#F5A623"
                        strokeWidth={2}
                        fill="#F5A623"
                        fillOpacity={0.22}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chess.com-style Side-by-Side Move Quality Breakdown */}
              <div
                data-testid="review-breakdown-table"
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4"
              >
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
                    Move Quality Breakdown
                  </h2>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {(review.counts.mistake ?? 0) + (review.counts.blunder ?? 0)} major errors
                  </span>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="grid grid-cols-12 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    <div className="col-span-6">Classification</div>
                    <div className="col-span-3 text-right">White</div>
                    <div className="col-span-3 text-right">Black</div>
                  </div>
                  {CLASSIFICATION_ORDER.map((cls) => {
                    const meta = MOVE_CLASSIFICATION_META[cls];
                    const wVal = review.whiteCounts[cls] ?? 0;
                    const bVal = review.blackCounts[cls] ?? 0;
                    return (
                      <div
                        key={cls}
                        className="grid grid-cols-12 items-center py-1.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 rounded-lg px-1"
                      >
                        <div className="col-span-6 flex items-center gap-2">
                          <span
                            style={{ borderColor: meta.hex }}
                            className="w-6 h-6 rounded-lg bg-white dark:bg-slate-900 border-[1.5px] text-[12px] flex items-center justify-center shrink-0"
                            aria-hidden="true"
                          >
                            {meta.emoji}
                          </span>
                          <span className={`font-semibold ${meta.textClass}`}>{meta.label}</span>
                        </div>
                        <div className="col-span-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                          {wVal}
                        </div>
                        <div className="col-span-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                          {bVal}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Critical Moments */}
              {review.criticalPlies.length > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4">
                  <div className="flex items-center gap-2 mb-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                    <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
                      Critical Moments ({review.criticalPlies.length})
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {review.criticalPlies.map((ply) => {
                      const mv = review.moves[ply - 1];
                      const meta = MOVE_CLASSIFICATION_META[mv.classification];
                      return (
                        <button
                          key={ply}
                          type="button"
                          onClick={() => jumpToPly(ply)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-mono border cursor-pointer transition-colors ${
                            plyIndex === ply
                              ? 'bg-[#0F172A] text-white border-[#0F172A] dark:bg-amber-500 dark:text-slate-950'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {meta.emoji} {mv.moveNumber}
                          {mv.color === 'w' ? '.' : '...'}
                          {mv.san} ({meta.label})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : null}

          {/* Clickable Move List */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-white mb-2.5">
              Move List
            </h2>
            <div
              data-testid="review-move-list"
              className="max-h-[210px] overflow-y-auto thin-scrollbar grid grid-cols-2 sm:grid-cols-3 gap-1 text-xs font-mono"
            >
              {gameTimeline.sans.map((san, idx) => {
                const ply = idx + 1;
                const mv = review?.moves[idx];
                const meta = mv ? MOVE_CLASSIFICATION_META[mv.classification] : null;
                const moveNum = Math.floor(idx / 2) + 1;
                const prefix = idx % 2 === 0 ? `${moveNum}.` : `${moveNum}...`;
                return (
                  <button
                    key={ply}
                    type="button"
                    onClick={() => jumpToPly(ply)}
                    className={`px-2 py-1.5 rounded-lg text-left flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                      plyIndex === ply
                        ? 'bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 font-semibold'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span className="truncate">
                      {prefix} {san}
                    </span>
                    {meta && (
                      <span
                        title={meta.label}
                        className="text-xs leading-none shrink-0"
                      >
                        {meta.emoji}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Import PGN Modal */}
      {pgnInputOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          role="dialog"
          aria-label="Import PGN for Game Review"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-5 shadow-xl space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Import PGN for Stockfish Review
            </h2>
            <textarea
              rows={6}
              value={pgnDraft}
              onChange={(e) => setPgnDraft(e.target.value)}
              placeholder="Paste complete PGN..."
              className="w-full p-3 text-xs font-mono rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 focus:outline-none"
            />
            {pgnError && <p className="text-xs text-rose-600">{pgnError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPgnInputOpen(false);
                  setPgnError(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportExternalPgn}
                className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
              >
                Import &amp; Review
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
