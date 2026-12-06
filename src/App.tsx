import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart2,
  Bell,
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  History,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Microscope,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Sun,
  Swords,
  User,
  X,
} from 'lucide-react';
import { ChessComModal } from './components/ChessComModal';
import { CrownlineLogo } from './components/CrownlineLogo';
import { TRAINING_PUZZLES } from './data/puzzles';
import { fetchChessComAccountAndGames } from './services/chessComApi';
import { stockfishEngine } from './services/stockfishEngine';
import type {
  AppNotification,
  AppSettings,
  ChessComAccount,
  DifficultyKey,
  GameReviewSummary,
  NavSection,
  PlayerColorChoice,
  SavedPosition,
  StoredGame,
  TimeControlKey,
  TrainingProgress,
} from './types/chess';
import {
  clearAllUserHistory,
  getCurrentChessComRating,
  getDisplayPlayerName,
  loadChessComAccount,
  loadGames,
  loadNotifications,
  loadSavedPositions,
  loadSettings,
  loadTrainingProgress,
  saveChessComAccount,
  saveGames,
  saveNotifications,
  saveSavedPositions,
  saveSettings,
  saveTrainingProgress,
} from './utils/storage';
import { AnalysisView } from './views/AnalysisView';
import { DashboardView } from './views/DashboardView';
import { GameHistoryView } from './views/GameHistoryView';
import { GameReviewView } from './views/GameReviewView';
import { PlayChessView } from './views/PlayChessView';
import { SettingsView } from './views/SettingsView';
import { StatisticsView } from './views/StatisticsView';
import { TrainingView } from './views/TrainingView';

