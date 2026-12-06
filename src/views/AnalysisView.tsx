import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { ChessBoard, type BoardArrow } from '../components/ChessBoard';
import { EvaluationBar } from '../components/EvaluationBar';
import { MOVE_CLASSIFICATION_META } from '../constants/moveBadges';
import { stockfishEngine } from '../services/stockfishEngine';
import type {
  AppSettings,
  EngineLine,
  EvalScore,
  ReviewedMove,
  SavedPosition,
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
import { parsePgnToMovesAndMeta, validateFenString } from '../utils/chessHelpers';
import { soundFx } from '../utils/soundEffects';
import { formatEvalScore, uciLineToSan } from '../utils/uciParser';

interface AnalysisViewProps {
  settings: AppSettings;
  savedPositions: SavedPosition[];
  initialFen?: string;
  onSavePosition: (pos: SavedPosition) => void;
  onDeletePosition: (id: string) => void;
}

interface CachedFenEval {
  score: EvalScore;
  bestMoveUci: string;
  secondBestScore?: EvalScore;
  depth: number;
}

export const AnalysisView: React.FC<AnalysisViewProps> = ({
  settings,
  savedPositions,
  initialFen,
  onSavePosition,
  onDeletePosition,
}) => {
  const chessRef = useRef<Chess>(new Chess(initialFen));
  const [fen, setFen] = useState<string>(chessRef.current.fen());
  const [fenInput, setFenInput] = useState<string>(chessRef.current.fen());
  const [fenError, setFenError] = useState<string | null>(null);
  const [pgnModalOpen, setPgnModalOpen] = useState(false);
  const [pgnDraft, setPgnDraft] = useState('');
  const [pgnError, setPgnError] = useState<string | null>(null);

  const [flipped, setFlipped] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(true);
  const [engineRunning, setEngineRunning] = useState(false);
  const [lines, setLines] = useState<EngineLine[]>([]);

  const [depthLimit, setDepthLimit] = useState<number>(settings.analysisDepth);
  const [timeLimitMs, setTimeLimitMs] = useState<number>(settings.analysisTimeMs);
  const [multiPv, setMultiPv] = useState<number>(settings.multiPvCount);

  const [historySans, setHistorySans] = useState<string[]>([]);
  const [historyUcis, setHistoryUcis] = useState<string[]>([]);
  const [historyFens, setHistoryFens] = useState<string[]>([new Chess(initialFen).fen()]);
  const [plyIndex, setPlyIndex] = useState<number>(0);

  const [evalMap, setEvalMap] = useState<Record<string, CachedFenEval>>({});
  const evalMapRef = useRef<Record<string, CachedFenEval>>({});

  const [batchRating, setBatchRating] = useState(false);
  const [batchProgress, setBatchProgress] = useState(0);
  const batchCancelRef = useRef(false);

  const [saveTitle, setSaveTitle] = useState('');
  const [copiedFen, setCopiedFen] = useState(false);
  const searchTokenRef = useRef<number>(0);

  const cacheEval = useCallback((targetFen: string, entry: CachedFenEval) => {
    const existing = evalMapRef.current[targetFen];
    if (existing && existing.depth > entry.depth && entry.depth > 0) return;
    const next = { ...evalMapRef.current, [targetFen]: entry };
    evalMapRef.current = next;
    setEvalMap(next);
  }, []);

  const runEngineForFen = useCallback(
    async (targetFen: string, priorFenToBackfill?: string) => {
      searchTokenRef.current += 1;
      const token = searchTokenRef.current;

      setEngineRunning(true);
      setLines([]);

      // Backfill previous ply evaluation quickly if user moved faster than Stockfish could emit
      if (priorFenToBackfill && !evalMapRef.current[priorFenToBackfill]) {
        const priorChess = new Chess(priorFenToBackfill);
        if (priorChess.isCheckmate()) {
          cacheEval(priorFenToBackfill, {
            score: { type: 'mate', value: 0 },
            bestMoveUci: '',
            depth: 99,
          });
        } else if (priorChess.isDraw()) {
          cacheEval(priorFenToBackfill, {
            score: { type: 'cp', value: 0 },
            bestMoveUci: '',
            depth: 99,
          });
        } else {
          const prevLines = await stockfishEngine.evaluatePositionMultiPvOnce(
            priorFenToBackfill,
            2,
            10,
            200
          );
          if (searchTokenRef.current !== token) return;
          if (prevLines[0]) {
            cacheEval(priorFenToBackfill, {
              score: prevLines[0].score,
              bestMoveUci: prevLines[0].pvUci[0] ?? '',
              secondBestScore: prevLines[1]?.score,
              depth: prevLines[0].depth,
            });
          }
        }
      }

      if (searchTokenRef.current !== token) return;

      const targetChess = new Chess(targetFen);
      if (targetChess.isCheckmate()) {
        cacheEval(targetFen, {
          score: { type: 'mate', value: 0 },
          bestMoveUci: '',
          depth: 99,
        });
        setEngineRunning(false);
        return;
      }
      if (targetChess.isDraw()) {
        cacheEval(targetFen, {
          score: { type: 'cp', value: 0 },
          bestMoveUci: '',
          depth: 99,
        });
        setEngineRunning(false);
        return;
      }

      const effectiveMultiPv = Math.max(2, multiPv);

      await stockfishEngine.startAnalysis(
        targetFen,
        {
          multiPv: effectiveMultiPv,
          depth: depthLimit,
          moveTimeMs: timeLimitMs,
        },
        (updatedLines, finished) => {
          if (searchTokenRef.current !== token) return;
          setLines(updatedLines.slice(0, multiPv));
          if (updatedLines[0]) {
            cacheEval(targetFen, {
              score: updatedLines[0].score,
              bestMoveUci: updatedLines[0].pvUci[0] ?? '',
              secondBestScore: updatedLines[1]?.score,
              depth: updatedLines[0].depth,
            });
          }
          if (finished) {
            setEngineRunning(false);
          }
        }
      );

      if (searchTokenRef.current === token) {
        setEngineRunning(false);
      }
    },
    [cacheEval, depthLimit, multiPv, timeLimitMs]
  );

  // Trigger Stockfish analysis automatically when position or analysis toggle changes
  useEffect(() => {
    if (batchRating) return;
    if (isAnalyzing) {
      const prevFen = plyIndex > 0 ? historyFens[plyIndex - 1] : undefined;
      runEngineForFen(fen, prevFen);
    } else {
      stockfishEngine.stopSearch();
      setEngineRunning(false);
    }
    return () => {
      if (!batchRating) {
        stockfishEngine.stopSearch();
      }
    };
  }, [fen, isAnalyzing, batchRating, plyIndex, historyFens, runEngineForFen]);

  // Apply external initialFen if updated
  useEffect(() => {
    if (initialFen && validateFenString(initialFen).valid) {
      const c = new Chess(initialFen);
      chessRef.current = c;
      setFen(c.fen());
      setFenInput(c.fen());
      setHistorySans([]);
      setHistoryUcis([]);
      setHistoryFens([c.fen()]);
      setPlyIndex(0);
    }
  }, [initialFen]);

  const handleBoardMove = (
    from: string,
    to: string,
    promotion?: 'q' | 'r' | 'b' | 'n'
  ): boolean => {
    // Snapshot latest live eval for the position we are leaving
    if (lines[0] && !evalMapRef.current[fen]) {
      cacheEval(fen, {
        score: lines[0].score,
        bestMoveUci: lines[0].pvUci[0] ?? '',
        secondBestScore: lines[1]?.score,
        depth: lines[0].depth,
      });
    }

    const c = new Chess(fen);
    try {
      const move = c.move({ from, to, promotion });
      if (!move) return false;
      const nextFen = c.fen();
      const uci = `${move.from}${move.to}${move.promotion ?? ''}`;

      // Branch from current plyIndex
      const nextSans = [...historySans.slice(0, plyIndex), move.san];
      const nextUcis = [...historyUcis.slice(0, plyIndex), uci];
      const nextFens = [...historyFens.slice(0, plyIndex + 1), nextFen];

      chessRef.current = c;
      setHistorySans(nextSans);
      setHistoryUcis(nextUcis);
      setHistoryFens(nextFens);
      setPlyIndex(nextFens.length - 1);
      setFen(nextFen);
      setFenInput(nextFen);
      setFenError(null);

      soundFx.playMove(move, c.inCheck(), settings.soundEnabled);
      if (c.isCheckmate()) {
        window.setTimeout(() => {
          soundFx.play('gameOver', settings.soundEnabled);
        }, 160);
      }
      return true;
    } catch {
      soundFx.play('error', settings.soundEnabled);
      return false;
    }
  };

  const jumpToPly = (idx: number) => {
    const clamped = Math.max(0, Math.min(historyFens.length - 1, idx));
    const targetFen = historyFens[clamped];
    const c = new Chess(targetFen);
    chessRef.current = c;
    if (clamped !== plyIndex) {
      if (clamped > 0) {
        soundFx.playMove({ san: historySans[clamped - 1] }, c.inCheck(), settings.soundEnabled);
      } else {
        soundFx.play('move', settings.soundEnabled);
      }
    }
    setPlyIndex(clamped);
    setFen(targetFen);
    setFenInput(targetFen);
  };

  const handleLoadFen = (e?: React.FormEvent) => {
    e?.preventDefault();
    const check = validateFenString(fenInput);
    if (!check.valid) {
      setFenError(check.error ?? 'Invalid FEN');
      return;
    }
    const c = new Chess(fenInput.trim());
    chessRef.current = c;
    setFen(c.fen());
    setFenInput(c.fen());
    setHistorySans([]);
    setHistoryUcis([]);
    setHistoryFens([c.fen()]);
    setPlyIndex(0);
    setFenError(null);
  };

  const handleImportPgn = () => {
    const parsed = parsePgnToMovesAndMeta(pgnDraft);
    if (!parsed.valid) {
      setPgnError(parsed.error ?? 'Invalid PGN');
      return;
    }
    const replay = new Chess();
    const fens: string[] = [replay.fen()];
    const sans: string[] = [];
    const ucis: string[] = [];
    for (const san of parsed.sans) {
      const m = replay.move(san);
      if (m) {
        sans.push(m.san);
        ucis.push(`${m.from}${m.to}${m.promotion ?? ''}`);
        fens.push(replay.fen());
      }
    }
    chessRef.current = replay;
    setHistorySans(sans);
    setHistoryUcis(ucis);
    setHistoryFens(fens);
    setPlyIndex(fens.length - 1);
    setFen(replay.fen());
    setFenInput(replay.fen());
    setPgnError(null);
    setPgnModalOpen(false);
    setPgnDraft('');
  };

  const handleResetStart = () => {
    const start = new Chess();
    chessRef.current = start;
    setFen(start.fen());
    setFenInput(start.fen());
    setHistorySans([]);
    setHistoryUcis([]);
    setHistoryFens([start.fen()]);
    setPlyIndex(0);
    setFenError(null);
  };

  const handleRateAllMoves = async () => {
    if (historyFens.length < 2) return;
    batchCancelRef.current = false;
    searchTokenRef.current += 1;
    stockfishEngine.stopSearch();
    setBatchRating(true);
    setBatchProgress(0);

    try {
      for (let i = 0; i < historyFens.length; i++) {
        if (batchCancelRef.current) break;
        const targetFen = historyFens[i];
        if (!evalMapRef.current[targetFen]) {
          const c = new Chess(targetFen);
          if (c.isCheckmate()) {
            cacheEval(targetFen, {
              score: { type: 'mate', value: 0 },
              bestMoveUci: '',
              depth: 99,
            });
          } else if (c.isDraw()) {
            cacheEval(targetFen, {
              score: { type: 'cp', value: 0 },
              bestMoveUci: '',
              depth: 99,
            });
          } else {
            const pvLines = await stockfishEngine.evaluatePositionMultiPvOnce(
              targetFen,
              2,
              10,
              210
            );
            if (pvLines[0]) {
              cacheEval(targetFen, {
                score: pvLines[0].score,
                bestMoveUci: pvLines[0].pvUci[0] ?? '',
                secondBestScore: pvLines[1]?.score,
                depth: pvLines[0].depth,
              });
            }
          }
        }
        setBatchProgress(Math.round(((i + 1) / historyFens.length) * 100));
      }
    } finally {
      setBatchRating(false);
    }
  };

  const handlePlayPvMove = (uci: string) => {
    if (!uci || uci.length < 4) return;
    handleBoardMove(
      uci.slice(0, 2),
      uci.slice(2, 4),
      uci.length > 4 ? (uci[4] as 'q' | 'r' | 'b' | 'n') : undefined
    );
  };

  const handleSaveCurrentPosition = () => {
    const topLine = lines[0];
    const title =
      saveTitle.trim() ||
      (opening.name !== 'Unclassified Opening'
        ? opening.name
        : `Study · Move ${Math.ceil(plyIndex / 2) || 1}`);
    onSavePosition({
      id: `pos-${Date.now()}`,
      title,
      fen,
      notes: topLine
        ? `Stockfish depth ${topLine.depth}: ${formatEvalScore(topLine.score)} · Best ${topLine.pvSan[0] ?? ''}`
        : 'Saved custom analysis position',
      evalText: topLine ? formatEvalScore(topLine.score) : undefined,
      bestMoveSan: topLine?.pvSan[0],
      savedAt: new Date().toISOString(),
    });
    setSaveTitle('');
  };

  const topLine = lines[0] ?? null;

  const reviewedByPly = useMemo(() => {
    const map = new Map<number, ReviewedMove>();
    for (let i = 0; i < historySans.length; i++) {
      const fenBefore = historyFens[i];
      const fenAfter = historyFens[i + 1];
      const san = historySans[i];
      const uci = historyUcis[i];
      if (!fenBefore || !fenAfter || !san || !uci) continue;

      const evalBeforeEntry = evalMap[fenBefore];
      const evalAfterEntry = evalMap[fenAfter];
      if (!evalBeforeEntry || !evalAfterEntry) continue;

      const color = i % 2 === 0 ? 'w' : 'b';
      const bestMoveUci = evalBeforeEntry.bestMoveUci || uci;
      const bestMoveSan = uciLineToSan(fenBefore, [bestMoveUci], 1)[0] ?? san;

      const isBook = isOpeningBookMove(historySans.slice(0, i + 1));
      const isSacrifice = !isBook && isSacrificeMove(fenBefore, uci);

      const res = classifyMove({
        playedUci: uci,
        bestMoveUci,
        evalBefore: evalBeforeEntry.score,
        evalAfter: evalAfterEntry.score,
        secondBestEval: evalBeforeEntry.secondBestScore,
        color,
        isSacrifice,
        isBook,
      });

      map.set(i + 1, {
        ply: i + 1,
        moveNumber: Math.floor(i / 2) + 1,
        color,
        san,
        uci,
        fenBefore,
        fenAfter,
        evalBefore: evalBeforeEntry.score,
        evalAfter: evalAfterEntry.score,
        bestMoveUci,
        bestMoveSan,
        classification: res.classification,
        cpLoss: res.cpLoss,
        winProbBefore: res.winProbBefore,
        winProbAfter: res.winProbAfter,
        winProbLoss: res.winProbLoss,
        isCritical:
          res.classification === 'brilliant' ||
          res.classification === 'great' ||
          res.classification === 'mistake' ||
          res.classification === 'missed_win' ||
          res.classification === 'blunder',
      });
    }
    return map;
  }, [evalMap, historyFens, historySans, historyUcis]);

  const liveAccuracySummary = useMemo(() => {
    const list = Array.from(reviewedByPly.values());
    const whiteMoves = list.filter((m) => m.color === 'w');
    const blackMoves = list.filter((m) => m.color === 'b');
    const whiteAccuracy =
      whiteMoves.length > 0 ? calculateAccuracyFromMoves(list, 'w') : null;
    const blackAccuracy =
      blackMoves.length > 0 ? calculateAccuracyFromMoves(list, 'b') : null;
    const whiteAcpl = whiteMoves.length > 0 ? calculateAcplFromMoves(list, 'w') : null;
    const blackAcpl = blackMoves.length > 0 ? calculateAcplFromMoves(list, 'b') : null;
    return {
      whiteAccuracy,
      blackAccuracy,
      whiteAcpl,
      blackAcpl,
      whiteEstRating:
        whiteAccuracy !== null ? estimatePerformanceRating(whiteAccuracy, 1500) : null,
      blackEstRating:
        blackAccuracy !== null ? estimatePerformanceRating(blackAccuracy, 1500) : null,
      ratedCount: list.length,
      unratedCount: Math.max(0, historySans.length - list.length),
    };
  }, [historySans.length, reviewedByPly]);

  const currentMoveReview = plyIndex > 0 ? reviewedByPly.get(plyIndex) : undefined;
  const currentMoveUci = plyIndex > 0 ? historyUcis[plyIndex - 1] : undefined;

  const arrows: BoardArrow[] = useMemo(() => {
    return lines.slice(0, 3).map((line, idx) => {
      const move = line.pvUci[0] ?? '';
      return {
        from: move.slice(0, 2),
        to: move.slice(2, 4),
        color: idx === 0 ? '#16A34A' : idx === 1 ? '#F59E0B' : '#64748B',
        opacity: idx === 0 ? 0.88 : 0.55,
      };
    });
  }, [lines]);

  const opening = useMemo(() => detectOpeningFromSan(historySans), [historySans]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Stockfish Analysis Studio
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {opening.eco} · {opening.name} · Live move ratings, accuracy %, and MultiPV explorer
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {historySans.length > 0 && (
            batchRating ? (
              <button
                type="button"
                onClick={() => {
                  batchCancelRef.current = true;
                  stockfishEngine.stopSearch();
                  setBatchRating(false);
                }}
                className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop Rating ({batchProgress}%)
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRateAllMoves}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                {liveAccuracySummary.unratedCount > 0
                  ? `Rate Moves (${liveAccuracySummary.unratedCount})`
                  : 'Re-Rate All Moves'}
              </button>
            )
          )}

          <button
            type="button"
            onClick={() => setIsAnalyzing((a) => !a)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              isAnalyzing
                ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                : 'bg-[#0F172A] dark:bg-slate-800 text-white hover:bg-slate-800'
            }`}
          >
            {isAnalyzing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isAnalyzing ? 'Stop Engine' : 'Start Engine'}
          </button>
          <button
            type="button"
            onClick={async () => {
              await stockfishEngine.restartEngine();
              if (isAnalyzing) runEngineForFen(fen);
            }}
            className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Restart Engine
          </button>
          <button
            type="button"
            onClick={() => setPgnModalOpen(true)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Import PGN
          </button>
        </div>
      </div>

      {/* Main Analysis Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Evaluation Bar + Board */}
        <div className="lg:col-span-7 flex flex-col items-center space-y-3">
          <div className="w-full max-w-[580px] flex items-stretch gap-3">
            <EvaluationBar
              score={topLine?.score ?? evalMap[fen]?.score ?? null}
              flipped={flipped}
              heightClassName="h-auto"
            />
            <div className="flex-1 min-w-0">
              <ChessBoard
                fen={fen}
                flipped={flipped}
                interactive={!batchRating}
                allowedColor="both"
                boardTheme={settings.boardTheme}
                pieceStyle={settings.pieceStyle}
                showCoordinates={settings.showCoordinates}
                showLegalMoves={settings.showLegalMoves}
                lastMove={
                  currentMoveUci
                    ? { from: currentMoveUci.slice(0, 2), to: currentMoveUci.slice(2, 4) }
                    : null
                }
                squareBadge={
                  currentMoveReview && currentMoveUci
                    ? {
                        square: currentMoveUci.slice(2, 4),
                        classification: currentMoveReview.classification,
                      }
                    : null
                }
                arrows={arrows}
                onMove={handleBoardMove}
                sizeClassName="w-full"
              />
            </div>
          </div>

          {/* Navigation & Board Bar */}
          <div className="w-full max-w-[580px] flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl px-3 py-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="First move"
                onClick={() => jumpToPly(0)}
                disabled={plyIndex === 0}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Previous move"
                onClick={() => jumpToPly(plyIndex - 1)}
                disabled={plyIndex === 0}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                Ply {plyIndex}/{historyFens.length - 1}
              </span>
              <button
                type="button"
                aria-label="Next move"
                onClick={() => jumpToPly(plyIndex + 1)}
                disabled={plyIndex >= historyFens.length - 1}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                Flip
              </button>
              <button
                type="button"
                onClick={handleResetStart}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                Start Pos
              </button>
            </div>
          </div>

          {/* Live Move Rating Coach Card */}
          {plyIndex > 0 && (
            <div
              data-testid="analysis-move-coach"
              className={`w-full max-w-[580px] rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                currentMoveReview
                  ? MOVE_CLASSIFICATION_META[currentMoveReview.classification].surfaceClass
                  : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800'
              }`}
            >
              {currentMoveReview ? (
                <>
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      style={{
                        borderColor:
                          MOVE_CLASSIFICATION_META[currentMoveReview.classification].hex,
                      }}
                      className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 border-2 text-lg flex items-center justify-center shrink-0 shadow-sm"
                      aria-hidden="true"
                    >
                      {MOVE_CLASSIFICATION_META[currentMoveReview.classification].emoji}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        <span className="font-mono text-slate-900 dark:text-white">
                          {currentMoveReview.moveNumber}
                          {currentMoveReview.color === 'w' ? '.' : '...'}
                          {currentMoveReview.san}
                        </span>
                        <span
                          className={
                            MOVE_CLASSIFICATION_META[currentMoveReview.classification].textClass
                          }
                        >
                          {MOVE_CLASSIFICATION_META[currentMoveReview.classification].emoji}{' '}
                          {MOVE_CLASSIFICATION_META[currentMoveReview.classification].label}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                        {describeMoveClassification(currentMoveReview)}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold tabular-nums px-2.5 py-1 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-700 text-slate-800 dark:text-slate-200 shrink-0">
                    {formatEvalScore(currentMoveReview.evalAfter)}
                  </span>
                </>
              ) : (
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Evaluating {Math.ceil(plyIndex / 2)}
                  {plyIndex % 2 === 1 ? '.' : '...'}
                  {historySans[plyIndex - 1]} with Stockfish 19...
                </div>
              )}
            </div>
          )}

          {/* Move History with Rating Emojis */}
          {historySans.length > 0 && (
            <div className="w-full max-w-[580px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Played Moves &amp; Ratings
                </span>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {liveAccuracySummary.ratedCount}/{historySans.length} rated
                </span>
              </div>
              <div
                data-testid="analysis-move-strip"
                className="flex flex-wrap gap-1.5 max-h-[120px] overflow-y-auto thin-scrollbar"
              >
                {historySans.map((san, idx) => {
                  const ply = idx + 1;
                  const mv = reviewedByPly.get(ply);
                  const meta = mv ? MOVE_CLASSIFICATION_META[mv.classification] : null;
                  const moveNum = Math.floor(idx / 2) + 1;
                  const prefix = idx % 2 === 0 ? `${moveNum}.` : `${moveNum}...`;
                  return (
                    <button
                      key={ply}
                      type="button"
                      onClick={() => jumpToPly(ply)}
                      className={`px-2 py-1 rounded-lg text-xs font-mono flex items-center gap-1 cursor-pointer transition-colors ${
                        plyIndex === ply
                          ? 'bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 font-semibold'
                          : 'bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span>
                        {prefix} {san}
                      </span>
                      {meta && (
                        <span title={meta.label} className="text-[11px] leading-none">
                          {meta.emoji}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Panel: Live Accuracy, Engine Readout, Candidate Lines, FEN, Saved Positions */}
        <div className="lg:col-span-5 space-y-4">
          {/* Live Accuracy & Estimated Game Rating Card */}
          {historySans.length > 0 && (
            <section
              data-testid="analysis-accuracy-card"
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Live Accuracy &amp; Estimated Rating
                </h2>
                {batchRating && (
                  <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                    Rating {batchProgress}%
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 px-3 py-2.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">White</span>
                    {liveAccuracySummary.whiteEstRating !== null && (
                      <span className="font-mono font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                        Est. {liveAccuracySummary.whiteEstRating}
                      </span>
                    )}
                  </div>
                  <div
                    data-testid="analysis-white-accuracy"
                    className="text-xl font-display font-bold text-slate-900 dark:text-white tabular-nums mt-0.5"
                  >
                    {liveAccuracySummary.whiteAccuracy !== null
                      ? `${liveAccuracySummary.whiteAccuracy}%`
                      : '—'}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                    {liveAccuracySummary.whiteAcpl !== null
                      ? `Avg Loss: ${liveAccuracySummary.whiteAcpl} cp`
                      : 'Play White move'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 px-3 py-2.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">Black</span>
                    {liveAccuracySummary.blackEstRating !== null && (
                      <span className="font-mono font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                        Est. {liveAccuracySummary.blackEstRating}
                      </span>
                    )}
                  </div>
                  <div
                    data-testid="analysis-black-accuracy"
                    className="text-xl font-display font-bold text-slate-900 dark:text-white tabular-nums mt-0.5"
                  >
                    {liveAccuracySummary.blackAccuracy !== null
                      ? `${liveAccuracySummary.blackAccuracy}%`
                      : '—'}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                    {liveAccuracySummary.blackAcpl !== null
                      ? `Avg Loss: ${liveAccuracySummary.blackAcpl} cp`
                      : 'Play Black move'}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Engine Telemetry & MultiPV Lines */}
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Stockfish 19 Engine Lines
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                  {engineRunning
                    ? `Searching · Depth ${topLine?.depth ?? 0}/${depthLimit}`
                    : isAnalyzing
                      ? `Depth ${topLine?.depth ?? depthLimit} complete`
                      : 'Engine paused'}
                  {topLine?.nps ? ` · ${Math.round(topLine.nps / 1000)}k nps` : ''}
                </p>
              </div>
              <div className="text-right">
                <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {topLine
                    ? formatEvalScore(topLine.score)
                    : evalMap[fen]
                      ? formatEvalScore(evalMap[fen].score)
                      : '0.00'}
                </span>
              </div>
            </div>

            {/* Depth / Time / MultiPV sliders */}
            <div className="grid grid-cols-3 gap-2 pt-1 pb-2 border-b border-slate-100 dark:border-slate-800 text-xs">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Depth ({depthLimit})
                </label>
                <select
                  aria-label="Analysis depth"
                  value={depthLimit}
                  onChange={(e) => setDepthLimit(Number(e.target.value))}
                  className="w-full px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs"
                >
                  {[10, 12, 15, 18, 20].map((d) => (
                    <option key={d} value={d}>
                      Depth {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Budget
                </label>
                <select
                  aria-label="Analysis time budget"
                  value={timeLimitMs}
                  onChange={(e) => setTimeLimitMs(Number(e.target.value))}
                  className="w-full px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs"
                >
                  <option value={1200}>1.2s</option>
                  <option value={2500}>2.5s</option>
                  <option value={4500}>4.5s</option>
                  <option value={8000}>8.0s</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Lines (MultiPV)
                </label>
                <select
                  aria-label="MultiPV lines"
                  value={multiPv}
                  onChange={(e) => setMultiPv(Number(e.target.value))}
                  className="w-full px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'Line' : 'Lines'}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Candidate Lines */}
            <div className="space-y-1.5" data-testid="analysis-lines">
              {lines.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  {engineRunning
                    ? 'Calculating candidate variations...'
                    : 'Start engine to view MultiPV lines.'}
                </div>
              ) : (
                lines.map((line) => (
                  <button
                    key={line.multipv}
                    type="button"
                    onClick={() => handlePlayPvMove(line.pvUci[0])}
                    className="w-full text-left px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-amber-50 dark:hover:bg-amber-950/30 border border-slate-100 dark:border-slate-800 flex items-center gap-3 transition-colors cursor-pointer"
                  >
                    <span
                      className={`font-mono text-xs font-bold tabular-nums w-14 shrink-0 text-center py-0.5 rounded-md ${
                        line.score.value >= 0
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {formatEvalScore(line.score)}
                    </span>
                    <span className="text-xs font-mono text-slate-700 dark:text-slate-200 truncate">
                      {line.pvSan.join(' ')}
                    </span>
                  </button>
                ))
              )}
            </div>
          </section>

          {/* FEN Import / Export */}
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Position FEN
              </h2>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(fen).catch(() => {});
                  setCopiedFen(true);
                  window.setTimeout(() => setCopiedFen(false), 1600);
                }}
                className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer"
              >
                {copiedFen ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedFen ? 'Copied' : 'Copy FEN'}
              </button>
            </div>

            <form onSubmit={handleLoadFen} className="flex gap-2">
              <input
                type="text"
                aria-label="FEN string"
                value={fenInput}
                onChange={(e) => setFenInput(e.target.value)}
                className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 focus:border-amber-500 focus:outline-none"
                placeholder="Paste FEN string..."
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold hover:bg-slate-800 cursor-pointer shrink-0"
              >
                Load
              </button>
            </form>
            {fenError && (
              <p className="text-xs text-rose-600 dark:text-rose-400">{fenError}</p>
            )}

            {/* Save Position */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex gap-2">
              <input
                type="text"
                aria-label="Position title"
                value={saveTitle}
                onChange={(e) => setSaveTitle(e.target.value)}
                placeholder="Label to bookmark position..."
                className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border border-transparent focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveCurrentPosition}
                className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1 cursor-pointer shrink-0"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
          </section>

          {/* Saved Positions */}
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Saved Positions ({savedPositions.length})
            </h2>
            {savedPositions.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">No saved positions yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-[160px] overflow-y-auto thin-scrollbar">
                {savedPositions.map((pos) => (
                  <div
                    key={pos.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const c = new Chess(pos.fen);
                        chessRef.current = c;
                        setFen(c.fen());
                        setFenInput(c.fen());
                        setHistorySans([]);
                        setHistoryUcis([]);
                        setHistoryFens([c.fen()]);
                        setPlyIndex(0);
                      }}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate hover:text-amber-600">
                        {pos.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {pos.notes}
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete saved position ${pos.title}`}
                      onClick={() => onDeletePosition(pos.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* PGN Import Modal */}
      {pgnModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          role="dialog"
          aria-label="Import PGN"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-5 shadow-xl space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Import PGN to Analysis Board
            </h2>
            <textarea
              rows={6}
              value={pgnDraft}
              onChange={(e) => setPgnDraft(e.target.value)}
              placeholder="Paste PGN notation (e.g. 1. e4 e5 2. Nf3 Nc6 3. Bb5 a6)..."
              className="w-full p-3 text-xs font-mono rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 focus:border-amber-500 focus:outline-none"
            />
            {pgnError && <p className="text-xs text-rose-600">{pgnError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPgnModalOpen(false);
                  setPgnError(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportPgn}
                className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
              >
                Load PGN
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
