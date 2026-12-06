import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Check,
  Copy,
  Cpu,
  Flag,
  Handshake,
  RotateCcw,
  SearchCheck,
  SkipBack,
  Undo2,
  RefreshCw,
} from 'lucide-react';
import { ChessBoard } from '../components/ChessBoard';
import { ChessPieceSvg } from '../components/ChessPieceSvg';
import { DIFFICULTIES, TIME_CONTROLS } from '../constants/chessConfig';
import { stockfishEngine } from '../services/stockfishEngine';
import type {
  AppSettings,
  ChessColor,
  DifficultyKey,
  GameResult,
  PlayerColorChoice,
  StoredGame,
  TimeControlKey,
} from '../types/chess';
import { calculateEloDelta, detectOpeningFromSan } from '../utils/chessAnalytics';
import { computeCapturedFromFen, formatClock } from '../utils/chessHelpers';
import { soundFx } from '../utils/soundEffects';

interface PlayChessViewProps {
  settings: AppSettings;
  playerName: string;
  playerAvatar?: string;
  currentRating: number | null;
  initialConfig?: {
    difficulty: DifficultyKey;
    color: PlayerColorChoice;
    timeControl: TimeControlKey;
    nonce: number;
  };
  onSaveFinishedGame: (game: StoredGame) => void;
  onOpenReview: (gameId: string) => void;
}

interface GameOverInfo {
  result: GameResult;
  reason: string;
  savedGameId: string;
  ratingDelta: number | null;
}