const NAV_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'play', label: 'Play Chess', icon: Swords },
  { id: 'analysis', label: 'Analysis', icon: Compass },
  { id: 'review', label: 'Game Review', icon: Microscope },
  { id: 'training', label: 'Training', icon: Award },
  { id: 'history', label: 'Game History', icon: History },
  { id: 'statistics', label: 'Statistics', icon: BarChart2 },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [chessComAccount, setChessComAccount] = useState<ChessComAccount | null>(() =>
    loadChessComAccount()
  );
  const [games, setGames] = useState<StoredGame[]>(() => loadGames());
  const [savedPositions, setSavedPositions] = useState<SavedPosition[]>(() => loadSavedPositions());
  const [trainingProgress, setTrainingProgress] = useState<TrainingProgress>(() =>
    loadTrainingProgress()
  );
  const [notifications, setNotifications] = useState<AppNotification[]>(() => loadNotifications());

  const [activeSection, setActiveSection] = useState<NavSection>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return 'play';
    }
    return 'dashboard';
  });

  const [selectedReviewGameId, setSelectedReviewGameId] = useState<string | null>(
    () => games[0]?.id ?? null
  );
  const [analysisInitialFen, setAnalysisInitialFen] = useState<string | undefined>(undefined);
  const [playQuickConfig, setPlayQuickConfig] = useState<{
    difficulty: DifficultyKey;
    color: PlayerColorChoice;
    timeControl: TimeControlKey;
    nonce: number;
  }>();

  // Top bar & Chess.com modal state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [chessComModalOpen, setChessComModalOpen] = useState(false);
  const [syncingChessCom, setSyncingChessCom] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const profileContainerRef = useRef<HTMLDivElement>(null);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAvatarFailed(false);
  }, [chessComAccount?.profile.avatar]);

  // Sync Tailwind dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.themeMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.themeMode]);

  // Pre-warm Stockfish Web Worker cleanly on startup
  useEffect(() => {
    stockfishEngine.ensureReady().catch(() => {});
  }, []);

  // Close popovers on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchContainerRef.current && !searchContainerRef.current.contains(target)) {
        setSearchFocused(false);
      }
      if (profileContainerRef.current && !profileContainerRef.current.contains(target)) {
        setProfileOpen(false);
      }
      if (notifContainerRef.current && !notifContainerRef.current.contains(target)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const playerName = useMemo(() => getDisplayPlayerName(chessComAccount), [chessComAccount]);
  const currentRating = useMemo(
    () => getCurrentChessComRating(chessComAccount, games),
    [chessComAccount, games]
  );

  const updateSettings = (partial: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      saveSettings(next);
      return next;
    });
  };

  const handleChessComConnected = (account: ChessComAccount, syncedGames: StoredGame[]) => {
    setChessComAccount(account);
    saveChessComAccount(account);

    setGames((prev) => {
      const localGames = prev.filter((g) => g.source !== 'chesscom');
      const seenIds = new Set<string>();
      const merged: StoredGame[] = [];

      // Preserve existing review data if a previously synced Chess.com game is re-fetched
      const prevReviewById = new Map(
        prev
          .filter((g) => g.review)
          .map((g) => [g.id, { review: g.review, accuracy: g.accuracy, acpl: g.acpl }])
      );

      for (const g of syncedGames) {
        if (seenIds.has(g.id)) continue;
        seenIds.add(g.id);
        const existingRev = prevReviewById.get(g.id);
        merged.push(
          existingRev
            ? {
                ...g,
                review: existingRev.review,
                accuracy: existingRev.accuracy ?? g.accuracy,
                acpl: existingRev.acpl ?? g.acpl,
              }
            : g
        );
      }

      for (const g of localGames) {
        if (seenIds.has(g.id)) continue;
        seenIds.add(g.id);
        merged.push(g);
      }

      merged.sort(
        (a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime()
      );
      saveGames(merged);
      setSelectedReviewGameId((curr) => curr ?? merged[0]?.id ?? null);
      return merged;
    });

    const notif: AppNotification = {
      id: `notif-cc-${Date.now()}`,
      title: `Chess.com Synced · @${account.profile.username}`,
      detail: `Loaded profile and ${syncedGames.length} recent Chess.com matches.`,
      createdAt: new Date().toISOString(),
      read: false,
      targetSection: 'dashboard',
    };
    setNotifications((prev) => {
      const next = [notif, ...prev].slice(0, 10);
      saveNotifications(next);
      return next;
    });
  };

  const handleSyncChessCom = async () => {
    if (!chessComAccount) {
      setChessComModalOpen(true);
      return;
    }
    setSyncingChessCom(true);
    try {
      const { account, games: syncedGames } = await fetchChessComAccountAndGames(
        chessComAccount.profile.username
      );
      handleChessComConnected(account, syncedGames);
    } catch {
      // keep current cached state if transient offline failure
    } finally {
      setSyncingChessCom(false);
    }
  };

  const handleDisconnectChessCom = () => {
    setChessComAccount(null);
    saveChessComAccount(null);
    setProfileOpen(false);
    setGames((prev) => {
      const remaining = prev.filter((g) => g.source !== 'chesscom');
      saveGames(remaining);
      setSelectedReviewGameId(remaining[0]?.id ?? null);
      return remaining;
    });
  };

  const handleSaveFinishedGame = (newGame: StoredGame) => {
    setGames((prev) => {
      const next = [newGame, ...prev];
      saveGames(next);
      return next;
    });
    setSelectedReviewGameId(newGame.id);

    const ratingNote =
      newGame.ratingDelta !== null
        ? ` (${newGame.ratingDelta >= 0 ? `+${newGame.ratingDelta}` : newGame.ratingDelta} Elo)`
        : '';

    const notif: AppNotification = {
      id: `notif-${Date.now()}`,
      title: `${newGame.result === 'win' ? 'Victory' : newGame.result === 'loss' ? 'Match Completed' : 'Draw'} · ${newGame.opening}`,
      detail: `${newGame.resultReason} vs ${newGame.opponentName}${ratingNote}`,
      createdAt: new Date().toISOString(),
      read: false,
      targetSection: 'review',
      targetGameId: newGame.id,
    };
    setNotifications((prev) => {
      const next = [notif, ...prev].slice(0, 10);
      saveNotifications(next);
      return next;
    });
  };

  const handleSaveGameReview = (gameId: string, review: GameReviewSummary) => {
    setGames((prev) => {
      const next = prev.map((g) => {
        if (g.id !== gameId) return g;
        const playerAcc = g.playerColor === 'w' ? review.whiteAccuracy : review.blackAccuracy;
        const playerAcpl = g.playerColor === 'w' ? review.whiteAcpl : review.blackAcpl;
        return {
          ...g,
          accuracy: playerAcc,
          acpl: playerAcpl,
          review,
        };
      });
      saveGames(next);
      return next;
    });
  };

  const handleImportGame = (game: StoredGame) => {
    setGames((prev) => {
      const next = [game, ...prev];
      saveGames(next);
      return next;
    });
  };

  const handleDeleteGame = (gameId: string) => {
    setGames((prev) => {
      const next = prev.filter((g) => g.id !== gameId);
      saveGames(next);
      return next;
    });
  };

  const handleSavePosition = (pos: SavedPosition) => {
    setSavedPositions((prev) => {
      const next = [pos, ...prev];
      saveSavedPositions(next);
      return next;
    });
  };

  const handleDeletePosition = (id: string) => {
    setSavedPositions((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveSavedPositions(next);
      return next;
    });
  };

  const handleUpdateTraining = (next: TrainingProgress) => {
    setTrainingProgress(next);
    saveTrainingProgress(next);
  };

  const handleStartQuickPlay = (
    difficulty: DifficultyKey,
    color: PlayerColorChoice,
    timeControl: TimeControlKey
  ) => {
    setPlayQuickConfig({
      difficulty,
      color,
      timeControl,
      nonce: Date.now(),
    });
    setActiveSection('play');
  };

  const handleOpenReview = (gameId: string) => {
    setSelectedReviewGameId(gameId);
    setActiveSection('review');
  };

  const handleOpenAnalysis = (fen: string) => {
    setAnalysisInitialFen(fen);
    setActiveSection('analysis');
  };

  // Global search results across games, saved positions, and puzzles
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { games: [], positions: [], puzzles: [] };
    return {
      games: games
        .filter(
          (g) =>
            g.opening.toLowerCase().includes(q) ||
            g.opponentName.toLowerCase().includes(q) ||
            g.openingEco.toLowerCase().includes(q)
        )
        .slice(0, 4),
      positions: savedPositions
        .filter(
          (p) =>
            p.title.toLowerCase().includes(q) ||
            p.notes.toLowerCase().includes(q) ||
            p.fen.toLowerCase().includes(q)
        )
        .slice(0, 3),
      puzzles: TRAINING_PUZZLES.filter(
        (pz) =>
          pz.title.toLowerCase().includes(q) ||
          pz.theme.toLowerCase().includes(q) ||
          pz.category.toLowerCase().includes(q)
      ).slice(0, 3),
    };
  }, [searchQuery, games, savedPositions]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen bg-[#EEF1F5] dark:bg-[#0B0F17] sm:p-3 lg:p-5 transition-colors">
      <div className="max-w-[1460px] mx-auto bg-white dark:bg-slate-950 sm:rounded-[26px] border border-slate-200/70 dark:border-slate-800/80 shadow-[0_8px_36px_rgba(15,23,42,0.06)] flex min-h-screen sm:min-h-[calc(100vh-2.5rem)] overflow-hidden">
        {/* Desktop Expandable/Collapsible Vertical Sidebar */}
        <aside
          aria-label="Primary Sidebar"
          className={`hidden md:flex flex-col justify-between bg-[#F7F8FA] dark:bg-slate-900/90 border-r border-slate-200/70 dark:border-slate-800 shrink-0 transition-all duration-200 ${
            settings.sidebarCollapsed ? 'w-[76px]' : 'w-[224px]'
          }`}
        >
          <div className="p-4 space-y-6">
            {/* Brand Logo */}
            <button
              type="button"
              onClick={() => setActiveSection('dashboard')}
              className="flex items-center gap-3 w-full text-left cursor-pointer focus:outline-none"
              aria-label="Crownline Home"
            >
              <CrownlineLogo size={38} />
              {!settings.sidebarCollapsed && (
                <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                  Crownline
                </span>
              )}
            </button>

            {/* Nav Items */}
            <nav className="space-y-1.5" aria-label="Main navigation">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setActiveSection(item.id)}
                    title={settings.sidebarCollapsed ? item.label : undefined}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-[0_2px_8px_rgba(15,23,42,0.06)]'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800/40'
                    } ${settings.sidebarCollapsed ? 'justify-center px-0' : ''}`}
                  >
                    <Icon
                      className={`w-[18px] h-[18px] shrink-0 ${
                        active ? 'text-[#0F172A] dark:text-amber-400' : ''
                      }`}
                    />
                    {!settings.sidebarCollapsed && <span>{item.label}</span>}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Collapse Toggle */}
          <div className="p-4 border-t border-slate-200/70 dark:border-slate-800">
            <button
              type="button"
              aria-label={settings.sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() =>
                updateSettings({ sidebarCollapsed: !settings.sidebarCollapsed })
              }
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer ${
                settings.sidebarCollapsed ? 'justify-center px-0' : ''
              }`}
            >
              {settings.sidebarCollapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <>
                  <ChevronLeft className="w-4 h-4" />
                  <span>Collapse Menu</span>
                </>
              )}
            </button>
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Top Navigation Bar */}
          <header className="h-14 sm:h-16 px-4 sm:px-7 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3 bg-white dark:bg-slate-950 shrink-0 sticky top-0 z-30">
            {/* Mobile Brand + Menu trigger */}
            <div className="flex items-center gap-2.5 md:hidden">
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setMobileMenuOpen(true)}
                className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
              <CrownlineLogo size={30} />
              <span className="font-display font-bold text-base text-slate-900 dark:text-white">
                Crownline
              </span>
            </div>

            {/* Global Search Field */}
            <div
              ref={searchContainerRef}
              className="relative hidden sm:block flex-1 max-w-md"
            >
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search games, openings, positions, and puzzles"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Search games, openings, positions..."
                className="w-full pl-10 pr-4 py-2 text-xs rounded-xl bg-[#F3F4F6] dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              />

              {searchFocused && searchQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-2 z-50 space-y-2 max-h-[340px] overflow-y-auto">
                  {searchResults.games.length === 0 &&
                  searchResults.positions.length === 0 &&
                  searchResults.puzzles.length === 0 ? (
                    <div className="px-3 py-4 text-xs text-slate-400 text-center">
                      No matching games, positions, or drills found.
                    </div>
                  ) : (
                    <>
                      {searchResults.games.length > 0 && (
                        <div>
                          <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                            Recorded Games
                          </div>
                          {searchResults.games.map((g) => (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() => {
                                handleOpenReview(g.id);
                                setSearchFocused(false);
                                setSearchQuery('');
                              }}
                              className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left text-xs flex items-center justify-between cursor-pointer"
                            >
                              <span className="font-medium text-slate-900 dark:text-white truncate">
                                {g.opening} · {g.opponentName}
                              </span>
                              <span className="text-slate-500 capitalize">{g.result}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.positions.length > 0 && (
                        <div>
                          <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                            Saved Positions
                          </div>
                          {searchResults.positions.map((pos) => (
                            <button
                              key={pos.id}
                              type="button"
                              onClick={() => {
                                handleOpenAnalysis(pos.fen);
                                setSearchFocused(false);
                                setSearchQuery('');
                              }}
                              className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left text-xs text-slate-900 dark:text-white cursor-pointer"
                            >
                              {pos.title}
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.puzzles.length > 0 && (
                        <div>
                          <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                            Training Exercises
                          </div>
                          {searchResults.puzzles.map((pz) => (
                            <button
                              key={pz.id}
                              type="button"
                              onClick={() => {
                                setActiveSection('training');
                                setSearchFocused(false);
                                setSearchQuery('');
                              }}
                              className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left text-xs text-slate-900 dark:text-white cursor-pointer"
                            >
                              {pz.title} · {pz.theme}
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Right Actions */}
            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              {!chessComAccount && (
                <button
                  type="button"
                  onClick={() => setChessComModalOpen(true)}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  Connect Chess.com
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  handleStartQuickPlay('medium', 'white', 'rapid')
                }
                className="px-3.5 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New Game
              </button>

              {/* Settings Shortcut */}
              <button
                type="button"
                aria-label="Open settings"
                onClick={() => setActiveSection('settings')}
                className="hidden sm:flex p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <SettingsIcon className="w-[18px] h-[18px]" />
              </button>

              {/* Notifications Popover */}
              <div className="relative" ref={notifContainerRef}>
                <button
                  type="button"
                  aria-label="Notifications"
                  onClick={() => {
                    setNotifOpen((o) => !o);
                    setProfileOpen(false);
                  }}
                  className="relative p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Bell className="w-[18px] h-[18px]" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-3 z-50 space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Notifications
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const marked = notifications.map((n) => ({ ...n, read: true }));
                          setNotifications(marked);
                          saveNotifications(marked);
                        }}
                        className="text-[11px] text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                      >
                        Mark all read
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="text-xs text-slate-400 py-4 text-center">No notifications</p>
                    ) : (
                      <div className="space-y-1 max-h-64 overflow-y-auto">
                        {notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              const next = notifications.map((item) =>
                                item.id === n.id ? { ...item, read: true } : item
                              );
                              setNotifications(next);
                              saveNotifications(next);
                              if (n.targetGameId) handleOpenReview(n.targetGameId);
                              else if (n.targetSection) setActiveSection(n.targetSection);
                              setNotifOpen(false);
                            }}
                            className={`w-full text-left p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                              n.read
                                ? 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-600 dark:text-slate-400'
                                : 'bg-amber-50/60 dark:bg-amber-950/30 text-slate-900 dark:text-white'
                            }`}
                          >
                            <div className="font-semibold">{n.title}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {n.detail}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* User Profile Avatar & Menu */}
              <div className="relative" ref={profileContainerRef}>
                <button
                  type="button"
                  aria-label="User profile menu"
                  data-testid="profile-menu-trigger"
                  onClick={() => {
                    setProfileOpen((o) => !o);
                    setNotifOpen(false);
                  }}
                  className="flex items-center gap-2 rounded-full p-0.5 pr-2 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
                >
                  <div className="w-9 h-9 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                    {chessComAccount?.profile.avatar && !avatarFailed ? (
                      <img
                        src={chessComAccount.profile.avatar}
                        alt={playerName}
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : chessComAccount ? (
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        {playerName.slice(0, 2).toUpperCase()}
                      </span>
                    ) : (
                      <User className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    )}
                  </div>
                  {chessComAccount && (
                    <div className="hidden lg:flex items-center gap-1.5 text-left">
                      {chessComAccount.profile.title && (
                        <span className="font-mono text-[11px] font-bold text-amber-600 dark:text-amber-400">
                          {chessComAccount.profile.title}
                        </span>
                      )}
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 max-w-[110px] truncate">
                        {chessComAccount.profile.username}
                      </span>
                    </div>
                  )}
                </button>

                {profileOpen && (
                  <div
                    className="absolute right-0 mt-2 w-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-3 z-50 space-y-2 text-xs"
                    data-testid="profile-popover"
                  >
                    {!chessComAccount ? (
                      <>
                        <div className="px-2 py-2 border-b border-slate-100 dark:border-slate-800 space-y-1">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            Guest Session
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Connect your Chess.com account to sync your profile, rating, and match progression.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setProfileOpen(false);
                            setChessComModalOpen(true);
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950 font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          Connect Chess.com Account
                        </button>
                      </>
                    ) : (
                      <div className="px-2 py-2 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-10 h-10 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                            {chessComAccount.profile.avatar && !avatarFailed ? (
                              <img
                                src={chessComAccount.profile.avatar}
                                alt={playerName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                {playerName.slice(0, 2).toUpperCase()}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {chessComAccount.profile.title && (
                                <span className="font-mono text-[11px] font-bold text-amber-600 dark:text-amber-400">
                                  {chessComAccount.profile.title}
                                </span>
                              )}
                              <span className="font-semibold text-slate-900 dark:text-white truncate">
                                {playerName}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                              @{chessComAccount.profile.username}
                              {chessComAccount.profile.countryCode
                                ? ` · ${chessComAccount.profile.countryCode}`
                                : ''}
                              {chessComAccount.profile.league
                                ? ` · ${chessComAccount.profile.league}`
                                : ''}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5 text-center bg-slate-50 dark:bg-slate-800/60 rounded-xl p-2">
                          <div>
                            <div className="text-[10px] text-slate-500">Rapid</div>
                            <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                              {chessComAccount.stats.chess_rapid?.last?.rating ?? '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-500">Blitz</div>
                            <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                              {chessComAccount.stats.chess_blitz?.last?.rating ?? '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-500">Bullet</div>
                            <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                              {chessComAccount.stats.chess_bullet?.last?.rating ?? '—'}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {chessComAccount && (
                      <>
                        <a
                          href={chessComAccount.profile.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          View Chess.com Profile
                        </a>
                        <button
                          type="button"
                          disabled={syncingChessCom}
                          onClick={handleSyncChessCom}
                          className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${syncingChessCom ? 'animate-spin' : ''}`}
                          />
                          {syncingChessCom ? 'Syncing Chess.com...' : 'Sync Chess.com'}
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        updateSettings({
                          themeMode: settings.themeMode === 'light' ? 'dark' : 'light',
                        })
                      }
                      className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        {settings.themeMode === 'light' ? (
                          <Moon className="w-3.5 h-3.5" />
                        ) : (
                          <Sun className="w-3.5 h-3.5" />
                        )}
                        {settings.themeMode === 'light' ? 'Switch to Dark' : 'Switch to Light'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection('statistics');
                        setProfileOpen(false);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <BookOpenCheck className="w-3.5 h-3.5" />
                      Performance Statistics
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection('settings');
                        setProfileOpen(false);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <SettingsIcon className="w-3.5 h-3.5" />
                      Preferences
                    </button>

                    {chessComAccount && (
                      <button
                        type="button"
                        onClick={handleDisconnectChessCom}
                        className="w-full px-2.5 py-2 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 text-rose-600 dark:text-rose-400 font-medium cursor-pointer border-t border-slate-100 dark:border-slate-800 pt-2.5 mt-1"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Log Out of Chess.com
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Main Workspace Scrollable Area */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-20 md:pb-8 bg-[#FAFBFD] dark:bg-slate-950/60">
            {activeSection === 'dashboard' && (
              <DashboardView
                games={games}
                chessComAccount={chessComAccount}
                syncingChessCom={syncingChessCom}
                onOpenChessComConnect={() => setChessComModalOpen(true)}
                onSyncChessCom={handleSyncChessCom}
                onStartQuickPlay={handleStartQuickPlay}
                onOpenReview={handleOpenReview}
                onNavigateHistory={() => setActiveSection('history')}
              />
            )}

            {activeSection === 'play' && (
              <PlayChessView
                settings={settings}
                playerName={playerName}
                playerAvatar={chessComAccount?.profile.avatar}
                currentRating={currentRating}
                initialConfig={playQuickConfig}
                onSaveFinishedGame={handleSaveFinishedGame}
                onOpenReview={handleOpenReview}
              />
            )}

            {activeSection === 'analysis' && (
              <AnalysisView
                settings={settings}
                savedPositions={savedPositions}
                initialFen={analysisInitialFen}
                onSavePosition={handleSavePosition}
                onDeletePosition={handleDeletePosition}
              />
            )}

            {activeSection === 'review' && (
              <GameReviewView
                games={games}
                selectedGameId={selectedReviewGameId}
                settings={settings}
                onSelectGame={setSelectedReviewGameId}
                onSaveGameReview={handleSaveGameReview}
                onImportGame={handleImportGame}
                onOpenInAnalysis={handleOpenAnalysis}
              />
            )}

            {activeSection === 'training' && (
              <TrainingView
                settings={settings}
                progress={trainingProgress}
                onUpdateProgress={handleUpdateTraining}
              />
            )}

            {activeSection === 'history' && (
              <GameHistoryView
                games={games}
                onOpenReview={handleOpenReview}
                onOpenAnalysis={handleOpenAnalysis}
                onImportGame={handleImportGame}
                onDeleteGame={handleDeleteGame}
              />
            )}

            {activeSection === 'statistics' && (
              <StatisticsView
                games={games}
                chessComAccount={chessComAccount}
                onOpenChessComConnect={() => setChessComModalOpen(true)}
              />
            )}

            {activeSection === 'settings' && (
              <SettingsView
                settings={settings}
                chessComAccount={chessComAccount}
                syncingChessCom={syncingChessCom}
                onUpdateSettings={updateSettings}
                onOpenChessComConnect={() => setChessComModalOpen(true)}
                onSyncChessCom={handleSyncChessCom}
                onDisconnectChessCom={handleDisconnectChessCom}
                onClearHistory={() => {
                  clearAllUserHistory();
                  setGames([]);
                  setSelectedReviewGameId(null);
                }}
              />
            )}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile bottom navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 h-14 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-around px-2 z-40"
      >
        {(
          [
            { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
            { id: 'play', label: 'Play', icon: Swords },
            { id: 'analysis', label: 'Analyze', icon: Compass },
            { id: 'review', label: 'Review', icon: Microscope },
            { id: 'training', label: 'Train', icon: Award },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveSection(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1 px-3 rounded-lg text-[11px] font-medium cursor-pointer ${
                active
                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Full Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-950/50 flex"
          role="dialog"
          aria-label="Mobile Navigation Menu"
        >
          <div className="w-64 bg-white dark:bg-slate-900 h-full p-4 flex flex-col justify-between">
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <CrownlineLogo size={32} />
                  <span className="font-display font-bold text-base text-slate-900 dark:text-white">
                    Crownline
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Close navigation menu"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveSection(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer ${
                        active
                          ? 'bg-[#0F172A] dark:bg-amber-500 text-white dark:text-slate-950'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Chess.com Account Connection Modal */}
      <ChessComModal
        open={chessComModalOpen}
        onClose={() => setChessComModalOpen(false)}
        onConnected={handleChessComConnected}
      />
    </div>
  );
}
