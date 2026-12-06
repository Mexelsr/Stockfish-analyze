import { Chess } from 'chess.js';
import type {
  ChessColor,
  EvalScore,
  GameResult,
  MoveClassification,
  ReviewedMove,
  StoredGame,
  TimeControlKey,
} from '../types/chess';

/**
 * Converts a centipawn or mate EvalScore (White perspective) into White's win probability (0..100).
 * Uses the standard logistic model calibrated for chess engine evaluations.
 */
export function evalToWinProbabilityWhite(score: EvalScore): number {
  if (score.type === 'mate') {
    if (score.value === 0) return 50;
    return score.value > 0 ? 100 : 0;
  }
  const clamped = Math.max(-2500, Math.min(2500, score.value));
  const wp = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
  return Math.max(0, Math.min(100, wp));
}

/**
 * Win probability (0..100) from the moving player's perspective.
 */
export function evalToWinProbabilityForColor(score: EvalScore, color: ChessColor): number {
  const whiteWp = evalToWinProbabilityWhite(score);
  return color === 'w' ? whiteWp : 100 - whiteWp;
}

/**
 * Centipawn equivalent from the moving player's perspective.
 */
export function evalCpForColor(score: EvalScore, color: ChessColor): number {
  const raw =
    score.type === 'mate'
      ? score.value > 0
        ? 2500 - Math.min(20, Math.abs(score.value)) * 20
        : -2500 + Math.min(20, Math.abs(score.value)) * 20
      : score.value;
  return color === 'w' ? raw : -raw;
}

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

function materialBalanceForColor(chess: Chess, color: ChessColor): number {
  let score = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f];
      if (!sq) continue;
      const val = PIECE_VALUES[sq.type] ?? 0;
      score += sq.color === color ? val : -val;
    }
  }
  return score;
}

/**
 * Detects whether a move sacrifices meaningful material (>= 2 pawns net after immediate capture/recapture).
 */
export function isSacrificeMove(fenBefore: string, uci: string): boolean {
  if (!uci || uci.length < 4) return false;
  try {
    const before = new Chess(fenBefore);
    const mover = before.turn();
    const matBefore = materialBalanceForColor(before, mover);

    const afterMove = new Chess(fenBefore);
    const played = afterMove.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? (uci[4] as 'q' | 'r' | 'b' | 'n') : undefined,
    });
    if (!played || afterMove.isCheckmate()) return false;

    const oppCaptures = afterMove.moves({ verbose: true }).filter((m) => Boolean(m.captured));
    if (oppCaptures.length === 0) return false;

    let worstBalance = materialBalanceForColor(afterMove, mover);

    for (const cap of oppCaptures) {
      const c2 = new Chess(afterMove.fen());
      c2.move(cap);
      const recaptures = c2
        .moves({ verbose: true })
        .filter((m) => m.to === cap.to && Boolean(m.captured))
        .sort((a, b) => (PIECE_VALUES[a.piece] ?? 0) - (PIECE_VALUES[b.piece] ?? 0));

      if (recaptures.length > 0) {
        c2.move(recaptures[0]);
      }
      const bal = materialBalanceForColor(c2, mover);
      if (bal < worstBalance) {
        worstBalance = bal;
      }
    }

    return worstBalance <= matBefore - 2;
  } catch {
    return false;
  }
}

/**
 * Classifies a single move using Chess.com-style categories and actual before/after engine evaluations.
 */
