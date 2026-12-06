import React, { useState } from 'react';
import {
  ExternalLink,
  Link2,
  LogOut,
  MapPin,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
  User,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ChessPieceSvg } from '../components/ChessPieceSvg';
import { BOARD_THEMES, PIECE_STYLE_LABELS } from '../constants/chessConfig';
import type {
  AppSettings,
  BoardThemeId,
  ChessComAccount,
  PieceStyleId,
} from '../types/chess';
import { soundFx } from '../utils/soundEffects';

interface SettingsViewProps {
  settings: AppSettings;
  chessComAccount: ChessComAccount | null;
  syncingChessCom: boolean;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onOpenChessComConnect: () => void;
  onSyncChessCom: () => void;
  onDisconnectChessCom: () => void;
  onClearHistory: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  chessComAccount,
  syncingChessCom,
  onUpdateSettings,
  onOpenChessComConnect,
  onSyncChessCom,
  onDisconnectChessCom,
  onClearHistory,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const profile = chessComAccount?.profile;
  const stats = chessComAccount?.stats;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Settings &amp; Preferences
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Manage your Chess.com account connection, chessboard appearance, audio, and Stockfish analysis depth
        </p>
      </div>

      {/* Chess.com Account & Profile */}
      <section
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4"
        aria-label="Chess.com Account"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Chess.com Account
          </h2>
          {chessComAccount && (
            <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
              Connected
            </span>
          )}
        </div>

