import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Link2 } from 'lucide-react';
import { DIFFICULTIES } from '../constants/chessConfig';
import type { ChessComAccount, DifficultyKey, StoredGame } from '../types/chess';

interface StatisticsViewProps {
  games: StoredGame[];
  chessComAccount: ChessComAccount | null;
  onOpenChessComConnect: () => void;
}

export const StatisticsView: React.FC<StatisticsViewProps> = ({
  games,
  chessComAccount,
  onOpenChessComConnect,
}) => {
  const stats = useMemo(() => {
    const sorted = [...games].sort(
      (a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime()
    );

    const ratingHistory = sorted
      .filter((g) => typeof g.ratingAfter === 'number')
      .map((g, idx) => ({
        game: `#${idx + 1}`,
        rating: g.ratingAfter as number,
        accuracy: g.accuracy ?? null,
      }));

    const byDiff = (['easy', 'medium', 'hard', 'extreme'] as DifficultyKey[]).map((key) => {
      const subset = games.filter((g) => g.source === 'played' && g.difficulty === key);
      return {
        name: DIFFICULTIES[key].label,
        wins: subset.filter((g) => g.result === 'win').length,
        draws: subset.filter((g) => g.result === 'draw').length,
        losses: subset.filter((g) => g.result === 'loss').length,
        total: subset.length,
      };
    });

    const whiteGames = games.filter((g) => g.playerColor === 'w');
    const blackGames = games.filter((g) => g.playerColor === 'b');
    const calcWinRate = (arr: StoredGame[]) =>
      arr.length === 0
        ? 0
        : Math.round(
            (arr.reduce((s, g) => s + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0), 0) /
              arr.length) *
              100
          );

    const openingMap = new Map<
      string,
      { name: string; eco: string; total: number; wins: number; draws: number; losses: number }
    >();
    for (const g of games) {
      const entry = openingMap.get(g.opening) ?? {
        name: g.opening,
        eco: g.openingEco,
        total: 0,
        wins: 0,
        draws: 0,
        losses: 0,
      };
      entry.total += 1;
      if (g.result === 'win') entry.wins += 1;
      else if (g.result === 'draw') entry.draws += 1;
      else entry.losses += 1;
      openingMap.set(g.opening, entry);
    }

    const openings = Array.from(openingMap.values()).sort((a, b) => b.total - a.total);

    return {
      ratingHistory,
      byDiff,
      whiteCount: whiteGames.length,
      blackCount: blackGames.length,
      whiteWinRate: calcWinRate(whiteGames),
      blackWinRate: calcWinRate(blackGames),
      openings,
    };
  }, [games]);

  const chessComRatings = useMemo(() => {
    if (!chessComAccount) return [];
    const s = chessComAccount.stats;
    return [
      { label: 'Rapid', data: s.chess_rapid },
      { label: 'Blitz', data: s.chess_blitz },
      { label: 'Bullet', data: s.chess_bullet },
      { label: 'Daily', data: s.chess_daily },
    ];
  }, [chessComAccount]);

  if (games.length === 0 && !chessComAccount) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          No Statistics Available
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Connect your Chess.com account to view official ratings and match statistics, or play a game against Stockfish.
        </p>
        <button
          type="button"
          onClick={onOpenChessComConnect}
          className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Link2 className="w-3.5 h-3.5" />
          Connect Chess.com
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Performance Statistics
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
          {chessComAccount
            ? `Chess.com profile @${chessComAccount.profile.username} · ${games.length} synced & local matches`
            : `Aggregated across ${games.length} local matches`}
        </p>
      </div>

      {/* Chess.com Official Format Ratings (only when logged in) */}
      {chessComAccount && (
        <section aria-label="Chess.com Format Ratings" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {chessComRatings.map((fmt) => {
            const current = fmt.data?.last?.rating;
            const best = fmt.data?.best?.rating;
            const rec = fmt.data?.record;
            const total = rec ? rec.win + rec.loss + rec.draw : 0;
            return (
              <div
                key={fmt.label}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5"
              >
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Chess.com {fmt.label}
                </div>
                <div className="text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                  {typeof current === 'number' ? current : '—'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  Peak {typeof best === 'number' ? best : '—'} · {total.toLocaleString()} games
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Color Performance Split */}
      {games.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Score as White</div>
            <div className="text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums mt-1">
              {stats.whiteWinRate}%
            </div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">{stats.whiteCount} games</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Score as Black</div>
            <div className="text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums mt-1">
              {stats.blackWinRate}%
            </div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">{stats.blackCount} games</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Avg Game Length</div>
            <div className="text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums mt-1">
              {Math.round(games.reduce((s, g) => s + g.moveCount, 0) / games.length)} moves
            </div>
            <div className="text-xs text-slate-500 mt-1">Per match</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Openings Played</div>
            <div className="text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums mt-1">
              {stats.openings.length}
            </div>
            <div className="text-xs text-slate-500 mt-1">Distinct systems</div>
          </div>
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
            Rating Trajectory
          </h2>
          {!chessComAccount || stats.ratingHistory.length === 0 ? (
            <div className="h-[240px] flex flex-col items-center justify-center text-center bg-slate-50/70 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-6">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {chessComAccount
                  ? 'No rated Chess.com games found in synced archives.'
                  : 'Connect your Chess.com account to view official rating progression.'}
              </p>
              {!chessComAccount && (
                <button
                  type="button"
                  onClick={onOpenChessComConnect}
                  className="mt-3 px-3.5 py-1.5 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  Connect Chess.com
                </button>
              )}
            </div>
          ) : (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={stats.ratingHistory}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" strokeOpacity={0.6} />
                  <XAxis dataKey="game" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis domain={['dataMin - 15', 'dataMax + 15']} tick={{ fontSize: 11, fill: '#64748B' }} width={42} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="rating"
                    stroke="#F5A623"
                    strokeWidth={2.5}
                    dot={{ r: 3.5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
            Results by Stockfish Difficulty
          </h2>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.byDiff}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" strokeOpacity={0.6} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} width={28} />
                <Tooltip />
                <Bar dataKey="wins" stackId="a" fill="#10B981" name="Wins" radius={[0, 0, 0, 0]} />
                <Bar dataKey="draws" stackId="a" fill="#94A3B8" name="Draws" />
                <Bar dataKey="losses" stackId="a" fill="#EF4444" name="Losses" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Opening Performance Table */}
      {stats.openings.length > 0 && (
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
            Opening Repertoire Performance
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500">
                  <th className="pb-2.5 pr-3">ECO</th>
                  <th className="pb-2.5 pr-3">Opening</th>
                  <th className="pb-2.5 pr-3 text-right">Games</th>
                  <th className="pb-2.5 pr-3 text-right">Wins</th>
                  <th className="pb-2.5 pr-3 text-right">Draws</th>
                  <th className="pb-2.5 text-right">Losses</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {stats.openings.map((op) => (
                  <tr key={op.name}>
                    <td className="py-2.5 pr-3 font-mono text-slate-500">{op.eco}</td>
                    <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white">
                      {op.name}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{op.total}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-emerald-600">
                      {op.wins}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-500">
                      {op.draws}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-rose-600">
                      {op.losses}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