export function classifyMove(params: {
  playedUci: string;
  bestMoveUci: string;
  evalBefore: EvalScore;
  evalAfter: EvalScore;
  secondBestEval?: EvalScore;
  color: ChessColor;
  isSacrifice?: boolean;
  isBook?: boolean;
}): {
  classification: MoveClassification;
  cpLoss: number;
  winProbBefore: number;
  winProbAfter: number;
  winProbLoss: number;
} {
  const {
    playedUci,
    bestMoveUci,
    evalBefore,
    evalAfter,
    secondBestEval,
    color,
    isSacrifice,
    isBook,
  } = params;

  const winProbBefore = evalToWinProbabilityForColor(evalBefore, color);
  const winProbAfter = evalToWinProbabilityForColor(evalAfter, color);
  const winProbLoss = Math.max(0, winProbBefore - winProbAfter);

  const cpBefore = evalCpForColor(evalBefore, color);
  const cpAfter = evalCpForColor(evalAfter, color);
  const cpLoss = Math.max(0, cpBefore - cpAfter);

  const isTopMove =
    Boolean(bestMoveUci) && playedUci.toLowerCase() === bestMoveUci.toLowerCase();

  let secondBestGapCp = 0;
  let secondBestGapWp = 0;
  if (secondBestEval) {
    const secondCp = evalCpForColor(secondBestEval, color);
    const secondWp = evalToWinProbabilityForColor(secondBestEval, color);
    secondBestGapCp = cpAfter - secondCp;
    secondBestGapWp = winProbAfter - secondWp;
  }

  let classification: MoveClassification;

  if (isBook && winProbLoss <= 5 && cpLoss <= 55) {
    classification = 'book';
  } else if (winProbBefore >= 82 && winProbAfter <= 58 && !isTopMove) {
    // Missed Win: had clear winning edge (>= 82% win prob or mate) and dropped below 58%
    classification = 'missed_win';
  } else if (
    isSacrifice &&
    winProbAfter >= 50 &&
    winProbLoss <= 3.5 &&
    cpLoss <= 45 &&
    cpBefore < 850
  ) {
    classification = 'brilliant';
  } else if (
    (isTopMove || winProbLoss <= 0.8) &&
    ((secondBestEval && (secondBestGapCp >= 110 || secondBestGapWp >= 8.5)) ||
      (isTopMove && winProbBefore >= 24 && winProbBefore <= 52 && winProbAfter >= 58))
  ) {
    classification = 'great';
  } else if (isTopMove || (winProbLoss <= 0.6 && cpLoss <= 10)) {
    classification = 'best';
  } else if (winProbLoss <= 2.4 && cpLoss <= 28) {
    classification = 'excellent';
  } else if (winProbLoss <= 5.5 && cpLoss <= 60) {
    classification = 'good';
  } else if (winProbLoss <= 11 && cpLoss <= 120) {
    classification = 'inaccuracy';
  } else if (winProbLoss <= 21 && cpLoss <= 250) {
    classification = 'mistake';
  } else {
    classification = 'blunder';
  }

  return {
    classification,
    cpLoss: Math.round(cpLoss),
    winProbBefore: Number(winProbBefore.toFixed(1)),
    winProbAfter: Number(winProbAfter.toFixed(1)),
    winProbLoss: Number(winProbLoss.toFixed(1)),
  };
}

/**
 * Estimates a Chess.com-style Game Performance Rating from move accuracy and opponent/baseline rating.
 */
export function estimatePerformanceRating(accuracy: number, opponentRating?: number): number {
  const clampedAcc = Math.max(0, Math.min(100, accuracy));
  const baseline = opponentRating && opponentRating >= 400 ? opponentRating : 1500;
  let offset = 0;
  if (clampedAcc >= 80) {
    const above80 = clampedAcc - 80;
    const eliteBonus = clampedAcc > 90 ? (clampedAcc - 90) * 18 : 0;
    offset = above80 * 30 + eliteBonus;
  } else {
    offset = -(80 - clampedAcc) * 24;
  }
  const raw = Math.max(250, Math.min(3400, baseline + offset));
  return Math.round(raw / 10) * 10;
}

/**
 * Produces Chess.com-style coaching text for a reviewed move.
 */
