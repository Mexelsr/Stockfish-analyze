import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  BarChart3,
  Crown,
  Lightbulb,
  Link2,
  Play,
  RefreshCw,
  Shuffle,
  Swords,
  Target,
  TrendingUp,
} from 'lucide-react';
import { DIFFICULTIES, TIME_CONTROLS } from '../constants/chessConfig';
import type {
  ChessComAccount,
  DifficultyKey,
  PlayerColorChoice,
  StoredGame,
  TimeControlKey,
} from '../types/chess';
import {
  buildPerformanceSeries,
  computeChessInsights,
  type TimeRangeKey,
} from '../utils/chessAnalytics';
import { formatRelativeDate } from '../utils/chessHelpers';

interface DashboardViewProps {
  games: StoredGame[];
  chessComAccount: ChessComAccount | null;
  syncingChessCom: boolean;
  onOpenChessComConnect: () => void;
  onSyncChessCom: () => void;
  onStartQuickPlay: (
    difficulty: DifficultyKey,
    color: PlayerColorChoice,
    timeControl: TimeControlKey
  ) => void;
  onOpenReview: (gameId: string) => void;
  onNavigateHistory: () => void;
}

type ChartMetric = 'rating' | 'winRate' | 'accuracy';

export const DashboardView: React.FC<DashboardViewProps> = ({
  games,
  chessComAccount,
  syncingChessCom,
  onOpenChessComConnect,
  onSyncChessCom,
  onStartQuickPlay,
  onOpenReview,
  onNavigateHistory,
}) => {
  const [chartMetric, setChartMetric] = useState<ChartMetric>('rating');
  const [timeRange, setTimeRange] = useState<TimeRangeKey>('month');
  const [ratingTimeControl, setRatingTimeControl] = useState<TimeControlKey | 'all'>('all');

  // Quick Play state
  const [qpDifficulty, setQpDifficulty] = useState<DifficultyKey>('medium');
  const [qpColor, setQpColor] = useState<PlayerColorChoice>('white');
  const [qpTimeControl, setQpTimeControl] = useState<TimeControlKey>('rapid');

  const sortedGames = useMemo(
    () =>
      [...games].sort(
        (a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime()
      ),
    [games]
  );

  const ratingStats = useMemo(() => {
    if (!chessComAccount) {
      return {
        connected: false,
        current: null as number | null,
        highest: null as number | null,
        delta: null as number | null,
        formatLabel: 'Not Connected',
      };
    }

    const stats = chessComAccount.stats;
    const formatEntries: {
      tc: TimeControlKey;
      label: string;
      stat: typeof stats.chess_rapid;
    }[] = [
      { tc: 'rapid', label: 'Rapid', stat: stats.chess_rapid },
      { tc: 'blitz', label: 'Blitz', stat: stats.chess_blitz },
      { tc: 'bullet', label: 'Bullet', stat: stats.chess_bullet },
      { tc: 'classical', label: 'Daily', stat: stats.chess_daily },
    ];

    if (ratingTimeControl === 'all') {
      const withRatings = formatEntries.filter(
        (e) => typeof e.stat?.last?.rating === 'number'
      );
      const primary = withRatings[0];
      const current = primary?.stat?.last?.rating ?? null;
      const peakCandidates = formatEntries
        .flatMap((e) => [e.stat?.best?.rating, e.stat?.last?.rating])
        .filter((v): v is number => typeof v === 'number');
      const highest = peakCandidates.length > 0 ? Math.max(...peakCandidates) : current;

      const primaryGames = primary
        ? sortedGames.filter(
            (g) =>
              g.source === 'chesscom' &&
              g.timeControl === primary.tc &&
              typeof g.ratingAfter === 'number'
          )
        : [];
      const newestRating = primaryGames[0]?.ratingAfter;
      const oldestRating = primaryGames[primaryGames.length - 1]?.ratingBefore;
      const delta =
        primaryGames.length >= 2 &&
        typeof newestRating === 'number' &&
        typeof oldestRating === 'number'
          ? newestRating - oldestRating
          : null;

      return {
        connected: true,
        current,
        highest,
        delta,
        formatLabel: primary ? `${primary.label} (Primary)` : 'Chess.com',
      };
    }

    const selectedEntry = formatEntries.find((e) => e.tc === ratingTimeControl);
    const current = selectedEntry?.stat?.last?.rating ?? null;
    const highest = selectedEntry?.stat?.best?.rating ?? current;
    const tcGames = sortedGames.filter(
      (g) =>
        g.source === 'chesscom' &&
        g.timeControl === ratingTimeControl &&
        typeof g.ratingAfter === 'number'
    );
    const newestTcRating = tcGames[0]?.ratingAfter;
    const oldestTcRating = tcGames[tcGames.length - 1]?.ratingBefore;
    const delta =
      tcGames.length >= 2 &&
      typeof newestTcRating === 'number' &&
      typeof oldestTcRating === 'number'
        ? newestTcRating - oldestTcRating
        : null;

    return {
      connected: true,
      current,
      highest,
      delta,
      formatLabel: selectedEntry?.label ?? TIME_CONTROLS[ratingTimeControl].label,
    };
  }, [chessComAccount, ratingTimeControl, sortedGames]);

  const gameStats = useMemo(() => {
    const accList = games.filter((g) => typeof g.accuracy === 'number').map((g) => g.accuracy!);
    const avgAccuracy =
      accList.length > 0
        ? Number((accList.reduce((a, b) => a + b, 0) / accList.length).toFixed(1))
        : null;

    if (chessComAccount) {
      const s = chessComAccount.stats;
      const records = [
        s.chess_bullet?.record,
        s.chess_blitz?.record,
        s.chess_rapid?.record,
        s.chess_daily?.record,
      ];
      let wins = 0;
      let losses = 0;
      let draws = 0;
      for (const r of records) {
        if (!r) continue;
        wins += r.win ?? 0;
        losses += r.loss ?? 0;
        draws += r.draw ?? 0;
      }
      const officialTotal = wins + losses + draws;
      if (officialTotal > 0) {
        const winPct = Math.round(((wins + draws * 0.5) / officialTotal) * 100);
        return { total: officialTotal, wins, losses, draws, winPct, avgAccuracy };
      }
    }

    const total = games.length;
    if (total === 0) {
      return {
        total: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        winPct: null as number | null,
        avgAccuracy: null as number | null,
      };
    }
    const wins = games.filter((g) => g.result === 'win').length;
    const losses = games.filter((g) => g.result === 'loss').length;
    const draws = games.filter((g) => g.result === 'draw').length;
    const winPct = Math.round(((wins + draws * 0.5) / total) * 100);
    return { total, wins, losses, draws, winPct, avgAccuracy };
  }, [chessComAccount, games]);

  const chartData = useMemo(() => {
    if (!chessComAccount) return [];
    const series = buildPerformanceSeries(games, timeRange);
    if (chartMetric === 'rating') {
      return series.filter((pt) => typeof pt.rating === 'number');
    }
    return series;
  }, [chessComAccount, games, timeRange, chartMetric]);

  const insights = useMemo(() => computeChessInsights(games), [games]);

  const recentGames = sortedGames.slice(0, 6);

  const profileDisplayName = chessComAccount
    ? chessComAccount.profile.name || chessComAccount.profile.username
    : null;

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-slate-900 dark:text-white">
            Chess Overview
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
            {chessComAccount ? (
              <>
                {chessComAccount.profile.title && (
                  <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                    {chessComAccount.profile.title}
                  </span>
                )}
                <span>
                  {profileDisplayName} (@{chessComAccount.profile.username}) · Powered by Stockfish 19 WASM
                </span>
              </>
            ) : (
              <span>Guest Session · Connect Chess.com for live rating &amp; progression</span>
            )}
          </p>
        </div>

        {chessComAccount && (
          <button
            type="button"
            disabled={syncingChessCom}
            onClick={onSyncChessCom}
            className="self-start sm:self-auto px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingChessCom ? 'animate-spin' : ''}`} />
            {syncingChessCom ? 'Syncing Chess.com...' : 'Sync Chess.com'}
          </button>
        )}
      </div>

      {/* Main asymmetric 2-column grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (~68% -> 8 cols) */}
        <div className="xl:col-span-8 space-y-6">
          {/* 1. Main Performance Chart */}
          <section
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
            aria-label="Performance Progression Chart"
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-5">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Performance Progression
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {!chessComAccount
                    ? 'Chess.com account required to display rating and performance progression'
                    : chartMetric === 'rating'
                      ? 'Official Chess.com Elo trajectory across synced matches'
                      : chartMetric === 'winRate'
                        ? 'Win rate percentage per session window'
                        : 'Average move accuracy across analyzed games'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {/* Metric switcher */}
                <div
                  className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-xl"
                  role="tablist"
                  aria-label="Chart metric"
                >
                  {(
                    [
                      { id: 'rating', label: 'Rating' },
                      { id: 'winRate', label: 'Win Rate' },
                      { id: 'accuracy', label: 'Accuracy' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={chartMetric === m.id}
                      onClick={() => setChartMetric(m.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        chartMetric === m.id
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {/* Time period selector */}
                <div
                  className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-xl"
                  role="tablist"
                  aria-label="Chart timeframe"
                >
                  {(
                    [
                      { id: 'day', label: 'Day' },
                      { id: 'week', label: 'Week' },
                      { id: 'month', label: 'Month' },
                      { id: 'year', label: 'Year' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={timeRange === t.id}
                      onClick={() => setTimeRange(t.id)}
                      className={`px-2 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        timeRange === t.id
                          ? 'bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {!chessComAccount ? (
              <div
                className="h-[268px] flex flex-col items-center justify-center text-center bg-slate-50/70 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-6"
                data-testid="progression-logged-out"
              >
                <BarChart3 className="w-8 h-8 text-slate-400 mb-2.5" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Connect Chess.com to track progression
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                  Sign in with your Chess.com username to load your authentic rating trajectory, win rate, and game accuracy.
                </p>
                <button
                  type="button"
                  onClick={onOpenChessComConnect}
                  className="mt-4 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Connect Chess.com
                </button>
              </div>
            ) : chartData.length === 0 ? (
              <div className="h-[268px] flex flex-col items-center justify-center text-center bg-slate-50/70 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-6">
                <BarChart3 className="w-8 h-8 text-slate-400 mb-2" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  No rated Chess.com games found in recent archives
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                  Recent monthly archives for @{chessComAccount.profile.username} did not include standard rated games yet.
                </p>
              </div>
            ) : (
              <div className="h-[268px] w-full" data-testid="performance-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="amberGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#F5A623" stopOpacity={0.42} />
                        <stop offset="95%" stopColor="#F5A623" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="coralGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#E76F51" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#E76F51" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" strokeOpacity={0.6} />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      minTickGap={22}
                      tick={{ fontSize: 12, fill: '#64748B' }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 12, fill: '#64748B' }}
                      domain={
                        chartMetric === 'rating'
                          ? ['dataMin - 20', 'dataMax + 20']
                          : [0, 100]
                      }
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const pt = payload[0].payload;
                        return (
                          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3 shadow-lg text-xs space-y-1">
                            <p className="font-semibold text-slate-900 dark:text-white">{pt.label}</p>
                            <p className="text-slate-600 dark:text-slate-300 tabular-nums">
                              Rating: <span className="font-mono font-semibold">{pt.rating ?? '—'}</span>
                            </p>
                            <p className="text-slate-600 dark:text-slate-300 tabular-nums">
                              Win Rate: <span className="font-mono font-semibold">{pt.winRate}%</span>
                            </p>
                            <p className="text-slate-600 dark:text-slate-300 tabular-nums">
                              Accuracy: <span className="font-mono font-semibold">{pt.accuracy || '—'}%</span>
                            </p>
                            <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                              {pt.games} {pt.games === 1 ? 'game' : 'games'} · {pt.wins}W / {pt.draws}D / {pt.losses}L
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey={chartMetric}
                      stroke={chartMetric === 'winRate' ? '#E76F51' : '#F5A623'}
                      strokeWidth={2.5}
                      fill={chartMetric === 'winRate' ? 'url(#coralGrad)' : 'url(#amberGrad)'}
                      activeDot={{ r: 5, strokeWidth: 2, stroke: '#FFFFFF' }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* 2. Bottom Row Split: Quick Play + Recent Games */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Quick Play Card */}
            <section
              className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col justify-between"
              aria-label="Quick Play"
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Quick Play
                  </h2>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    Skill {DIFFICULTIES[qpDifficulty].skillLevel}
                  </span>
                </div>

                {/* Difficulty selector */}
                <div className="mb-4">
                  <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                    Engine Strength
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(['easy', 'medium', 'hard', 'extreme'] as DifficultyKey[]).map((key) => {
                      const cfg = DIFFICULTIES[key];
                      const active = qpDifficulty === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setQpDifficulty(key)}
                          className={`px-3 py-2 rounded-xl text-left border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 border-[#0F172A] dark:border-amber-500'
                              : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="text-xs font-semibold">{cfg.label}</div>
                          <div
                            className={`text-[11px] font-mono tabular-nums ${
                              active ? 'text-slate-300 dark:text-slate-800' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            ~{cfg.eloEstimate} Elo
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Color + Time control */}
                <div className="grid grid-cols-2 gap-3 mb-5">
                  <div>
                    <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                      Play As
                    </span>
                    <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      {(
                        [
                          { id: 'white', label: 'W' },
                          { id: 'random', label: 'Rand' },
                          { id: 'black', label: 'B' },
                        ] as const
                      ).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setQpColor(c.id)}
                          aria-label={`Play as ${c.id}`}
                          className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                            qpColor === c.id
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {c.id === 'random' ? <Shuffle className="w-3.5 h-3.5 mx-auto" /> : c.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="qp-time-control"
                      className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
                    >
                      Time Control
                    </label>
                    <select
                      id="qp-time-control"
                      value={qpTimeControl}
                      onChange={(e) => setQpTimeControl(e.target.value as TimeControlKey)}
                      className="w-full h-[34px] px-2.5 text-xs font-medium rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border border-transparent focus:border-amber-500 focus:outline-none"
                    >
                      {Object.values(TIME_CONTROLS).map((tc) => (
                        <option key={tc.key} value={tc.key}>
                          {tc.label} ({tc.display})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onStartQuickPlay(qpDifficulty, qpColor, qpTimeControl)}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Play Match
              </button>
            </section>

            {/* Recent Games Table Card */}
            <section
              className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
              aria-label="Recent Games"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Recent Games
                </h2>
                <button
                  type="button"
                  onClick={onNavigateHistory}
                  className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline-offset-4 hover:underline cursor-pointer whitespace-nowrap"
                >
                  View all games
                </button>
              </div>

              {recentGames.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
                  <p className="font-medium text-slate-700 dark:text-slate-300">
                    No recorded games yet
                  </p>
                  <p>
                    Connect your Chess.com account to sync recent games or start a match against Stockfish.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        <th className="pb-2.5 pr-2">Opponent</th>
                        <th className="pb-2.5 pr-2">Opening</th>
                        <th className="pb-2.5 pr-2 text-right">Moves</th>
                        <th className="pb-2.5 pr-2">Result</th>
                        <th className="pb-2.5 text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {recentGames.map((g) => (
                        <tr
                          key={g.id}
                          onClick={() => onOpenReview(g.id)}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer group"
                        >
                          <td className="py-2.5 pr-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`w-3 h-3 rounded-sm border shrink-0 ${
                                  g.playerColor === 'w'
                                    ? 'bg-white border-slate-300'
                                    : 'bg-slate-800 border-slate-700'
                                }`}
                                title={`Played ${g.playerColor === 'w' ? 'White' : 'Black'}`}
                              />
                              <div className="min-w-0">
                                <div className="font-medium text-slate-900 dark:text-white truncate max-w-[135px] group-hover:text-amber-600 dark:group-hover:text-amber-400">
                                  {g.opponentName}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                                  {g.opponentRating} · {TIME_CONTROLS[g.timeControl].label}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 pr-2 text-slate-600 dark:text-slate-300 max-w-[115px] truncate">
                            {g.opening}
                          </td>
                          <td className="py-2.5 pr-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {g.moveCount}
                          </td>
                          <td className="py-2.5 pr-2 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                g.result === 'win'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : g.result === 'loss'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {g.result === 'win' ? 'Win' : g.result === 'loss' ? 'Loss' : 'Draw'}
                            </span>
                          </td>
                          <td className="py-2.5 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                            {formatRelativeDate(g.playedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>

        {/* RIGHT COLUMN (~32% -> 4 cols) */}
        <div className="xl:col-span-4 space-y-5">
          {/* 3. Current Chess Rating Card */}
          <section
            className="rounded-2xl bg-[#F5A623] text-slate-950 p-5 sm:p-6 shadow-sm"
            aria-label="Current Chess Rating"
            data-testid="rating-card"
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center shadow-xs shrink-0">
                <Crown className="w-5 h-5 text-[#D97706]" />
              </div>
              {chessComAccount && (
                <select
                  aria-label="Filter rating by time control"
                  value={ratingTimeControl}
                  onChange={(e) => setRatingTimeControl(e.target.value as TimeControlKey | 'all')}
                  className="px-2.5 py-1 rounded-lg bg-slate-950/12 text-slate-950 text-xs font-semibold border border-slate-950/15 focus:outline-none cursor-pointer"
                >
                  <option value="all">Primary Format</option>
                  <option value="rapid">Rapid</option>
                  <option value="blitz">Blitz</option>
                  <option value="bullet">Bullet</option>
                  <option value="classical">Daily</option>
                </select>
              )}
            </div>

            <p className="text-xs font-semibold text-slate-900/80 tracking-wide">
              Current Chess Rating
            </p>

            {!chessComAccount ? (
              <div className="mt-1.5 space-y-3">
                <div className="text-2xl font-display font-bold text-slate-950">
                  Not Connected
                </div>
                <p className="text-xs text-slate-900/80 leading-relaxed">
                  Log in with your Chess.com account to display your verified rating, peak Elo, and rating progression.
                </p>
                <button
                  type="button"
                  onClick={onOpenChessComConnect}
                  className="w-full py-2 px-3.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Connect Chess.com
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-baseline gap-3 mt-1">
                  <span className="text-4xl font-display font-bold tabular-nums text-slate-950">
                    {ratingStats.current ?? '—'}
                  </span>
                  {ratingStats.delta !== null && (
                    <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-slate-900 tabular-nums">
                      {ratingStats.delta >= 0 ? (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      )}
                      {ratingStats.delta >= 0 ? `+${ratingStats.delta}` : ratingStats.delta} recent
                    </span>
                  )}
                </div>

                <div className="mt-4 pt-3.5 border-t border-slate-950/12 flex items-center justify-between text-xs font-medium text-slate-900/85 tabular-nums">
                  <span>Peak Rating: {ratingStats.highest ?? '—'}</span>
                  <span>{ratingStats.formatLabel}</span>
                </div>
              </>
            )}
          </section>

          {/* 4. Game Statistics Card */}
          <section
            className="bg-slate-50/90 dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5"
            aria-label="Game Statistics"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Swords className="w-4 h-4" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Game Statistics
                </h2>
              </div>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {gameStats.total.toLocaleString()} total
              </span>
            </div>

            <div className="grid grid-cols-2 gap-y-4 gap-x-6">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Wins</div>
                <div className="text-xl font-bold font-display text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                  {gameStats.wins.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Losses</div>
                <div className="text-xl font-bold font-display text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                  {gameStats.losses.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Draws</div>
                <div className="text-xl font-bold font-display text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {gameStats.draws.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate</div>
                <div className="text-xl font-bold font-display text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {gameStats.winPct !== null ? `${gameStats.winPct}%` : '—'}
                </div>
              </div>
            </div>

            <div className="mt-4 pt-3.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Average Accuracy</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                {gameStats.avgAccuracy !== null ? `${gameStats.avgAccuracy}%` : '—'}
              </span>
            </div>
          </section>

          {/* 5. Chess Insights Card */}
          <section
            className="bg-slate-50/90 dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5"
            aria-label="Chess Insights"
          >
            <div className="flex items-center gap-2.5 mb-4">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Lightbulb className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Chess Insights
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Derived from your recorded games
                </p>
              </div>
            </div>

            {!insights.hasData ? (
              <div className="py-5 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-xl px-4">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  No insights available yet
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Connect your Chess.com account or play a game against Stockfish to analyze openings and patterns.
                </p>
              </div>
            ) : (
              <dl className="space-y-3 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    Top Opening
                  </dt>
                  <dd className="font-medium text-slate-900 dark:text-white text-right">
                    {insights.mostPlayedOpening
                      ? `${insights.mostPlayedOpening.name} · ${insights.mostPlayedOpening.winRate}%`
                      : '—'}
                  </dd>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    Best Time Control
                  </dt>
                  <dd className="font-medium text-slate-900 dark:text-white text-right tabular-nums">
                    {insights.strongestTimeControl
                      ? `${TIME_CONTROLS[insights.strongestTimeControl.label].label} · ${insights.strongestTimeControl.winRate}%`
                      : '—'}
                  </dd>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Target className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                    Avg Centipawn Loss
                  </dt>
                  <dd className="font-mono font-semibold text-slate-900 dark:text-white text-right tabular-nums">
                    {insights.averageAcpl !== null ? `${insights.averageAcpl} cp` : 'Run review'}
                  </dd>
                </div>

                {insights.phaseWeakness && (
                  <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800">
                    <dt className="text-slate-500 dark:text-slate-400 mb-0.5">Focus Area</dt>
                    <dd className="font-medium text-slate-900 dark:text-white">
                      {insights.phaseWeakness.phase} ·{' '}
                      <span className="text-slate-600 dark:text-slate-400 font-normal">
                        {insights.phaseWeakness.detail}
                      </span>
                    </dd>
                  </div>
                )}

                {insights.commonMistakeLabel && (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800">
                    <dt className="text-slate-500 dark:text-slate-400 mb-0.5">Common Pattern</dt>
                    <dd className="font-medium text-slate-900 dark:text-white">
                      {insights.commonMistakeLabel}
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