        {!chessComAccount || !profile ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0">
                <User className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  Guest Session
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Log in with your Chess.com account to mirror your profile, avatar, ratings, and game progression.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenChessComConnect}
              className="px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Link2 className="w-3.5 h-3.5" />
              Connect Chess.com
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-14 h-14 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-200 dark:bg-slate-700 flex items-center justify-center shrink-0">
                  {profile.avatar && !avatarFailed ? (
                    <img
                      src={profile.avatar}
                      alt={profile.name || profile.username}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-base font-bold text-slate-700 dark:text-slate-200">
                      {(profile.name || profile.username).slice(0, 2).toUpperCase()}
                    </span>
                  )}
                </div>

                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {profile.title && (
                      <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
                        {profile.title}
                      </span>
                    )}
                    <span className="text-base font-bold text-slate-900 dark:text-white truncate">
                      {profile.name || profile.username}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      @{profile.username}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    {(profile.location || profile.countryCode) && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3" />
                        {[profile.location, profile.countryCode].filter(Boolean).join(', ')}
                      </span>
                    )}
                    {profile.league && <span>{profile.league} League</span>}
                    {typeof profile.followers === 'number' && (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Users className="w-3 h-3" />
                        {profile.followers.toLocaleString()} followers
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={profile.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Chess.com
                </a>
                <button
                  type="button"
                  disabled={syncingChessCom}
                  onClick={onSyncChessCom}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingChessCom ? 'animate-spin' : ''}`} />
                  {syncingChessCom ? 'Syncing...' : 'Sync'}
                </button>
                <button
                  type="button"
                  onClick={onDisconnectChessCom}
                  className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Log Out
                </button>
              </div>
            </div>

            {stats && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                {[
                  { label: 'Rapid', rating: stats.chess_rapid?.last?.rating },
                  { label: 'Blitz', rating: stats.chess_blitz?.last?.rating },
                  { label: 'Bullet', rating: stats.chess_bullet?.last?.rating },
                  { label: 'Daily', rating: stats.chess_daily?.last?.rating },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800 flex items-center justify-between"
                  >
                    <span className="text-slate-500 dark:text-slate-400">{item.label}</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                      {typeof item.rating === 'number' ? item.rating : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Theme */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          Interface Theme
        </h2>

        <div className="grid grid-cols-2 gap-2 max-w-sm">
          <button
            type="button"
            onClick={() => onUpdateSettings({ themeMode: 'light' })}
            className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer ${
              settings.themeMode === 'light'
                ? 'bg-[#0F172A] text-white border-[#0F172A]'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-transparent'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            Light Mode
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ themeMode: 'dark' })}
            className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer ${
              settings.themeMode === 'dark'
                ? 'bg-amber-500 text-slate-950 border-amber-500'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-transparent'
            }`}
          >
            <Moon className="w-3.5 h-3.5" />
            Dark Mode
          </button>
        </div>
      </section>

      {/* Board & Pieces */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          Chessboard &amp; Piece Set
        </h2>

        <div>
          <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
            Board Theme
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {(Object.keys(BOARD_THEMES) as BoardThemeId[]).map((id) => {
              const t = BOARD_THEMES[id];
              const active = settings.boardTheme === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onUpdateSettings({ boardTheme: id })}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                    active
                      ? 'border-amber-500 bg-amber-50/50 dark:bg-amber-950/20'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex rounded-md overflow-hidden w-12 h-6 mb-2 border border-slate-300/60">
                    <div className="flex-1" style={{ backgroundColor: t.lightSquare }} />
                    <div className="flex-1" style={{ backgroundColor: t.darkSquare }} />
                  </div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    {t.name}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
            Piece Style
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(['staunton', 'neo', 'ivory'] as PieceStyleId[]).map((styleId) => {
              const active = settings.pieceStyle === styleId;
              return (
                <button
                  key={styleId}
                  type="button"
                  onClick={() => onUpdateSettings({ pieceStyle: styleId })}
                  className={`p-3 rounded-xl border flex items-center gap-3 cursor-pointer transition-colors ${
                    active
                      ? 'border-amber-500 bg-amber-50/50 dark:bg-amber-950/20'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="w-9 h-9 shrink-0">
                    <ChessPieceSvg type="n" color="w" styleId={styleId} />
                  </div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    {PIECE_STYLE_LABELS[styleId]}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          <button
            type="button"
            onClick={() => {
              const nextEnabled = !settings.soundEnabled;
              onUpdateSettings({ soundEnabled: nextEnabled });
              if (nextEnabled) soundFx.play('move', true);
            }}
            className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {settings.soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              Sound Effects
            </span>
            <span className="font-mono font-semibold">{settings.soundEnabled ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ showCoordinates: !settings.showCoordinates })}
            className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center justify-between cursor-pointer"
          >
            <span>Board Coordinates</span>
            <span className="font-mono font-semibold">{settings.showCoordinates ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ showLegalMoves: !settings.showLegalMoves })}
            className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center justify-between cursor-pointer"
          >
            <span>Legal Move Dots</span>
            <span className="font-mono font-semibold">{settings.showLegalMoves ? 'ON' : 'OFF'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Default Orientation
            </label>
            <select
              value={settings.defaultOrientation}
              onChange={(e) =>
                onUpdateSettings({
                  defaultOrientation: e.target.value as AppSettings['defaultOrientation'],
                })
              }
              className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              <option value="auto">Auto (Match Player Color)</option>
              <option value="white">Always White Bottom</option>
              <option value="black">Always Black Bottom</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Default Analysis Depth
            </label>
            <select
              value={settings.analysisDepth}
              onChange={(e) => onUpdateSettings({ analysisDepth: Number(e.target.value) })}
              className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
            >
              {[12, 15, 18, 20].map((d) => (
                <option key={d} value={d}>
                  Depth {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              MultiPV Candidate Lines
            </label>
            <select
              value={settings.multiPvCount}
              onChange={(e) => onUpdateSettings({ multiPvCount: Number(e.target.value) })}
              className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'Line' : 'Lines'}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Local Data Management */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          Local Storage &amp; Data
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="px-4 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Game History
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setConfirmClear(false);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Clear All
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-2 rounded-xl text-xs text-slate-500 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Engine License & Attribution */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          Stockfish 19 WASM Engine &amp; GPL-3.0 Attribution
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Chess calculations and AI gameplay are powered locally in a Web Worker by{' '}
          <strong className="text-slate-900 dark:text-white">Stockfish 19 Lite WASM</strong>{' '}
          (stockfish.js, derived from the official Stockfish engine by T. Romstad, M. Costalba, J. Kiiski, G. Linscott, and contributors).
          Stockfish is free software distributed under the GNU General Public License v3 (GPL-3.0).
        </p>
        <a
          href="/stockfish/COPYING.txt"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline pt-1"
        >
          View GPL-3.0 License Text (COPYING.txt)
        </a>
      </section>
    </div>
  );
};