export function describeMoveClassification(move: ReviewedMove): string {
  const played = `${move.moveNumber}${move.color === 'w' ? '.' : '...'}${move.san}`;
  switch (move.classification) {
    case 'book':
      return `${played} is an established opening book move.`;
    case 'brilliant':
      return `${played} is Brilliant! A bold piece sacrifice that keeps the advantage.`;
    case 'great':
      return `${played} is a Great move — the critical find to keep control of the position.`;
    case 'best':
      return `${played} is the top Stockfish move.`;
    case 'excellent':
      return `${played} is an Excellent move (${move.cpLoss} cp difference from ${move.bestMoveSan}).`;
    case 'good':
      return `${played} is a solid Good move. Engine slightly preferred ${move.bestMoveSan}.`;
    case 'inaccuracy':
      return `${played} is an Inaccuracy (${move.cpLoss} cp loss). ${move.bestMoveSan} was more accurate.`;
    case 'mistake':
      return `${played} is a Mistake (${move.cpLoss} cp loss). Best continuation was ${move.bestMoveSan}.`;
    case 'missed_win':
      return `${played} misses a winning advantage. ${move.bestMoveSan} kept a decisive edge.`;
    case 'blunder':
      return `${played} is a Blunder (${move.cpLoss} cp loss). ${move.bestMoveSan} was required.`;
  }
}

/**
 * Computes player accuracy (0..100) from reviewed moves using Lichess-style harmonic accuracy formula.
 */
export function calculateAccuracyFromMoves(moves: ReviewedMove[], color: ChessColor): number {
  const playerMoves = moves.filter((m) => m.color === color);
  if (playerMoves.length === 0) return 100;

  const moveAccuracies = playerMoves.map((m) => {
    const acc = 103.1668 * Math.exp(-0.04354 * m.winProbLoss) - 3.1669;
    return Math.max(0, Math.min(100, acc));
  });

  const avg = moveAccuracies.reduce((sum, v) => sum + v, 0) / moveAccuracies.length;
  return Number(avg.toFixed(1));
}

export function calculateAcplFromMoves(moves: ReviewedMove[], color: ChessColor): number {
  const playerMoves = moves.filter((m) => m.color === color);
  if (playerMoves.length === 0) return 0;
  const total = playerMoves.reduce((sum, m) => sum + Math.min(1000, m.cpLoss), 0);
  return Math.round(total / playerMoves.length);
}

/**
 * Standard Elo rating update calculation (K=24).
 */
export function calculateEloDelta(
  playerRating: number,
  opponentRating: number,
  result: GameResult,
  kFactor = 24
): number {
  const expected = 1 / (1 + Math.pow(10, (opponentRating - playerRating) / 400));
  const actual = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
  return Math.round(kFactor * (actual - expected));
}

interface OpeningEntry {
  eco: string;
  name: string;
  moves: string[];
}

