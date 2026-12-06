import React, { useMemo, useState } from 'react';
import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import { BOARD_THEMES } from '../constants/chessConfig';
import { MOVE_CLASSIFICATION_META } from '../constants/moveBadges';
import type { BoardThemeId, ChessColor, MoveClassification, PieceStyleId } from '../types/chess';
import { isLightSquare, squareToCoords } from '../utils/chessHelpers';
import { ChessPieceSvg } from './ChessPieceSvg';

export interface BoardArrow {
  from: string;
  to: string;
  color?: string;
  opacity?: number;
}

export interface SquareBadge {
  square: string;
  classification: MoveClassification;
}

interface ChessBoardProps {
  fen: string;
  flipped?: boolean;
  interactive?: boolean;
  allowedColor?: ChessColor | 'both';
  boardTheme?: BoardThemeId;
  pieceStyle?: PieceStyleId;
  showCoordinates?: boolean;
  showLegalMoves?: boolean;
  lastMove?: { from: string; to: string } | null;
  arrows?: BoardArrow[];
  squareBadge?: SquareBadge | null;
  hintSquares?: { from?: string; to?: string } | null;
  onMove?: (from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') => boolean | void;
  sizeClassName?: string;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  flipped = false,
  interactive = true,
  allowedColor = 'both',
  boardTheme = 'walnut',
  pieceStyle = 'staunton',
  showCoordinates = true,
  showLegalMoves = true,
  lastMove = null,
  arrows = [],
  squareBadge = null,
  hintSquares = null,
  onMove,
  sizeClassName = 'w-full max-w-[540px]',
}) => {
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [dragFrom, setDragFrom] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: string;
    to: string;
    color: ChessColor;
  } | null>(null);

  const theme = BOARD_THEMES[boardTheme] ?? BOARD_THEMES.walnut;

  const { chess, boardMap, checkSquare } = useMemo(() => {
    const c = new Chess();
    try {
      c.load(fen);
    } catch {
      // fallback to default position if invalid
    }

    const map = new Map<string, { type: PieceSymbol; color: ChessColor }>();
    const grid = c.board();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const piece = grid[r][f];
        if (piece) {
          const sq = `${FILES[f]}${8 - r}`;
          map.set(sq, { type: piece.type, color: piece.color });
        }
      }
    }

    let inCheckSq: string | null = null;
    if (c.inCheck()) {
      const turn = c.turn();
      for (const [sq, p] of map.entries()) {
        if (p.type === 'k' && p.color === turn) {
          inCheckSq = sq;
          break;
        }
      }
    }

    return { chess: c, boardMap: map, checkSquare: inCheckSq };
  }, [fen]);

  const legalTargets = useMemo(() => {
    const source = selectedSquare || dragFrom;
    if (!source || !interactive) return new Map<string, Move[]>();
    const moves = chess.moves({ square: source as Square, verbose: true });
    const byTarget = new Map<string, Move[]>();
    for (const m of moves) {
      const arr = byTarget.get(m.to) ?? [];
      arr.push(m);
      byTarget.set(m.to, arr);
    }
    return byTarget;
  }, [chess, selectedSquare, dragFrom, interactive]);

  const canSelectPiece = (pieceColor: ChessColor) => {
    if (!interactive) return false;
    if (chess.turn() !== pieceColor) return false;
    if (allowedColor === 'both') return true;
    return allowedColor === pieceColor;
  };

  const attemptMove = (from: string, to: string) => {
    if (!onMove || !interactive) return;
    const moves = chess.moves({ square: from as Square, verbose: true }).filter((m) => m.to === to);
    if (moves.length === 0) return false;

    const hasPromotion = moves.some((m) => Boolean(m.promotion));
    if (hasPromotion) {
      const piece = boardMap.get(from);
      setPendingPromotion({ from, to, color: piece?.color ?? chess.turn() });
      setSelectedSquare(null);
      setDragFrom(null);
      return true;
    }

    const accepted = onMove(from, to);
    setSelectedSquare(null);
    setDragFrom(null);
    return accepted;
  };

  const handleSquareClick = (sq: string) => {
    if (!interactive) return;

    if (selectedSquare && selectedSquare === sq) {
      setSelectedSquare(null);
      return;
    }

    if (selectedSquare && legalTargets.has(sq)) {
      attemptMove(selectedSquare, sq);
      return;
    }

    const piece = boardMap.get(sq);
    if (piece && canSelectPiece(piece.color)) {
      setSelectedSquare(sq);
    } else {
      setSelectedSquare(null);
    }
  };

  const displayRanks = flipped ? [...RANKS].reverse() : RANKS;
  const displayFiles = flipped ? [...FILES].reverse() : FILES;

  return (
    <div
      className={`relative aspect-square select-none rounded-xl overflow-hidden shadow-sm border border-slate-200 dark:border-slate-700 ${sizeClassName}`}
      data-testid="chessboard"
      data-fen={fen}
    >
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayRanks.map((rank, rIdx) =>
          displayFiles.map((file, fIdx) => {
            const sq = `${file}${rank}`;
            const isLight = isLightSquare(sq);
            const piece = boardMap.get(sq);

            const isSelected = selectedSquare === sq;
            const isLastMove = lastMove?.from === sq || lastMove?.to === sq;
            const isCheck = checkSquare === sq;
            const isHint = hintSquares?.from === sq || hintSquares?.to === sq;
            const isLegalTarget = legalTargets.has(sq);
            const isCaptureTarget = isLegalTarget && (Boolean(piece) || legalTargets.get(sq)?.[0]?.flags.includes('e'));

            let bgColor = isLight ? theme.lightSquare : theme.darkSquare;
            if (isLastMove) {
              bgColor = isLight ? theme.lastMoveLight : theme.lastMoveDark;
            }
            if (isSelected) {
              bgColor = theme.selectedSquare;
            }

            const coordColor = isLight ? theme.coordLight : theme.coordDark;
            const showRankCoord = showCoordinates && fIdx === 0;
            const showFileCoord = showCoordinates && rIdx === 7;

            const ariaLabel = piece
              ? `Square ${sq}, ${piece.color === 'w' ? 'White' : 'Black'} ${PIECE_NAMES[piece.type]}`
              : `Square ${sq}, empty`;

            return (
              <button
                key={sq}
                type="button"
                aria-label={ariaLabel}
                data-square={sq}
                onClick={() => handleSquareClick(sq)}
                onDragOver={(e) => {
                  if (interactive && dragFrom) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragFrom && dragFrom !== sq) {
                    attemptMove(dragFrom, sq);
                  }
                  setDragFrom(null);
                }}
                style={{ backgroundColor: bgColor }}
                className="relative flex items-center justify-center p-0 border-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500 transition-colors duration-100 cursor-pointer"
              >
                {/* Check radial indicator */}
                {isCheck && (
                  <span
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background: `radial-gradient(circle, ${theme.checkSquare}cc 0%, ${theme.checkSquare}55 55%, transparent 80%)`,
                    }}
                  />
                )}

                {/* Hint pulse ring */}
                {isHint && (
                  <span className="absolute inset-1 rounded-md border-2 border-amber-500 bg-amber-400/20 pointer-events-none" />
                )}

                {/* Coordinates */}
                {showRankCoord && (
                  <span
                    style={{ color: coordColor }}
                    className="absolute top-0.5 left-1 text-[10px] font-mono font-semibold leading-none pointer-events-none"
                  >
                    {rank}
                  </span>
                )}
                {showFileCoord && (
                  <span
                    style={{ color: coordColor }}
                    className="absolute bottom-0.5 right-1 text-[10px] font-mono font-semibold leading-none pointer-events-none"
                  >
                    {file}
                  </span>
                )}

                {/* Piece */}
                {piece && (
                  <div
                    draggable={canSelectPiece(piece.color)}
                    onDragStart={(e) => {
                      if (!canSelectPiece(piece.color)) {
                        e.preventDefault();
                        return;
                      }
                      setDragFrom(sq);
                      setSelectedSquare(sq);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', sq);
                    }}
                    onDragEnd={() => setDragFrom(null)}
                    className={`w-[84%] h-[84%] flex items-center justify-center transition-transform duration-150 ${
                      isSelected ? 'scale-105' : ''
                    } ${canSelectPiece(piece.color) ? 'cursor-grab active:cursor-grabbing' : ''}`}
                  >
                    <ChessPieceSvg type={piece.type} color={piece.color} styleId={pieceStyle} />
                  </div>
                )}

                {/* Legal Move Dots / Capture Rings */}
                {showLegalMoves && isLegalTarget && !isCaptureTarget && (
                  <span className="absolute w-[28%] h-[28%] rounded-full bg-slate-900/25 pointer-events-none" />
                )}
                {showLegalMoves && isLegalTarget && isCaptureTarget && (
                  <span className="absolute inset-[7%] rounded-full border-[4px] border-slate-900/30 pointer-events-none" />
                )}

                {/* Review Move Classification Emoji Badge */}
                {squareBadge && squareBadge.square === sq && (
                  <span
                    style={{ borderColor: MOVE_CLASSIFICATION_META[squareBadge.classification].hex }}
                    title={`${MOVE_CLASSIFICATION_META[squareBadge.classification].emoji} ${MOVE_CLASSIFICATION_META[squareBadge.classification].label}`}
                    data-testid="board-move-badge"
                    className="absolute top-0.5 right-0.5 w-6 h-6 rounded-full bg-white/95 border-[2.5px] text-[12px] leading-none font-bold flex items-center justify-center shadow-md pointer-events-none z-10"
                  >
                    <span aria-hidden="true">
                      {MOVE_CLASSIFICATION_META[squareBadge.classification].emoji}
                    </span>
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>

      {/* SVG Arrows Overlay */}
      {arrows.length > 0 && (
        <svg
          viewBox="0 0 800 800"
          className="absolute inset-0 w-full h-full pointer-events-none z-20"
          aria-hidden="true"
        >
          <defs>
            {arrows.map((arrow, idx) => {
              const color = arrow.color ?? '#0F172A';
              return (
                <marker
                  key={`head-${idx}`}
                  id={`arrowhead-${idx}`}
                  markerWidth="4"
                  markerHeight="4"
                  refX="2.4"
                  refY="2"
                  orient="auto"
                >
                  <polygon points="0 0, 4 2, 0 4" fill={color} opacity={arrow.opacity ?? 0.85} />
                </marker>
              );
            })}
          </defs>
          {arrows.map((arrow, idx) => {
            const start = squareToCoords(arrow.from, flipped);
            const end = squareToCoords(arrow.to, flipped);
            const x1 = start.col * 100 + 50;
            const y1 = start.row * 100 + 50;
            const x2 = end.col * 100 + 50;
            const y2 = end.row * 100 + 50;

            const dx = x2 - x1;
            const dy = y2 - y1;
            const len = Math.hypot(dx, dy) || 1;
            const shorten = 22;
            const ex = x2 - (dx / len) * shorten;
            const ey = y2 - (dy / len) * shorten;
            const sx = x1 + (dx / len) * 14;
            const sy = y1 + (dy / len) * 14;

            return (
              <line
                key={`${arrow.from}-${arrow.to}-${idx}`}
                x1={sx}
                y1={sy}
                x2={ex}
                y2={ey}
                stroke={arrow.color ?? '#F59E0B'}
                strokeWidth="15"
                strokeLinecap="round"
                opacity={arrow.opacity ?? 0.85}
                markerEnd={`url(#arrowhead-${idx})`}
              />
            );
          })}
        </svg>
      )}

      {/* Promotion Picker Modal */}
      {pendingPromotion && (
        <div
          className="absolute inset-0 bg-slate-900/55 flex items-center justify-center z-30"
          role="dialog"
          aria-label="Choose promotion piece"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 shadow-xl">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-3 text-center">
              Promote Pawn
            </p>
            <div className="flex items-center gap-2">
              {(['q', 'r', 'b', 'n'] as const).map((promo) => (
                <button
                  key={promo}
                  type="button"
                  aria-label={`Promote to ${PIECE_NAMES[promo]}`}
                  onClick={() => {
                    onMove?.(pendingPromotion.from, pendingPromotion.to, promo);
                    setPendingPromotion(null);
                  }}
                  className="w-14 h-14 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-900/40 border border-slate-200 dark:border-slate-700 p-2 transition-colors cursor-pointer"
                >
                  <ChessPieceSvg
                    type={promo}
                    color={pendingPromotion.color}
                    styleId={pieceStyle}
                  />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPendingPromotion(null)}
              className="mt-3 w-full text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 py-1 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
