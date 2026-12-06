import { DEFAULT_SETTINGS } from '../constants/chessConfig';
import type {
  AppNotification,
  AppSettings,
  ChessComAccount,
  SavedPosition,
  StoredGame,
  TrainingProgress,
} from '../types/chess';

const KEYS = {
  GAMES: 'crownline_games_v2',
  SETTINGS: 'crownline_settings_v3',
  LEGACY_SETTINGS_V2: 'crownline_settings_v2',
  POSITIONS: 'crownline_saved_positions_v2',
  TRAINING: 'crownline_training_progress_v2',
  NOTIFICATIONS: 'crownline_notifications_v2',
  CHESSCOM: 'crownline_chesscom_account_v1',
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEYS.SETTINGS);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    }
    const legacy = localStorage.getItem(KEYS.LEGACY_SETTINGS_V2);
    if (legacy) {
      const parsed = JSON.parse(legacy) as Partial<AppSettings>;
      const migrated: AppSettings = {
        ...DEFAULT_SETTINGS,
        ...parsed,
        boardTheme: DEFAULT_SETTINGS.boardTheme,
      };
      localStorage.setItem(KEYS.SETTINGS, JSON.stringify(migrated));
      return migrated;
    }
    return DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadChessComAccount(): ChessComAccount | null {
  try {
    const raw = localStorage.getItem(KEYS.CHESSCOM);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveChessComAccount(account: ChessComAccount | null): void {
  try {
    if (!account) {
      localStorage.removeItem(KEYS.CHESSCOM);
    } else {
      localStorage.setItem(KEYS.CHESSCOM, JSON.stringify(account));
    }
  } catch {
    // ignore
  }
}

export function loadGames(): StoredGame[] {
  try {
    const raw = localStorage.getItem(KEYS.GAMES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveGames(games: StoredGame[]): void {
  try {
    localStorage.setItem(KEYS.GAMES, JSON.stringify(games));
  } catch {
    // ignore storage quota errors
  }
}

export function loadSavedPositions(): SavedPosition[] {
  try {
    const raw = localStorage.getItem(KEYS.POSITIONS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSavedPositions(positions: SavedPosition[]): void {
  try {
    localStorage.setItem(KEYS.POSITIONS, JSON.stringify(positions));
  } catch {
    // ignore
  }
}

export function loadTrainingProgress(): TrainingProgress {
  try {
    const raw = localStorage.getItem(KEYS.TRAINING);
    if (!raw) {
      return {
        completedIds: [],
        attemptedIds: [],
        solvedFirstTryIds: [],
        streak: 0,
        bestStreak: 0,
      };
    }
    return JSON.parse(raw);
  } catch {
    return {
      completedIds: [],
      attemptedIds: [],
      solvedFirstTryIds: [],
      streak: 0,
      bestStreak: 0,
    };
  }
}

export function saveTrainingProgress(progress: TrainingProgress): void {
  try {
    localStorage.setItem(KEYS.TRAINING, JSON.stringify(progress));
  } catch {
    // ignore
  }
}

export function loadNotifications(): AppNotification[] {
  try {
    const raw = localStorage.getItem(KEYS.NOTIFICATIONS);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveNotifications(items: AppNotification[]): void {
  try {
    localStorage.setItem(KEYS.NOTIFICATIONS, JSON.stringify(items));
  } catch {
    // ignore
  }
}

export function getDisplayPlayerName(account: ChessComAccount | null): string {
  if (!account) return 'Guest';
  return account.profile.name || account.profile.username;
}

export function getCurrentChessComRating(
  account: ChessComAccount | null,
  games: StoredGame[]
): number | null {
  if (!account) return null;
  const stats = account.stats;
  const preferred =
    stats.chess_rapid?.last?.rating ??
    stats.chess_blitz?.last?.rating ??
    stats.chess_bullet?.last?.rating ??
    stats.chess_daily?.last?.rating;
  if (typeof preferred === 'number') return preferred;

  const ratedGames = games.filter((g) => typeof g.ratingAfter === 'number');
  if (ratedGames.length === 0) return null;
  ratedGames.sort(
    (a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime()
  );
  return ratedGames[0].ratingAfter;
}

export function clearAllUserHistory(): void {
  localStorage.setItem(KEYS.GAMES, JSON.stringify([]));
}