const OPENING_BOOK: OpeningEntry[] = [
  { eco: 'C50', name: 'Italian Game: Giuoco Piano', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6'] },
  { eco: 'C55', name: 'Italian Game: Two Knights Defense', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'] },
  { eco: 'C50', name: 'Italian Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'] },
  { eco: 'C70', name: 'Ruy Lopez: Morphy Defense', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6'] },
  { eco: 'C65', name: 'Ruy Lopez: Berlin Defense', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'] },
  { eco: 'C60', name: 'Ruy Lopez', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'] },
  { eco: 'C42', name: 'Petrov Defense', moves: ['e4', 'e5', 'Nf3', 'Nf6'] },
  { eco: 'C44', name: 'Scotch Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4'] },
  { eco: 'B90', name: 'Sicilian Defense: Najdorf', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'] },
  { eco: 'B23', name: 'Sicilian Defense: Closed', moves: ['e4', 'c5', 'Nc3', 'Nc6'] },
  { eco: 'B20', name: 'Sicilian Defense', moves: ['e4', 'c5'] },
  { eco: 'C02', name: 'French Defense', moves: ['e4', 'e6', 'd4', 'd5'] },
  { eco: 'C00', name: 'French Defense', moves: ['e4', 'e6'] },
  { eco: 'B12', name: 'Caro-Kann Defense', moves: ['e4', 'c6', 'd4', 'd5'] },
  { eco: 'B10', name: 'Caro-Kann Defense', moves: ['e4', 'c6'] },
  { eco: 'D37', name: "Queen's Gambit Declined", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6'] },
  { eco: 'D10', name: 'Slav Defense', moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6'] },
  { eco: 'D06', name: "Queen's Gambit", moves: ['d4', 'd5', 'c4'] },
  { eco: 'D02', name: 'London System', moves: ['d4', 'd5', 'Nf3', 'Nf6', 'Bf4'] },
  { eco: 'D00', name: 'London System', moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3'] },
  { eco: 'E60', name: "King's Indian Defense", moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7'] },
  { eco: 'E20', name: 'Nimzo-Indian Defense', moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'] },
  { eco: 'A20', name: 'English Opening', moves: ['c4', 'e5', 'Nc3', 'Nf6'] },
  { eco: 'A10', name: 'English Opening', moves: ['c4'] },
  { eco: 'A06', name: 'Réti Opening', moves: ['Nf3', 'd5', 'c4'] },
  { eco: 'A04', name: 'Zukertort Opening', moves: ['Nf3'] },
  { eco: 'B01', name: 'Scandinavian Defense', moves: ['e4', 'd5', 'exd5', 'Qxd5'] },
  { eco: 'C20', name: "King's Pawn Game", moves: ['e4', 'e5'] },
  { eco: 'D00', name: "Queen's Pawn Opening", moves: ['d4', 'd5'] },
  { eco: 'B00', name: "King's Pawn Opening", moves: ['e4'] },
  { eco: 'A40', name: "Queen's Pawn Opening", moves: ['d4'] },
];

export function isOpeningBookMove(sanHistoryPrefix: string[]): boolean {
  if (sanHistoryPrefix.length === 0 || sanHistoryPrefix.length > 10) return false;
  return OPENING_BOOK.some(
    (entry) =>
      entry.moves.length >= sanHistoryPrefix.length &&
      sanHistoryPrefix.every((m, idx) => entry.moves[idx] === m)
  );
}

export function detectOpeningFromSan(sanHistory: string[]): { eco: string; name: string } {
  for (const entry of OPENING_BOOK) {
    if (sanHistory.length >= entry.moves.length) {
      const matches = entry.moves.every((m, idx) => sanHistory[idx] === m);
      if (matches) {
        return { eco: entry.eco, name: entry.name };
      }
    }
  }
  return { eco: 'A00', name: 'Unclassified Opening' };
}

export function detectOpeningFromPgn(pgn: string): { eco: string; name: string } {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
    return detectOpeningFromSan(chess.history());
  } catch {
    return { eco: 'A00', name: 'Custom Position' };
  }
}

export interface PerformancePoint {
  label: string;
  rating: number | null;
  winRate: number;
  accuracy: number;
  games: number;
  wins: number;
  losses: number;
  draws: number;
}

export type TimeRangeKey = 'day' | 'week' | 'month' | 'year';

export function buildPerformanceSeries(
  games: StoredGame[],
  range: TimeRangeKey,
  nowMs = Date.now()
): PerformancePoint[] {
  if (games.length === 0) return [];

  const sorted = [...games].sort(
    (a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime()
  );

  const cutoffMap: Record<TimeRangeKey, number> = {
    day: 24 * 60 * 60 * 1000,
    week: 7 * 24 * 60 * 60 * 1000,
    month: 30 * 24 * 60 * 60 * 1000,
    year: 365 * 24 * 60 * 60 * 1000,
  };

  const filtered = sorted.filter(
    (g) => nowMs - new Date(g.playedAt).getTime() <= cutoffMap[range]
  );

  const source = filtered.length > 0 ? filtered : sorted;

  const bucketFormatter = (iso: string): string => {
    const d = new Date(iso);
    if (range === 'day') {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    if (range === 'week') {
      return d.toLocaleDateString([], { weekday: 'short', day: 'numeric' });
    }
    if (range === 'month') {
      return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }
    return d.toLocaleDateString([], { month: 'short', year: '2-digit' });
  };

  const buckets = new Map<string, StoredGame[]>();
  for (const game of source) {
    const key = bucketFormatter(game.playedAt);
    const arr = buckets.get(key) ?? [];
    arr.push(game);
    buckets.set(key, arr);
  }

  const points: PerformancePoint[] = [];
  for (const [label, bucketGames] of buckets.entries()) {
    const ratedInBucket = bucketGames.filter((g) => typeof g.ratingAfter === 'number');
    const latestRated = ratedInBucket[ratedInBucket.length - 1];
    const wins = bucketGames.filter((g) => g.result === 'win').length;
    const losses = bucketGames.filter((g) => g.result === 'loss').length;
    const draws = bucketGames.filter((g) => g.result === 'draw').length;
    const winRate = Math.round(((wins + draws * 0.5) / bucketGames.length) * 100);
    const accGames = bucketGames.filter((g) => typeof g.accuracy === 'number');
    const accuracy =
      accGames.length > 0
        ? Number(
            (
              accGames.reduce((s, g) => s + (g.accuracy ?? 0), 0) / accGames.length
            ).toFixed(1)
          )
        : 0;

    points.push({
      label,
      rating: latestRated ? latestRated.ratingAfter : null,
      winRate,
      accuracy,
      games: bucketGames.length,
      wins,
      losses,
      draws,
    });
  }

  return points;
}

export interface ChessInsightsSummary {
  hasData: boolean;
  mostPlayedOpening: { name: string; count: number; winRate: number } | null;
  strongestTimeControl: { label: TimeControlKey; winRate: number; games: number } | null;
  averageAcpl: number | null;
  commonMistakeLabel: string | null;
  phaseWeakness: { phase: 'Opening' | 'Middlegame' | 'Endgame'; detail: string } | null;
  tacticalErrorRate: string | null;
}

export function computeChessInsights(games: StoredGame[]): ChessInsightsSummary {
  if (games.length === 0) {
    return {
      hasData: false,
      mostPlayedOpening: null,
      strongestTimeControl: null,
      averageAcpl: null,
      commonMistakeLabel: null,
      phaseWeakness: null,
      tacticalErrorRate: null,
    };
  }

  // Most played opening
  const openingMap = new Map<string, { count: number; score: number }>();
  for (const g of games) {
    const entry = openingMap.get(g.opening) ?? { count: 0, score: 0 };
    entry.count += 1;
    entry.score += g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0;
    openingMap.set(g.opening, entry);
  }
  let topOpening: { name: string; count: number; winRate: number } | null = null;
  for (const [name, data] of openingMap.entries()) {
    if (!topOpening || data.count > topOpening.count) {
      topOpening = {
        name,
        count: data.count,
        winRate: Math.round((data.score / data.count) * 100),
      };
    }
  }

  // Strongest time control
  const tcMap = new Map<TimeControlKey, { count: number; score: number }>();
  for (const g of games) {
    const entry = tcMap.get(g.timeControl) ?? { count: 0, score: 0 };
    entry.count += 1;
    entry.score += g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0;
    tcMap.set(g.timeControl, entry);
  }
  let bestTc: { label: TimeControlKey; winRate: number; games: number } | null = null;
  for (const [tc, data] of tcMap.entries()) {
    const wr = Math.round((data.score / data.count) * 100);
    if (!bestTc || wr > bestTc.winRate || (wr === bestTc.winRate && data.count > bestTc.games)) {
      bestTc = { label: tc, winRate: wr, games: data.count };
    }
  }

  // ACPL & Review-based phase analysis
  const acplGames = games.filter((g) => typeof g.acpl === 'number');
  const averageAcpl =
    acplGames.length > 0
      ? Math.round(acplGames.reduce((s, g) => s + (g.acpl ?? 0), 0) / acplGames.length)
      : null;

  const reviewedGames = games.filter((g) => g.review && g.review.moves.length > 0);
  let commonMistakeLabel: string | null = null;
  let phaseWeakness: { phase: 'Opening' | 'Middlegame' | 'Endgame'; detail: string } | null = null;
  let tacticalErrorRate: string | null = null;

  if (reviewedGames.length > 0) {
    let inaccuracies = 0;
    let mistakes = 0;
    let blunders = 0;
    let missedWins = 0;
    let openingLoss = 0;
    let openingMoves = 0;
    let middleLoss = 0;
    let middleMoves = 0;
    let endgameLoss = 0;
    let endgameMoves = 0;

    for (const g of reviewedGames) {
      const playerMoves = g.review!.moves.filter((m) => m.color === g.playerColor);
      for (const m of playerMoves) {
        if (m.classification === 'inaccuracy') inaccuracies++;
        if (m.classification === 'mistake') mistakes++;
        if (m.classification === 'blunder') blunders++;
        if (m.classification === 'missed_win') missedWins++;

        if (m.moveNumber <= 10) {
          openingLoss += m.cpLoss;
          openingMoves++;
        } else if (m.moveNumber <= 28) {
          middleLoss += m.cpLoss;
          middleMoves++;
        } else {
          endgameLoss += m.cpLoss;
          endgameMoves++;
        }
      }
    }

    const counts = [
      { label: 'Blunders (>20% win-drop)', count: blunders },
      { label: 'Positional Mistakes', count: mistakes },
      { label: 'Missed Winning Tactics', count: missedWins },
      { label: 'Opening/Tempo Inaccuracies', count: inaccuracies },
    ].sort((a, b) => b.count - a.count);

    commonMistakeLabel =
      counts[0].count > 0 ? `${counts[0].label} (${counts[0].count})` : 'Consistent accuracy';

    const phaseAvgs = [
      {
        phase: 'Opening' as const,
        avg: openingMoves > 0 ? openingLoss / openingMoves : 0,
        moves: openingMoves,
      },
      {
        phase: 'Middlegame' as const,
        avg: middleMoves > 0 ? middleLoss / middleMoves : 0,
        moves: middleMoves,
      },
      {
        phase: 'Endgame' as const,
        avg: endgameMoves > 0 ? endgameLoss / endgameMoves : 0,
        moves: endgameMoves,
      },
    ].filter((p) => p.moves > 0);

    if (phaseAvgs.length > 0) {
      phaseAvgs.sort((a, b) => b.avg - a.avg);
      const weakest = phaseAvgs[0];
      phaseWeakness = {
        phase: weakest.phase,
        detail: `${Math.round(weakest.avg)} avg centipawn loss`,
      };
    }

    const totalPlayerMoves = openingMoves + middleMoves + endgameMoves;
    if (totalPlayerMoves > 0) {
      const errorRate = Math.round(((mistakes + blunders) / totalPlayerMoves) * 100);
      tacticalErrorRate = `${errorRate}% major-error rate across ${totalPlayerMoves} analyzed moves`;
    }
  } else {
    const losses = games.filter((g) => g.result === 'loss');
    if (losses.length > 0) {
      const avgLossMoves = Math.round(losses.reduce((s, g) => s + g.moveCount, 0) / losses.length);
      phaseWeakness =
        avgLossMoves <= 22
          ? { phase: 'Opening', detail: `Losses average ${avgLossMoves} moves` }
          : avgLossMoves <= 40
            ? { phase: 'Middlegame', detail: `Losses average ${avgLossMoves} moves` }
            : { phase: 'Endgame', detail: `Losses average ${avgLossMoves} moves` };
      commonMistakeLabel = 'Run Game Review on losses for move-level diagnosis';
    } else {
      commonMistakeLabel = 'Undefeated in recorded games';
    }
  }

  return {
    hasData: true,
    mostPlayedOpening: topOpening,
    strongestTimeControl: bestTc,
    averageAcpl,
    commonMistakeLabel,
    phaseWeakness,
    tacticalErrorRate,
  };
}
