export type NavSection =
  | 'dashboard'
  | 'play'
  | 'analysis'
  | 'review'
  | 'training'
  | 'history'
  | 'statistics'
  | 'settings';

export type DifficultyKey = 'easy' | 'medium' | 'hard' | 'extreme';

export type TimeControlKey = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'unlimited';

export type PlayerColorChoice = 'white' | 'black' | 'random';

export type ChessColor = 'w' | 'b';

export type GameResult = 'win' | 'loss' | 'draw';

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'missed_win'
  | 'blunder';

export type BoardThemeId = 'walnut' | 'emerald' | 'slate' | 'amber';
export type PieceStyleId = 'staunton' | 'neo' | 'ivory';
export type ThemeMode = 'light' | 'dark';

export interface DifficultyConfig {
  key: DifficultyKey;
  label: string;
  skillLevel: number;
  eloEstimate: number;
  moveTimeMs: number;
  depthCap: number;
  description: string;
}

export interface TimeControlConfig {
  key: TimeControlKey;
  label: string;
  initialSeconds: number;
  incrementSeconds: number;
  display: string;
}

export interface EvalScore {
  type: 'cp' | 'mate';
  value: number; // Always normalized from White's perspective (+ favors White, - favors Black)
}

export interface EngineLine {
  multipv: number;
  depth: number;
  seldepth?: number;
  score: EvalScore;
  nodes?: number;
  nps?: number;
  timeMs?: number;
  pvUci: string[];
  pvSan: string[];
}

export interface ReviewedMove {
  ply: number; // 1-indexed half-move
  moveNumber: number;
  color: ChessColor;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: EvalScore;
  evalAfter: EvalScore;
  bestMoveUci: string;
  bestMoveSan: string;
  classification: MoveClassification;
  cpLoss: number;
  winProbBefore: number;
  winProbAfter: number;
  winProbLoss: number;
  isCritical: boolean;
}

export interface GameReviewSummary {
  analyzedAt: string;
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteAcpl: number;
  blackAcpl: number;
  whiteEstimatedRating?: number;
  blackEstimatedRating?: number;
  counts: Record<MoveClassification, number>;
  whiteCounts: Record<MoveClassification, number>;
  blackCounts: Record<MoveClassification, number>;
  moves: ReviewedMove[];
  criticalPlies: number[];
}

export interface StoredGame {
  id: string;
  playedAt: string; // ISO timestamp
  opponentName: string;
  opponentRating: number;
  difficulty: DifficultyKey;
  playerColor: ChessColor;
  result: GameResult;
  resultReason: string;
  timeControl: TimeControlKey;
  moveCount: number; // full moves
  pgn: string;
  finalFen: string;
  opening: string;
  openingEco: string;
  ratingBefore: number | null;
  ratingAfter: number | null;
  ratingDelta: number | null;
  accuracy?: number;
  acpl?: number;
  review?: GameReviewSummary;
  source: 'played' | 'imported' | 'chesscom';
  externalUrl?: string;
}

export interface SavedPosition {
  id: string;
  title: string;
  fen: string;
  notes: string;
  evalText?: string;
  bestMoveSan?: string;
  savedAt: string;
}

export type TrainingCategory =
  | 'tactics'
  | 'checkmate'
  | 'opening'
  | 'endgame'
  | 'calculation'
  | 'evaluation';

export interface TrainingPuzzle {
  id: string;
  category: TrainingCategory;
  title: string;
  rating: number;
  theme: string;
  fen: string;
  sideToMove: ChessColor;
  solutionUci: string[]; // Sequence of expected moves (player, opponent reply, player...)
  hint: string;
  explanation: string;
  evaluationTarget?: 'winning_white' | 'winning_black' | 'equal';
}

export interface TrainingProgress {
  completedIds: string[];
  attemptedIds: string[];
  solvedFirstTryIds: string[];
  streak: number;
  bestStreak: number;
  lastPracticedAt?: string;
}

export interface ChessComFormatStats {
  last?: { rating: number; date: number; rd?: number };
  best?: { rating: number; date: number; game?: string };
  record?: { win: number; loss: number; draw: number };
}

export interface ChessComProfile {
  username: string;
  name?: string;
  avatar?: string;
  title?: string;
  countryCode?: string;
  location?: string;
  followers?: number;
  status?: string;
  league?: string;
  url: string;
  joined?: number;
  lastOnline?: number;
}

export interface ChessComStats {
  chess_bullet?: ChessComFormatStats;
  chess_blitz?: ChessComFormatStats;
  chess_rapid?: ChessComFormatStats;
  chess_daily?: ChessComFormatStats;
  fide?: number;
  tactics?: { highest?: { rating: number } };
}

export interface ChessComAccount {
  profile: ChessComProfile;
  stats: ChessComStats;
  syncedAt: string;
}

export interface AppSettings {
  themeMode: ThemeMode;
  boardTheme: BoardThemeId;
  pieceStyle: PieceStyleId;
  defaultOrientation: 'auto' | 'white' | 'black';
  soundEnabled: boolean;
  showCoordinates: boolean;
  showLegalMoves: boolean;
  analysisDepth: number;
  analysisTimeMs: number;
  multiPvCount: number;
  sidebarCollapsed: boolean;
}

export interface AppNotification {
  id: string;
  title: string;
  detail: string;
  createdAt: string;
  read: boolean;
  targetSection?: NavSection;
  targetGameId?: string;
}
