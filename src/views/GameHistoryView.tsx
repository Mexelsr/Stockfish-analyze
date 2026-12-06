import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Microscope,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { TIME_CONTROLS } from '../constants/chessConfig';
import type { DifficultyKey, GameResult, StoredGame } from '../types/chess';
import { detectOpeningFromSan } from '../utils/chessAnalytics';
import { formatRelativeDate, parsePgnToMovesAndMeta } from '../utils/chessHelpers';

interface GameHistoryViewProps {
  games: StoredGame[];
  onOpenReview: (gameId: string) => void;
  onOpenAnalysis: (fen: string) => void;
  onImportGame: (game: StoredGame) => void;
  onDeleteGame: (gameId: string) => void;
}

export const GameHistoryView: React.FC<GameHistoryViewProps> = ({
  games,
  onOpenReview,
  onOpenAnalysis,
  onImportGame,
  onDeleteGame,
}) => {
  const [query, setQuery] = useState('');
  const [resultFilter, setResultFilter] = useState<GameResult | 'all'>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyKey | 'all'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [pgnText, setPgnText] = useState('');
  const [pgnError, setPgnError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...games]
      .sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime())
      .filter((g) => {
        if (resultFilter !== 'all' && g.result !== resultFilter) return false;
        if (difficultyFilter !== 'all' && g.difficulty !== difficultyFilter) return false;
        if (!q) return true;
        return (
          g.opponentName.toLowerCase().includes(q) ||
          g.opening.toLowerCase().includes(q) ||
          g.openingEco.toLowerCase().includes(q) ||
          g.pgn.toLowerCase().includes(q)
        );
      });
  }, [games, query, resultFilter, difficultyFilter]);

  const handleImportSubmit = () => {
    const parsed = parsePgnToMovesAndMeta(pgnText);
    if (!parsed.valid) {
      setPgnError(parsed.error ?? 'Invalid PGN');
      return;
    }
    const opening = detectOpeningFromSan(parsed.sans);
    const resHeader = parsed.headers.Result;
    const result: GameResult =
      resHeader === '1-0' ? 'win' : resHeader === '0-1' ? 'loss' : 'draw';

    const newGame: StoredGame = {
      id: `imp-${Date.now()}`,
      playedAt: new Date().toISOString(),
      opponentName: parsed.headers.Black || 'Imported Game',
      opponentRating: Number(parsed.headers.BlackElo) || 1500,
      difficulty: 'medium',
      playerColor: 'w',
      result,
      resultReason: 'Imported PGN',
      timeControl: 'rapid',
      moveCount: Math.ceil(parsed.sans.length / 2),
      pgn: pgnText.trim(),
      finalFen: parsed.finalFen,
      opening: opening.name,
      openingEco: opening.eco,
      ratingBefore: null,
      ratingAfter: null,
      ratingDelta: null,
      source: 'imported',
    };

    onImportGame(newGame);
    setPgnText('');
    setPgnError(null);
    setImportOpen(false);
  };

  const handleDownloadPgn = (game: StoredGame) => {
    const blob = new Blob([game.pgn], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${game.opening.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pgn`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Game History
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {games.length} recorded and imported matches stored locally
          </p>
        </div>

        <button
          type="button"
          onClick={() => setImportOpen(true)}
          className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-amber-400 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Upload className="w-3.5 h-3.5" />
          Import PGN
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Filter games"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by opening, opponent, or move..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          />
        </div>

        <select
          aria-label="Filter by result"
          value={resultFilter}
          onChange={(e) => setResultFilter(e.target.value as GameResult | 'all')}
          className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200"
        >
          <option value="all">All Results</option>
          <option value="win">Wins</option>
          <option value="loss">Losses</option>
          <option value="draw">Draws</option>
        </select>

        <select
          aria-label="Filter by difficulty"
          value={difficultyFilter}
          onChange={(e) => setDifficultyFilter(e.target.value as DifficultyKey | 'all')}
          className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200"
        >
          <option value="all">All Levels</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
          <option value="extreme">Extreme</option>
        </select>
      </div>

      {/* Archive Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No games match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="pb-3 pr-3">Opponent</th>
                  <th className="pb-3 pr-3">Format</th>
                  <th className="pb-3 pr-3">Opening</th>
                  <th className="pb-3 pr-3">Result</th>
                  <th className="pb-3 pr-3 text-right">Moves</th>
                  <th className="pb-3 pr-3 text-right">Accuracy</th>
                  <th className="pb-3 pr-3 text-right">Played</th>
                  <th className="pb-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filtered.map((g) => (
                  <tr
                    key={g.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-3.5 h-3.5 rounded-sm border shrink-0 ${
                            g.playerColor === 'w'
                              ? 'bg-white border-slate-300'
                              : 'bg-slate-800 border-slate-700'
                          }`}
                        />
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {g.opponentName}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                            {g.opponentRating} Elo
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-slate-600 dark:text-slate-300">
                      {TIME_CONTROLS[g.timeControl].label}
                    </td>
                    <td className="py-3 pr-3 text-slate-700 dark:text-slate-200 max-w-[180px] truncate">
                      {g.openingEco} · {g.opening}
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`font-semibold ${
                          g.result === 'win'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : g.result === 'loss'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {g.result === 'win' ? 'Win' : g.result === 'loss' ? 'Loss' : 'Draw'}
                      </span>{' '}
                      <span className="text-slate-400">· {g.resultReason}</span>
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums">
                      {g.moveCount}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums">
                      {typeof g.accuracy === 'number' ? `${g.accuracy}%` : '—'}
                    </td>
                    <td className="py-3 pr-3 text-right text-slate-500 tabular-nums whitespace-nowrap">
                      {formatRelativeDate(g.playedAt)}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenReview(g.id)}
                          className="px-2.5 py-1 rounded-lg bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 font-semibold hover:opacity-90 cursor-pointer"
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          aria-label={`Analyze final position of ${g.opening}`}
                          onClick={() => onOpenAnalysis(g.finalFen)}
                          className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                          title="Open in Analysis"
                        >
                          <Microscope className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Copy PGN of ${g.opening}`}
                          onClick={() => {
                            navigator.clipboard?.writeText(g.pgn).catch(() => {});
                            setCopiedId(g.id);
                            window.setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                          title="Copy PGN"
                        >
                          {copiedId === g.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={`Download PGN of ${g.opening}`}
                          onClick={() => handleDownloadPgn(g)}
                          className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                          title="Download PGN"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {g.externalUrl && (
                          <a
                            href={g.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open game vs ${g.opponentName} on Chess.com`}
                            className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                            title="View on Chess.com"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          aria-label={`Delete game ${g.opening}`}
                          onClick={() => onDeleteGame(g.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Delete game"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Import PGN Modal */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          role="dialog"
          aria-label="Import PGN Game"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-5 shadow-xl space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Import PGN to Game History
            </h2>
            <textarea
              rows={6}
              value={pgnText}
              onChange={(e) => setPgnText(e.target.value)}
              placeholder="Paste PGN notation here..."
              className="w-full p-3 text-xs font-mono rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 focus:outline-none"
            />
            {pgnError && <p className="text-xs text-rose-600">{pgnError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportOpen(false);
                  setPgnError(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportSubmit}
                className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
              >
                Import Game
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
