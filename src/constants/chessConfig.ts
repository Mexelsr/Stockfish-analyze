import type {
  AppSettings,
  BoardThemeId,
  DifficultyConfig,
  DifficultyKey,
  PieceStyleId,
  TimeControlConfig,
  TimeControlKey,
} from '../types/chess';

export const DIFFICULTIES: Record<DifficultyKey, DifficultyConfig> = {
  easy: {
    key: 'easy',
    label: 'Easy',
    skillLevel: 2,
    eloEstimate: 950,
    moveTimeMs: 350,
    depthCap: 5,
    description: 'Skill Level 2 · Relaxed tactical play for beginners and warm-ups.',
  },
  medium: {
    key: 'medium',
    label: 'Medium',
    skillLevel: 8,
    eloEstimate: 1450,
    moveTimeMs: 650,
    depthCap: 10,
    description: 'Skill Level 8 · Balanced positional play with occasional inaccuracies.',
  },
  hard: {
    key: 'hard',
    label: 'Hard',
    skillLevel: 16,
    eloEstimate: 2100,
    moveTimeMs: 1100,
    depthCap: 14,
    description: 'Skill Level 16 · Sharp calculation and disciplined endgame technique.',
  },
  extreme: {
    key: 'extreme',
    label: 'Extreme',
    skillLevel: 20,
    eloEstimate: 2850,
    moveTimeMs: 1800,
    depthCap: 18,
    description: 'Skill Level 20 · Full Stockfish 19 WASM strength with deep search.',
  },
};

export const TIME_CONTROLS: Record<TimeControlKey, TimeControlConfig> = {
  bullet: {
    key: 'bullet',
    label: 'Bullet',
    initialSeconds: 60,
    incrementSeconds: 0,
    display: '1+0',
  },
  blitz: {
    key: 'blitz',
    label: 'Blitz',
    initialSeconds: 300,
    incrementSeconds: 0,
    display: '5+0',
  },
  rapid: {
    key: 'rapid',
    label: 'Rapid',
    initialSeconds: 600,
    incrementSeconds: 0,
    display: '10+0',
  },
  classical: {
    key: 'classical',
    label: 'Classical',
    initialSeconds: 1800,
    incrementSeconds: 0,
    display: '30+0',
  },
  unlimited: {
    key: 'unlimited',
    label: 'Unlimited',
    initialSeconds: 0,
    incrementSeconds: 0,
    display: 'No Clock',
  },
};

export interface BoardThemeSpec {
  id: BoardThemeId;
  name: string;
  lightSquare: string;
  darkSquare: string;
  lastMoveLight: string;
  lastMoveDark: string;
  selectedSquare: string;
  checkSquare: string;
  coordLight: string;
  coordDark: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardThemeSpec> = {
  walnut: {
    id: 'walnut',
    name: 'Classic Walnut',
    lightSquare: '#F2E7D5',
    darkSquare: '#B58863',
    lastMoveLight: '#F6E58D',
    lastMoveDark: '#D4B852',
    selectedSquare: '#F5A623',
    checkSquare: '#E74C3C',
    coordLight: '#8C6239',
    coordDark: '#F2E7D5',
  },
  emerald: {
    id: 'emerald',
    name: 'Tournament Green',
    lightSquare: '#EBECD0',
    darkSquare: '#739552',
    lastMoveLight: '#F5F682',
    lastMoveDark: '#B9CA43',
    selectedSquare: '#F59E0B',
    checkSquare: '#DC2626',
    coordLight: '#739552',
    coordDark: '#EBECD0',
  },
  slate: {
    id: 'slate',
    name: 'Studio Slate',
    lightSquare: '#E8EDF2',
    darkSquare: '#7A8EA3',
    lastMoveLight: '#FDE68A',
    lastMoveDark: '#D9A74A',
    selectedSquare: '#F5A623',
    checkSquare: '#EF4444',
    coordLight: '#4F6275',
    coordDark: '#E8EDF2',
  },
  amber: {
    id: 'amber',
    name: 'Warm Birch',
    lightSquare: '#FAF4E8',
    darkSquare: '#C9985B',
    lastMoveLight: '#FDE047',
    lastMoveDark: '#CA9A2E',
    selectedSquare: '#EA580C',
    checkSquare: '#DC2626',
    coordLight: '#8F6431',
    coordDark: '#FAF4E8',
  },
};

export const PIECE_STYLE_LABELS: Record<PieceStyleId, string> = {
  staunton: 'Classic Staunton',
  neo: 'Modern Neo',
  ivory: 'Editorial Ivory',
};

export const DEFAULT_SETTINGS: AppSettings = {
  themeMode: 'light',
  boardTheme: 'emerald',
  pieceStyle: 'staunton',
  defaultOrientation: 'auto',
  soundEnabled: true,
  showCoordinates: true,
  showLegalMoves: true,
  analysisDepth: 15,
  analysisTimeMs: 2500,
  multiPvCount: 3,
  sidebarCollapsed: false,
};
