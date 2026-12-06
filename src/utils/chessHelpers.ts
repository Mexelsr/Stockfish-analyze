import { Chess, type PieceSymbol } from 'chess.js';
import type { ChessColor } from '../types/chess';

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const STARTING_COUNTS: Record<Exclude<PieceSymbol, 'k'>, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

export interface CapturedSummary {
  capturedByWhite: Exclude<PieceSymbol, 'k'>[]; // Black pieces captured by White
  capturedByBlack: Exclude<PieceSymbol, 'k'>[]; // White pieces captured by Black
  whiteAdvantage: number; // positive = White up material, negative = Black up material
}

/**
 * Computes captured pieces and net material advantage directly from the current board position.
 */
export function computeCapturedFromFen(fen: string): CapturedSummary {
  const chess = new Chess();
  try {
    chess.load(fen);
  } catch {
    return { capturedByWhite: [], capturedByBlack: [], whiteAdvantage: 0 };
  }

  const counts: Record<ChessColor, Record<Exclude<PieceSymbol, 'k'>, number>> = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0 },
  };

  let whiteMaterial = 0;
  let blackMaterial = 0;

  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === 'k') continue;
      counts[sq.color][sq.type] += 1;
      if (sq.color === 'w') whiteMaterial += PIECE_VALUES[sq.type];
      else blackMaterial += PIECE_VALUES[sq.type];
    }
  }

  const order: Exclude<PieceSymbol, 'k'>[] = ['q', 'r', 'b', 'n', 'p'];
  const capturedByWhite: Exclude<PieceSymbol, 'k'>[] = [];
  const capturedByBlack: Exclude<PieceSymbol, 'k'>[] = [];

  for (const piece of order) {
    const missingBlack = Math.max(0, STARTING_COUNTS[piece] - counts.b[piece]);
    for (let i = 0; i < missingBlack; i++) capturedByWhite.push(piece);

    const missingWhite = Math.max(0, STARTING_COUNTS[piece] - counts.w[piece]);
    for (let i = 0; i < missingWhite; i++) capturedByBlack.push(piece);
  }

  return {
    capturedByWhite,
    capturedByBlack,
    whiteAdvantage: whiteMaterial - blackMaterial,
  };
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRelativeDate(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function isLightSquare(square: string): boolean {
  const file = square.charCodeAt(0) - 97; // 0..7 (a=0..h=7)
  const rank = Number(square[1]); // 1..8
  return (file + rank) % 2 === 0;
}

export function squareToCoords(square: string, flipped: boolean): { col: number; row: number } {
  const file = square.charCodeAt(0) - 97; // 0..7
  const rank = Number(square[1]) - 1; // 0..7 (0=rank 1, 7=rank 8)
  if (!flipped) {
    return { col: file, row: 7 - rank };
  }
  return { col: 7 - file, row: rank };
}

export function validateFenString(fen: string): { valid: boolean; error?: string } {
  const chess = new Chess();
  try {
    chess.load(fen.trim());
    return { valid: true };
  } catch (e) {
    return { valid: false, error: e instanceof Error ? e.message : 'Invalid FEN string' };
  }
}

export function parsePgnToMovesAndMeta(pgn: string): {
  valid: boolean;
  error?: string;
  headers: Record<string, string>;
  sans: string[];
  finalFen: string;
} {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn.trim());
    const headers = chess.getHeaders();
    const sans = chess.history();
    return {
      valid: sans.length > 0,
      error: sans.length === 0 ? 'PGN contains no moves' : undefined,
      headers,
      sans,
      finalFen: chess.fen(),
    };
  } catch (e) {
    return {
      valid: false,
      error: e instanceof Error ? e.message : 'Invalid PGN',
      headers: {},
      sans: [],
      finalFen: '',
    };
  }
}