export const PlayChessView: React.FC<PlayChessViewProps> = ({
  settings,
  playerName,
  playerAvatar,
  currentRating,
  initialConfig,
  onSaveFinishedGame,
  onOpenReview,
}) => {
  const [difficulty, setDifficulty] = useState<DifficultyKey>(
    initialConfig?.difficulty ?? 'medium'
  );
  const [colorChoice, setColorChoice] = useState<PlayerColorChoice>(
    initialConfig?.color ?? 'white'
  );
  const [timeControl, setTimeControl] = useState<TimeControlKey>(
    initialConfig?.timeControl ?? 'rapid'
  );

  const [playerColor, setPlayerColor] = useState<ChessColor>(() =>
    colorChoice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : colorChoice === 'black' ? 'b' : 'w'
  );
  const [flipped, setFlipped] = useState<boolean>(
    settings.defaultOrientation === 'black'
      ? true
      : settings.defaultOrientation === 'white'
        ? false
        : playerColor === 'b'
  );

  const chessRef = useRef<Chess>(new Chess());
  const [fen, setFen] = useState<string>(chessRef.current.fen());
  const [sanHistory, setSanHistory] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [engineThinking, setEngineThinking] = useState<boolean>(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [gameOver, setGameOver] = useState<GameOverInfo | null>(null);
  const [drawStatusMsg, setDrawStatusMsg] = useState<string | null>(null);
  const [copiedPgn, setCopiedPgn] = useState(false);

  const tcConfig = TIME_CONTROLS[timeControl];
  const [whiteTime, setWhiteTime] = useState<number>(tcConfig.initialSeconds);
  const [blackTime, setBlackTime] = useState<number>(tcConfig.initialSeconds);
  const matchIdRef = useRef<number>(1);
  const savedMatchIdsRef = useRef<Set<number>>(new Set());

  const finalizeGame = useCallback(
    (result: GameResult, reason: string) => {
      const mId = matchIdRef.current;
      if (savedMatchIdsRef.current.has(mId)) return;
      savedMatchIdsRef.current.add(mId);

      stockfishEngine.stopSearch();
      setEngineThinking(false);
      soundFx.play('gameOver', settings.soundEnabled);

      const chess = chessRef.current;
      const diffCfg = DIFFICULTIES[difficulty];
      const delta =
        currentRating !== null
          ? calculateEloDelta(currentRating, diffCfg.eloEstimate, result)
          : null;
      const history = chess.history();
      const opening = detectOpeningFromSan(history);
      const resultTag =
        result === 'draw'
          ? '1/2-1/2'
          : (result === 'win' && playerColor === 'w') ||
              (result === 'loss' && playerColor === 'b')
            ? '1-0'
            : '0-1';

      chess.setHeader('Event', 'Crownline Stockfish Match');
      chess.setHeader('White', playerColor === 'w' ? playerName : `Stockfish 19 (${diffCfg.label})`);
      chess.setHeader('Black', playerColor === 'b' ? playerName : `Stockfish 19 (${diffCfg.label})`);
      chess.setHeader('Result', resultTag);

      const newGame: StoredGame = {
        id: `game-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        playedAt: new Date().toISOString(),
        opponentName: `Stockfish 19 · ${diffCfg.label}`,
        opponentRating: diffCfg.eloEstimate,
        difficulty,
        playerColor,
        result,
        resultReason: reason,
        timeControl,
        moveCount: Math.max(1, Math.ceil(history.length / 2)),
        pgn: chess.pgn(),
        finalFen: chess.fen(),
        opening: opening.name,
        openingEco: opening.eco,
        ratingBefore: currentRating,
        ratingAfter:
          currentRating !== null && delta !== null
            ? Math.max(400, currentRating + delta)
            : null,
        ratingDelta: delta,
        source: 'played',
      };

      onSaveFinishedGame(newGame);
      setGameOver({ result, reason, savedGameId: newGame.id, ratingDelta: delta });
    },
    [
      currentRating,
      difficulty,
      onSaveFinishedGame,
      playerColor,
      playerName,
      settings.soundEnabled,
      timeControl,
    ]
  );

  const checkTerminalState = useCallback((): boolean => {
    const chess = chessRef.current;
    if (!chess.isGameOver()) return false;

    if (chess.isCheckmate()) {
      const winnerColor: ChessColor = chess.turn() === 'w' ? 'b' : 'w';
      const result: GameResult = winnerColor === playerColor ? 'win' : 'loss';
      finalizeGame(result, 'Checkmate');
      return true;
    }
    if (chess.isStalemate()) {
      finalizeGame('draw', 'Stalemate');
      return true;
    }
    if (chess.isThreefoldRepetition()) {
      finalizeGame('draw', 'Threefold Repetition');
      return true;
    }
    if (chess.isInsufficientMaterial()) {
      finalizeGame('draw', 'Insufficient Material');
      return true;
    }
    finalizeGame('draw', '50-Move Rule');
    return true;
  }, [finalizeGame, playerColor]);

  const requestEngineMove = useCallback(
    async (activeMatchId: number) => {
      const chess = chessRef.current;
      if (chess.isGameOver() || chess.turn() === playerColor) return;

      setEngineThinking(true);
      setEngineError(null);
      try {
        const res = await stockfishEngine.playBestMove(chess.fen(), difficulty);
        if (matchIdRef.current !== activeMatchId) return;

        const from = res.bestmove.slice(0, 2);
        const to = res.bestmove.slice(2, 4);
        const promotion = res.bestmove.length > 4 ? (res.bestmove[4] as 'q' | 'r' | 'b' | 'n') : undefined;

        const move = chess.move({ from, to, promotion });
        if (move) {
          setFen(chess.fen());
          setSanHistory(chess.history());
          setLastMove({ from: move.from, to: move.to });

          soundFx.playMove(move, chess.inCheck(), settings.soundEnabled);

          checkTerminalState();
        }
      } catch (err) {
        if (matchIdRef.current !== activeMatchId) return;
        const msg = err instanceof Error ? err.message : 'Engine error';
        if (!msg.includes('superseded')) {
          setEngineError(msg);
        }
      } finally {
        if (matchIdRef.current === activeMatchId) {
          setEngineThinking(false);
        }
      }
    },
    [checkTerminalState, difficulty, playerColor, settings.soundEnabled]
  );

  const startNewMatch = useCallback(
    (
      nextDiff: DifficultyKey = difficulty,
      nextColorChoice: PlayerColorChoice = colorChoice,
      nextTc: TimeControlKey = timeControl
    ) => {
      stockfishEngine.stopSearch();
      matchIdRef.current += 1;
      const newMatchId = matchIdRef.current;

      const resolvedColor: ChessColor =
        nextColorChoice === 'random'
          ? Math.random() < 0.5
            ? 'w'
            : 'b'
          : nextColorChoice === 'black'
            ? 'b'
            : 'w';

      chessRef.current = new Chess();
      setDifficulty(nextDiff);
      setColorChoice(nextColorChoice);
      setTimeControl(nextTc);
      setPlayerColor(resolvedColor);
      setFlipped(
        settings.defaultOrientation === 'black'
          ? true
          : settings.defaultOrientation === 'white'
            ? false
            : resolvedColor === 'b'
      );
      setFen(chessRef.current.fen());
      setSanHistory([]);
      setLastMove(null);
      setGameOver(null);
      setDrawStatusMsg(null);
      setEngineError(null);
      setEngineThinking(false);
      const secs = TIME_CONTROLS[nextTc].initialSeconds;
      setWhiteTime(secs);
      setBlackTime(secs);

      // If player chose Black, Stockfish opens as White!
      if (resolvedColor === 'b') {
        window.setTimeout(() => {
          if (matchIdRef.current === newMatchId) {
            requestEngineMove(newMatchId);
          }
        }, 250);
      }
    },
    [colorChoice, difficulty, requestEngineMove, settings.defaultOrientation, timeControl]
  );

  // Sync with Quick Play navigation trigger
  const lastAppliedNonceRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (initialConfig && initialConfig.nonce !== lastAppliedNonceRef.current) {
      lastAppliedNonceRef.current = initialConfig.nonce;
      startNewMatch(initialConfig.difficulty, initialConfig.color, initialConfig.timeControl);
    }
  }, [initialConfig, startNewMatch]);

  // Cleanup active search on unmount
  useEffect(() => {
    return () => {
      stockfishEngine.stopSearch();
    };
  }, []);

  // Live chess clock countdown
  useEffect(() => {
    if (timeControl === 'unlimited' || gameOver) return;
    if (sanHistory.length === 0 && playerColor === 'w') return; // Wait until White's first move

    const turn = chessRef.current.turn();
    const timer = window.setInterval(() => {
      if (turn === 'w') {
        setWhiteTime((prev) => {
          if (prev <= 1) {
            window.clearInterval(timer);
            finalizeGame(playerColor === 'w' ? 'loss' : 'win', 'Time Out');
            return 0;
          }
          return prev - 1;
        });
      } else {
        setBlackTime((prev) => {
          if (prev <= 1) {
            window.clearInterval(timer);
            finalizeGame(playerColor === 'b' ? 'loss' : 'win', 'Time Out');
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [timeControl, gameOver, sanHistory.length, fen, playerColor, finalizeGame]);

  const handlePlayerMove = (
    from: string,
    to: string,
    promotion?: 'q' | 'r' | 'b' | 'n'
  ): boolean => {
    if (gameOver || engineThinking) return false;
    const chess = chessRef.current;
    if (chess.turn() !== playerColor) return false;

    try {
      const move = chess.move({ from, to, promotion });
      if (!move) return false;

      setFen(chess.fen());
      setSanHistory(chess.history());
      setLastMove({ from: move.from, to: move.to });
      setDrawStatusMsg(null);

      soundFx.playMove(move, chess.inCheck(), settings.soundEnabled);

      const ended = checkTerminalState();
      if (!ended) {
        const currentMatchId = matchIdRef.current;
        requestEngineMove(currentMatchId);
      }
      return true;
    } catch {
      soundFx.play('error', settings.soundEnabled);
      return false;
    }
  };

  const handleUndo = () => {
    if (gameOver || sanHistory.length === 0) return;
    stockfishEngine.stopSearch();
    matchIdRef.current += 1;
    setEngineThinking(false);

    const chess = chessRef.current;
    // Undo back to the player's turn
    chess.undo();
    if (chess.turn() !== playerColor && chess.history().length > 0) {
      chess.undo();
    }
    const hist = chess.history({ verbose: true });
    const prevLast = hist[hist.length - 1];
    setFen(chess.fen());
    setSanHistory(chess.history());
    setLastMove(prevLast ? { from: prevLast.from, to: prevLast.to } : null);
    soundFx.play('move', settings.soundEnabled);
  };

  const handleOfferDraw = async () => {
    if (gameOver || engineThinking || sanHistory.length < 4) {
      setDrawStatusMsg('Play at least 2 full moves before offering a draw.');
      return;
    }
    setEngineThinking(true);
    setDrawStatusMsg('Stockfish is evaluating your draw offer...');
    try {
      const line = await stockfishEngine.evaluatePositionOnce(chessRef.current.fen(), 10, 400);
      setEngineThinking(false);
      if (!line) {
        setDrawStatusMsg('Draw declined.');
        return;
      }
      // Score is from White's perspective; engine accepts if engine isn't ahead by > 0.60 pawns
      const engineAdvantageCp =
        playerColor === 'w' ? -line.score.value : line.score.value;
      if (line.score.type === 'cp' && engineAdvantageCp <= 60) {
        finalizeGame('draw', 'Draw by Agreement');
      } else {
        setDrawStatusMsg('Stockfish declined the draw offer.');
      }
    } catch {
      setEngineThinking(false);
      setDrawStatusMsg('Draw declined.');
    }
  };

  const handleCopyPgn = () => {
    const pgn = chessRef.current.pgn() || '*';
    navigator.clipboard?.writeText(pgn).catch(() => {});
    setCopiedPgn(true);
    window.setTimeout(() => setCopiedPgn(false), 1800);
  };

  const captured = useMemo(() => computeCapturedFromFen(fen), [fen]);
  const movePairs = useMemo(() => {
    const pairs: { number: number; white?: string; black?: string }[] = [];
    for (let i = 0; i < sanHistory.length; i += 2) {
      pairs.push({
        number: Math.floor(i / 2) + 1,
        white: sanHistory[i],
        black: sanHistory[i + 1],
      });
    }
    return pairs;
  }, [sanHistory]);

  const diffCfg = DIFFICULTIES[difficulty];
  const topIsBlack = !flipped;
  const topColor: ChessColor = topIsBlack ? 'b' : 'w';
  const bottomColor: ChessColor = topIsBlack ? 'w' : 'b';

  const renderPlayerStrip = (sideColor: ChessColor) => {
    const isHuman = sideColor === playerColor;
    const isTurn = !gameOver && chessRef.current.turn() === sideColor;
    const capturedPieces = sideColor === 'w' ? captured.capturedByWhite : captured.capturedByBlack;
    const adv =
      sideColor === 'w'
        ? captured.whiteAdvantage > 0
          ? captured.whiteAdvantage
          : 0
        : captured.whiteAdvantage < 0
          ? Math.abs(captured.whiteAdvantage)
          : 0;
    const clockVal = sideColor === 'w' ? whiteTime : blackTime;

    return (
      <div
        className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border transition-colors ${
          isTurn
            ? 'bg-white dark:bg-slate-900 border-amber-400/80 shadow-xs'
            : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border overflow-hidden ${
              sideColor === 'w'
                ? 'bg-white border-slate-200 text-slate-900'
                : 'bg-slate-800 border-slate-700 text-white'
            }`}
          >
            {isHuman ? (
              playerAvatar ? (
                <img
                  src={playerAvatar}
                  alt={playerName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-bold">{playerName.slice(0, 2).toUpperCase()}</span>
              )
            ) : (
              <Cpu className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {isHuman ? playerName : `Stockfish 19 · ${diffCfg.label}`}
              </span>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                ({isHuman ? (currentRating !== null ? currentRating : 'Unrated') : diffCfg.eloEstimate})
              </span>
              {!isHuman && engineThinking && (
                <span className="text-xs font-medium text-amber-600 dark:text-amber-400 animate-pulse">
                  Thinking...
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 min-h-[18px] mt-0.5">
              {capturedPieces.map((p, idx) => (
                <span key={`${p}-${idx}`} className="w-4 h-4 inline-block">
                  <ChessPieceSvg
                    type={p}
                    color={sideColor === 'w' ? 'b' : 'w'}
                    styleId={settings.pieceStyle}
                  />
                </span>
              ))}
              {adv > 0 && (
                <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 ml-1 tabular-nums">
                  +{adv}
                </span>
              )}
            </div>
          </div>
        </div>

        <div
          className={`px-3 py-1.5 rounded-lg font-mono text-sm font-bold tabular-nums shrink-0 ${
            isTurn
              ? 'bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950'
              : 'bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
          }`}
        >
          {timeControl === 'unlimited' ? '∞' : formatClock(clockVal)}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Play vs Stockfish 19
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {diffCfg.description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Flip Board
          </button>
          <button
            type="button"
            onClick={() => startNewMatch(difficulty, colorChoice, timeControl)}
            className="px-3.5 py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-amber-400 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restart Match
          </button>
        </div>
      </div>

      {/* Play workspace layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Board column */}
        <div className="lg:col-span-7 xl:col-span-7 flex flex-col items-center">
          <div className="w-full max-w-[560px] space-y-2.5">
            {renderPlayerStrip(topColor)}

            <ChessBoard
              fen={fen}
              flipped={flipped}
              interactive={!gameOver && !engineThinking && chessRef.current.turn() === playerColor}
              allowedColor={playerColor}
              boardTheme={settings.boardTheme}
              pieceStyle={settings.pieceStyle}
              showCoordinates={settings.showCoordinates}
              showLegalMoves={settings.showLegalMoves}
              lastMove={lastMove}
              onMove={handlePlayerMove}
              sizeClassName="w-full"
            />

            {renderPlayerStrip(bottomColor)}
          </div>
        </div>

        {/* Right Match Controls & Move Sheet */}
        <div className="lg:col-span-5 xl:col-span-5 space-y-4">
          {/* Game Over Result Banner */}
          {gameOver && (
            <div
              className="rounded-2xl bg-[#0F172A] text-white p-5 shadow-md space-y-3"
              data-testid="game-over-banner"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                  Match Complete · {gameOver.reason}
                </span>
                <span className="font-mono text-xs font-semibold tabular-nums text-slate-300">
                  {gameOver.ratingDelta !== null
                    ? `${gameOver.ratingDelta >= 0 ? `+${gameOver.ratingDelta}` : gameOver.ratingDelta} Elo`
                    : 'Unrated Match'}
                </span>
              </div>
              <h2 className="text-xl font-bold font-display">
                {gameOver.result === 'win'
                  ? 'Victory! You defeated Stockfish.'
                  : gameOver.result === 'loss'
                    ? 'Stockfish wins this match.'
                    : 'Match drawn.'}
              </h2>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenReview(gameOver.savedGameId)}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <SearchCheck className="w-4 h-4" />
                  Review Game
                </button>
                <button
                  type="button"
                  onClick={() => startNewMatch(difficulty, colorChoice, timeControl)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Play Again
                </button>
              </div>
            </div>
          )}

          {engineError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <span>Engine warning: {engineError}</span>
              <button
                type="button"
                onClick={() => stockfishEngine.restartEngine()}
                className="underline font-semibold cursor-pointer"
              >
                Restart Engine
              </button>
            </div>
          )}

          {drawStatusMsg && !gameOver && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
              {drawStatusMsg}
            </div>
          )}

          {/* Setup Controls Card */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Match Settings
            </h2>

            <div className="grid grid-cols-4 gap-1.5">
              {(['easy', 'medium', 'hard', 'extreme'] as DifficultyKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => startNewMatch(key, colorChoice, timeControl)}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    difficulty === key
                      ? 'bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                  }`}
                >
                  {DIFFICULTIES[key].label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="play-color-select"
                  className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                >
                  Side
                </label>
                <select
                  id="play-color-select"
                  value={colorChoice}
                  onChange={(e) =>
                    startNewMatch(difficulty, e.target.value as PlayerColorChoice, timeControl)
                  }
                  className="w-full px-3 py-1.5 text-xs font-medium rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border border-transparent focus:border-amber-500 focus:outline-none"
                >
                  <option value="white">Play White</option>
                  <option value="black">Play Black</option>
                  <option value="random">Random Color</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="play-tc-select"
                  className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                >
                  Clock
                </label>
                <select
                  id="play-tc-select"
                  value={timeControl}
                  onChange={(e) =>
                    startNewMatch(difficulty, colorChoice, e.target.value as TimeControlKey)
                  }
                  className="w-full px-3 py-1.5 text-xs font-medium rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border border-transparent focus:border-amber-500 focus:outline-none"
                >
                  {Object.values(TIME_CONTROLS).map((tc) => (
                    <option key={tc.key} value={tc.key}>
                      {tc.label} ({tc.display})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Move History & Action Controls */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Move History
              </h2>
              <button
                type="button"
                onClick={handleCopyPgn}
                className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer"
              >
                {copiedPgn ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedPgn ? 'Copied PGN' : 'Copy PGN'}
              </button>
            </div>

            <div className="h-[230px] overflow-y-auto thin-scrollbar rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 p-2">
              {movePairs.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  Make your opening move on the board to begin.
                </div>
              ) : (
                <table className="w-full text-xs font-mono tabular-nums">
                  <tbody>
                    {movePairs.map((pair) => (
                      <tr
                        key={pair.number}
                        className="border-b border-slate-200/50 dark:border-slate-800/70 last:border-0"
                      >
                        <td className="py-1.5 px-2 text-slate-400 w-10">{pair.number}.</td>
                        <td className="py-1.5 px-2 font-medium text-slate-900 dark:text-slate-100">
                          {pair.white}
                        </td>
                        <td className="py-1.5 px-2 font-medium text-slate-700 dark:text-slate-300">
                          {pair.black ?? ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Action toolbar */}
            <div className="grid grid-cols-4 gap-2 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={handleUndo}
                disabled={Boolean(gameOver) || sanHistory.length === 0}
                className="py-2 px-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 cursor-pointer disabled:cursor-not-allowed"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo
              </button>
              <button
                type="button"
                onClick={handleOfferDraw}
                disabled={Boolean(gameOver) || engineThinking}
                className="py-2 px-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 cursor-pointer disabled:cursor-not-allowed"
              >
                <Handshake className="w-3.5 h-3.5" />
                Draw
              </button>
              <button
                type="button"
                onClick={() => finalizeGame('loss', 'Resignation')}
                disabled={Boolean(gameOver) || sanHistory.length === 0}
                className="py-2 px-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-40 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center justify-center gap-1 cursor-pointer disabled:cursor-not-allowed"
              >
                <Flag className="w-3.5 h-3.5" />
                Resign
              </button>
              <button
                type="button"
                onClick={() => startNewMatch(difficulty, colorChoice, timeControl)}
                className="py-2 px-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 cursor-pointer"
              >
                <SkipBack className="w-3.5 h-3.5" />
                New
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
