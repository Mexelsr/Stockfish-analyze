import { Chess } from 'chess.js';
import type { ChessColor, EngineLine, EvalScore } from '../types/chess';

/**
 * Normalizes a Stockfish score (which is always reported from the side-to-move's perspective)
 * into White's perspective (+ favors White, - favors Black).
 */
export function normalizeScoreToWhite(score: EvalScore, sideToMove: ChessColor): EvalScore {
  const multiplier = sideToMove === 'w' ? 1 : -1;
  return {
    type: score.type,
    value: score.value * multiplier,
  };
}

/**
 * Converts a sequence of UCI moves (e.g. ["e2e4", "e7e5", "g1f3"]) into SAN notation
 * starting from the supplied FEN.
 */
export function uciLineToSan(fen: string, uciMoves: string[], maxMoves = 10): string[] {
  const chess = new Chess();
  try {
    chess.load(fen);
  } catch {
    return uciMoves.slice(0, maxMoves);
  }

  const result: string[] = [];
  for (let i = 0; i < Math.min(uciMoves.length, maxMoves); i++) {
    const uci = uciMoves[i];
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const move = chess.move({ from, to, promotion });
      if (!move) break;
      result.push(move.san);
    } catch {
      break;
    }
  }
  return result;
}

/**
 * Parses a single Stockfish UCI `info` line into an EngineLine if it contains a score and PV.
 */
export function parseUciInfo(
  line: string,
  fen: string,
  sideToMove: ChessColor
): EngineLine | null {
  if (!line.startsWith('info ')) return null;
  // Ignore upperbound/lowerbound transitional lines if exact score isn't present, unless needed
  const tokens = line.trim().split(/\s+/);

  let depth: number | undefined;
  let seldepth: number | undefined;
  let multipv = 1;
  let score: EvalScore | undefined;
  let nodes: number | undefined;
  let nps: number | undefined;
  let timeMs: number | undefined;
  let pvUci: string[] = [];
  let isBound = false;

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === 'depth' && i + 1 < tokens.length) {
      depth = Number(tokens[++i]);
    } else if (tok === 'seldepth' && i + 1 < tokens.length) {
      seldepth = Number(tokens[++i]);
    } else if (tok === 'multipv' && i + 1 < tokens.length) {
      multipv = Number(tokens[++i]) || 1;
    } else if (tok === 'nodes' && i + 1 < tokens.length) {
      nodes = Number(tokens[++i]);
    } else if (tok === 'nps' && i + 1 < tokens.length) {
      nps = Number(tokens[++i]);
    } else if (tok === 'time' && i + 1 < tokens.length) {
      timeMs = Number(tokens[++i]);
    } else if (tok === 'score' && i + 2 < tokens.length) {
      const kind = tokens[i + 1];
      const val = Number(tokens[i + 2]);
      if ((kind === 'cp' || kind === 'mate') && !Number.isNaN(val)) {
        score = normalizeScoreToWhite({ type: kind, value: val }, sideToMove);
      }
      i += 2;
      if (tokens[i + 1] === 'upperbound' || tokens[i + 1] === 'lowerbound') {
        isBound = true;
        i += 1;
      }
    } else if (tok === 'pv') {
      pvUci = tokens.slice(i + 1);
      break;
    }
  }

  if (depth === undefined || !score || pvUci.length === 0) return null;
  if (isBound && depth > 1) return null;

  return {
    multipv,
    depth,
    seldepth,
    score,
    nodes,
    nps,
    timeMs,
    pvUci,
    pvSan: uciLineToSan(fen, pvUci, 10),
  };
}

/**
 * Parses `bestmove <uci> [ponder <uci>]` output from Stockfish.
 */
export function parseBestMove(line: string): { bestmove: string; ponder?: string } | null {
  if (!line.startsWith('bestmove ')) return null;
  const parts = line.trim().split(/\s+/);
  const bestmove = parts[1];
  if (!bestmove || bestmove === '(none)') return null;
  const ponderIdx = parts.indexOf('ponder');
  const ponder = ponderIdx !== -1 && parts[ponderIdx + 1] ? parts[ponderIdx + 1] : undefined;
  return { bestmove, ponder };
}

/**
 * Formats an EvalScore into human-readable string like `+0.42`, `-1.85`, `#3`, `-#2`.
 */
export function formatEvalScore(score: EvalScore): string {
  if (score.type === 'mate') {
    if (score.value === 0) return 'Mate';
    return score.value > 0 ? `#${score.value}` : `-#${Math.abs(score.value)}`;
  }
  const pawns = score.value / 100;
  const sign = pawns > 0 ? '+' : '';
  return `${sign}${pawns.toFixed(2)}`;
}

/**
 * Converts an EvalScore into a numeric centipawn value capped for charting (e.g. ±1200).
 */
export function evalToNumericCp(score: EvalScore, cap = 1200): number {
  if (score.type === 'mate') {
    return score.value >= 0 ? cap : -cap;
  }
  return Math.max(-cap, Math.min(cap, score.value));
}

/**
 * Maps an EvalScore (from White's perspective) to a 0..100% bar height for White.
 */
export function evalToWhitePercent(score: EvalScore): number {
  if (score.type === 'mate') {
    return score.value >= 0 ? 98 : 2;
  }
  // Smooth sigmoid mapping matching modern chess evaluation bars
  const winChance = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * score.value)) - 1);
  return Math.max(3, Math.min(97, winChance));
}

export function getSideToMoveFromFen(fen: string): ChessColor {
  const parts = fen.trim().split(/\s+/);
  return parts[1] === 'b' ? 'b' : 'w';
}
