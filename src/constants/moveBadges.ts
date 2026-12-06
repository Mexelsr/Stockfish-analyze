import type { MoveClassification } from '../types/chess';

export interface MoveBadgeMeta {
  classification: MoveClassification;
  emoji: string;
  symbol: string;
  label: string;
  hex: string;
  textClass: string;
  surfaceClass: string;
}

export const CLASSIFICATION_ORDER: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'missed_win',
  'blunder',
];

export const MOVE_CLASSIFICATION_META: Record<MoveClassification, MoveBadgeMeta> = {
  brilliant: {
    classification: 'brilliant',
    emoji: '💎',
    symbol: '!!',
    label: 'Brilliant',
    hex: '#0891B2',
    textClass: 'text-cyan-600 dark:text-cyan-400',
    surfaceClass: 'bg-cyan-50 dark:bg-cyan-950/50 border-cyan-200 dark:border-cyan-800/70',
  },
  great: {
    classification: 'great',
    emoji: '❗',
    symbol: '!',
    label: 'Great',
    hex: '#2563EB',
    textClass: 'text-blue-600 dark:text-blue-400',
    surfaceClass: 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800/70',
  },
  best: {
    classification: 'best',
    emoji: '⭐',
    symbol: '★',
    label: 'Best',
    hex: '#16A34A',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    surfaceClass: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70',
  },
  excellent: {
    classification: 'excellent',
    emoji: '✨',
    symbol: '✓',
    label: 'Excellent',
    hex: '#22C55E',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    surfaceClass: 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-800/60',
  },
  good: {
    classification: 'good',
    emoji: '👍',
    symbol: '✓',
    label: 'Good',
    hex: '#65A30D',
    textClass: 'text-lime-700 dark:text-lime-400',
    surfaceClass: 'bg-lime-50 dark:bg-lime-950/40 border-lime-200 dark:border-lime-800/60',
  },
  book: {
    classification: 'book',
    emoji: '📖',
    symbol: '📖',
    label: 'Book',
    hex: '#A16207',
    textClass: 'text-amber-700 dark:text-amber-400',
    surfaceClass: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60',
  },
  inaccuracy: {
    classification: 'inaccuracy',
    emoji: '❓',
    symbol: '?!',
    label: 'Inaccuracy',
    hex: '#D97706',
    textClass: 'text-amber-600 dark:text-amber-400',
    surfaceClass: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70',
  },
  mistake: {
    classification: 'mistake',
    emoji: '⚠️',
    symbol: '?',
    label: 'Mistake',
    hex: '#EA580C',
    textClass: 'text-orange-600 dark:text-orange-400',
    surfaceClass: 'bg-orange-50 dark:bg-orange-950/50 border-orange-200 dark:border-orange-800/70',
  },
  missed_win: {
    classification: 'missed_win',
    emoji: '❌',
    symbol: '✕',
    label: 'Miss',
    hex: '#E11D48',
    textClass: 'text-rose-600 dark:text-rose-400',
    surfaceClass: 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70',
  },
  blunder: {
    classification: 'blunder',
    emoji: '💥',
    symbol: '??',
    label: 'Blunder',
    hex: '#DC2626',
    textClass: 'text-rose-600 dark:text-rose-400',
    surfaceClass: 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800/80',
  },
};

export function createEmptyClassificationCounts(): Record<MoveClassification, number> {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    missed_win: 0,
    blunder: 0,
  };
}
