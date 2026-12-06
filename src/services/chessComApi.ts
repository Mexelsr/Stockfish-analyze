import { Chess } from 'chess.js';
import type {
  ChessColor,
  ChessComAccount,
  ChessComProfile,
  ChessComStats,
  GameResult,
  StoredGame,
  TimeControlKey,
} from '../types/chess';
import { detectOpeningFromSan } from '../utils/chessAnalytics';

interface RawChessComPlayer {
  username: string;
  name?: string;
  avatar?: string;
  title?: string;
  country?: string;
  location?: string;
  followers?: number;
  status?: string;
  league?: string;
  url: string;
  joined?: number;
  last_online?: number;
}

export interface RawChessComGame {
  url: string;
  pgn?: string;
  time_control?: string;
  end_time: number;
  rated?: boolean;
  time_class: 'bullet' | 'blitz' | 'rapid' | 'daily' | string;
  rules?: string;
  eco?: string;
  accuracies?: { white?: number; black?: number };
  white: {
    rating: number;
    result: string;
    username: string;
  };
  black: {
    rating: number;
    result: string;
    username: string;
  };
}

export function extractEcoSlugName(ecoUrl?: string): string | null {
  if (!ecoUrl) return null;
  const parts = ecoUrl.split('/openings/');
  if (parts.length < 2) return null;
  const slug = parts[1].split('?')[0].split('#')[0];
  if (!slug) return null;
  return slug
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function mapChessComResult(rawResult: string): { result: GameResult; reason: string } {
  const r = rawResult.toLowerCase();
  if (r === 'win') return { result: 'win', reason: 'Won' };
  if (
    r === 'agreed' ||
    r === 'repetition' ||
    r === 'stalemate' ||
    r === 'insufficient' ||
    r === '50move' ||
    r === 'timevsinsufficient'
  ) {
    const reasonMap: Record<string, string> = {
      agreed: 'Agreement',
      repetition: 'Repetition',
      stalemate: 'Stalemate',
      insufficient: 'Insufficient Material',
      '50move': '50-Move Rule',
      timevsinsufficient: 'Timeout vs Insufficient',
    };
    return { result: 'draw', reason: reasonMap[r] ?? 'Draw' };
  }
  const lossReasons: Record<string, string> = {
    checkmated: 'Checkmate',
    resigned: 'Resignation',
    timeout: 'Time Out',
    abandoned: 'Abandoned',
    lose: 'Lost',
  };
  return { result: 'loss', reason: lossReasons[r] ?? 'Lost' };
}

export function mapTimeClass(timeClass: string): TimeControlKey {
  if (timeClass === 'bullet') return 'bullet';
  if (timeClass === 'blitz') return 'blitz';
  if (timeClass === 'rapid') return 'rapid';
  if (timeClass === 'daily') return 'classical';
  return 'rapid';
}

export function mapChessComGamesToStoredGames(
  rawGames: RawChessComGame[],
  username: string
): StoredGame[] {
  const lowerUser = username.toLowerCase();

  // Filter standard chess games with valid PGNs and sort chronologically oldest -> newest
  const validStandard = rawGames
    .filter((g) => (!g.rules || g.rules === 'chess') && Boolean(g.pgn))
    .sort((a, b) => a.end_time - b.end_time);

  const prevRatingByTc = new Map<TimeControlKey, number>();
  const stored: StoredGame[] = [];

  for (const g of validStandard) {
    if (!g.pgn) continue;
    const isWhite = g.white.username.toLowerCase() === lowerUser;
    const isBlack = g.black.username.toLowerCase() === lowerUser;
    if (!isWhite && !isBlack) continue;

    const playerColor: ChessColor = isWhite ? 'w' : 'b';
    const playerSide = isWhite ? g.white : g.black;
    const oppSide = isWhite ? g.black : g.white;

    const chess = new Chess();
    try {
      chess.loadPgn(g.pgn);
    } catch {
      continue;
    }

    const headers = chess.getHeaders();
    const sans = chess.history();
    if (sans.length === 0) continue;

    const tc = mapTimeClass(g.time_class);
    const { result, reason } = mapChessComResult(playerSide.result);
    const detected = detectOpeningFromSan(sans);
    const ecoFromHeader = extractEcoSlugName(headers.ECOUrl || g.eco);
    const openingName = ecoFromHeader || detected.name;
    const openingEco = headers.ECO || detected.eco;

    const ratingAfter = playerSide.rating;
    const ratingBefore = prevRatingByTc.get(tc) ?? ratingAfter;
    const ratingDelta = ratingAfter - ratingBefore;
    prevRatingByTc.set(tc, ratingAfter);

    const acc = isWhite ? g.accuracies?.white : g.accuracies?.black;
    const idSlug = g.url.split('/').pop() || `${g.end_time}`;

    stored.push({
      id: `cc-${idSlug}`,
      playedAt: new Date(g.end_time * 1000).toISOString(),
      opponentName: oppSide.username,
      opponentRating: oppSide.rating,
      difficulty: 'medium',
      playerColor,
      result,
      resultReason: reason,
      timeControl: tc,
      moveCount: Math.max(1, Math.ceil(sans.length / 2)),
      pgn: g.pgn,
      finalFen: chess.fen(),
      opening: openingName,
      openingEco,
      ratingBefore,
      ratingAfter,
      ratingDelta,
      accuracy: typeof acc === 'number' ? Number(acc.toFixed(1)) : undefined,
      source: 'chesscom',
      externalUrl: g.url,
    });
  }

  return stored.reverse(); // newest first
}

export async function fetchChessComAccountAndGames(
  rawUsername: string,
  maxGames = 60
): Promise<{ account: ChessComAccount; games: StoredGame[] }> {
  const cleanUser = rawUsername.trim().toLowerCase();
  if (!cleanUser) {
    throw new Error('Please enter your Chess.com username.');
  }

  const res = await fetch(
    `/api/chesscom/${encodeURIComponent(cleanUser)}?maxGames=${encodeURIComponent(
      String(maxGames)
    )}`
  );

  const payload = (await res.json().catch(() => ({}))) as {
    error?: string;
    profile?: RawChessComPlayer;
    stats?: ChessComStats;
    games?: RawChessComGame[];
  };

  if (!res.ok || !payload.profile) {
    throw new Error(
      payload.error || `Chess.com request failed (${res.status}). Please try again.`
    );
  }

  const rawProfile = payload.profile;
  const stats = payload.stats ?? {};
  const collectedRawGames = Array.isArray(payload.games) ? payload.games : [];

  const countryCode = rawProfile.country
    ? rawProfile.country.split('/').pop()?.toUpperCase()
    : undefined;

  const profile: ChessComProfile = {
    username: rawProfile.username,
    name: rawProfile.name?.trim() || undefined,
    avatar: rawProfile.avatar || undefined,
    title: rawProfile.title || undefined,
    countryCode,
    location: rawProfile.location || undefined,
    followers: rawProfile.followers,
    status: rawProfile.status,
    league: rawProfile.league,
    url: rawProfile.url,
    joined: rawProfile.joined,
    lastOnline: rawProfile.last_online,
  };

  const games = mapChessComGamesToStoredGames(collectedRawGames, rawProfile.username);

  return {
    account: {
      profile,
      stats,
      syncedAt: new Date().toISOString(),
    },
    games,
  };
}
