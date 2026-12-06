import { DIFFICULTIES } from '../constants/chessConfig';
import type { DifficultyKey, EngineLine } from '../types/chess';
import { getSideToMoveFromFen, parseBestMove, parseUciInfo } from '../utils/uciParser';

export interface AnalysisOptions {
  multiPv?: number;
  depth?: number;
  moveTimeMs?: number;
  infinite?: boolean;
}

export interface SearchCallbacks {
  onLines?: (lines: EngineLine[]) => void;
  onStatusChange?: (status: 'idle' | 'initializing' | 'thinking' | 'analyzing' | 'error') => void;
}

/**
 * Singleton Web Worker wrapper around genuine Stockfish 19 WASM (/stockfish/stockfish-19-lite-single.js).
 * All communication runs off the main UI thread via UCI commands over Worker.postMessage.
 */
class StockfishEngineService {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private status: 'idle' | 'initializing' | 'thinking' | 'analyzing' | 'error' = 'idle';
  private activeSearchId = 0;
  private currentMultiPv = 1;
  private activeSkillLevel = 20;

  private lineListeners = new Set<(line: string) => void>();

  public getStatus() {
    return this.status;
  }

  public async ensureReady(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;

    this.status = 'initializing';
    this.readyPromise = new Promise<void>((resolve, reject) => {
      try {
        const worker = new Worker('/stockfish/stockfish-19-lite-single.js');
        this.worker = worker;

        let gotUciOk = false;
        const timeout = window.setTimeout(() => {
          reject(new Error('Stockfish WASM initialization timed out.'));
        }, 20000);

        const initHandler = (ev: MessageEvent<string>) => {
          const msg = typeof ev.data === 'string' ? ev.data.trim() : '';
          if (!msg) return;

          if (msg === 'uciok' && !gotUciOk) {
            gotUciOk = true;
            worker.postMessage('setoption name Hash value 32');
            worker.postMessage('isready');
          } else if (msg === 'readyok' && gotUciOk) {
            window.clearTimeout(timeout);
            worker.removeEventListener('message', initHandler);
            this.status = 'idle';
            resolve();
          }
        };

        worker.addEventListener('message', initHandler);
        worker.addEventListener('message', (ev: MessageEvent<string>) => {
          if (typeof ev.data === 'string') {
            for (const listener of this.lineListeners) {
              listener(ev.data);
            }
          }
        });

        worker.addEventListener('error', (err) => {
          window.clearTimeout(timeout);
          this.status = 'error';
          this.readyPromise = null;
          reject(new Error(err.message || 'Stockfish worker crashed'));
        });

        worker.postMessage('uci');
      } catch (err) {
        this.status = 'error';
        this.readyPromise = null;
        reject(err instanceof Error ? err : new Error('Failed to create Stockfish Worker'));
      }
    });

    return this.readyPromise;
  }

  private send(command: string) {
    this.worker?.postMessage(command);
  }

  /**
   * Cancels any active search immediately and increments searchId so stale messages are discarded.
   */
  public stopSearch(): void {
    this.activeSearchId += 1;
    if (this.worker) {
      this.send('stop');
    }
    if (this.status === 'analyzing' || this.status === 'thinking') {
      this.status = 'idle';
    }
  }

  public async restartEngine(): Promise<void> {
    this.activeSearchId += 1;
    if (this.worker) {
      try {
        this.send('quit');
        this.worker.terminate();
      } catch {
        // ignore termination errors
      }
      this.worker = null;
    }
    this.readyPromise = null;
    this.currentMultiPv = 1;
    this.activeSkillLevel = 20;
    await this.ensureReady();
  }

  private waitForReadyOk(timeoutMs = 6000): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.lineListeners.delete(handler);
        reject(new Error('Stockfish readyok timeout'));
      }, timeoutMs);

      const handler = (line: string) => {
        if (line.trim() === 'readyok') {
          window.clearTimeout(timer);
          this.lineListeners.delete(handler);
          resolve();
        }
      };

      this.lineListeners.add(handler);
      this.send('isready');
    });
  }

  /**
   * Plays a move as the AI opponent at one of the four authentic Skill Level configurations.
   */
  public async playBestMove(
    fen: string,
    difficulty: DifficultyKey
  ): Promise<{ bestmove: string; ponder?: string; line?: EngineLine }> {
    await this.ensureReady();

    this.activeSearchId += 1;
    const mySearchId = this.activeSearchId;
    this.status = 'thinking';

    // Stop any prior search cleanly before configuring options
    this.send('stop');

    const cfg = DIFFICULTIES[difficulty];
    if (this.currentMultiPv !== 1) {
      this.send('setoption name MultiPV value 1');
      this.currentMultiPv = 1;
    }
    if (this.activeSkillLevel !== cfg.skillLevel) {
      this.send(`setoption name Skill Level value ${cfg.skillLevel}`);
      this.activeSkillLevel = cfg.skillLevel;
    }

    await this.waitForReadyOk();
    if (mySearchId !== this.activeSearchId) {
      throw new Error('Search superseded');
    }

    const sideToMove = getSideToMoveFromFen(fen);
    let latestLine: EngineLine | undefined;

    return new Promise((resolve, reject) => {
      const safetyTimeout = window.setTimeout(async () => {
        this.lineListeners.delete(handler);
        if (mySearchId === this.activeSearchId) {
          this.send('stop');
        }
        reject(new Error('Engine move timed out'));
      }, cfg.moveTimeMs + 10000);

      const handler = (rawLine: string) => {
        if (mySearchId !== this.activeSearchId) {
          window.clearTimeout(safetyTimeout);
          this.lineListeners.delete(handler);
          reject(new Error('Search superseded'));
          return;
        }

        const line = rawLine.trim();
        if (line.startsWith('info ')) {
          const parsed = parseUciInfo(line, fen, sideToMove);
          if (parsed && parsed.multipv === 1) {
            latestLine = parsed;
          }
        } else if (line.startsWith('bestmove ')) {
          window.clearTimeout(safetyTimeout);
          this.lineListeners.delete(handler);
          this.status = 'idle';
          const bm = parseBestMove(line);
          if (!bm) {
            reject(new Error('Engine returned no legal move'));
          } else {
            resolve({ ...bm, line: latestLine });
          }
        }
      };

      this.lineListeners.add(handler);
      this.send(`position fen ${fen}`);
      this.send(`go depth ${cfg.depthCap} movetime ${cfg.moveTimeMs}`);
    });
  }

  /**
   * Starts real MultiPV analysis on the given FEN. Calls onLines whenever Stockfish produces updated info.
   * Returns a stop function and a promise that resolves when bestmove arrives or search is stopped.
   */
  public async startAnalysis(
    fen: string,
    options: AnalysisOptions,
    onLines: (lines: EngineLine[], finished: boolean) => void
  ): Promise<void> {
    await this.ensureReady();

    this.activeSearchId += 1;
    const mySearchId = this.activeSearchId;
    this.status = 'analyzing';
    this.send('stop');

    const multiPv = Math.max(1, Math.min(5, options.multiPv ?? 3));
    const depth = Math.max(4, Math.min(24, options.depth ?? 16));
    const moveTimeMs = options.moveTimeMs ?? 3000;

    if (this.activeSkillLevel !== 20) {
      this.send('setoption name Skill Level value 20');
      this.activeSkillLevel = 20;
    }
    if (this.currentMultiPv !== multiPv) {
      this.send(`setoption name MultiPV value ${multiPv}`);
      this.currentMultiPv = multiPv;
    }

    await this.waitForReadyOk();
    if (mySearchId !== this.activeSearchId) return;

    const sideToMove = getSideToMoveFromFen(fen);
    const linesByPv = new Map<number, EngineLine>();
    let lastEmit = 0;

    return new Promise<void>((resolve) => {
      const finish = () => {
        this.lineListeners.delete(handler);
        if (mySearchId === this.activeSearchId) {
          this.status = 'idle';
        }
        resolve();
      };

      const handler = (rawLine: string) => {
        if (mySearchId !== this.activeSearchId) {
          finish();
          return;
        }

        const line = rawLine.trim();
        if (line.startsWith('info ')) {
          const parsed = parseUciInfo(line, fen, sideToMove);
          if (parsed && parsed.multipv <= multiPv) {
            linesByPv.set(parsed.multipv, parsed);
            const now = performance.now();
            if (now - lastEmit > 80) {
              lastEmit = now;
              const sorted = Array.from(linesByPv.values()).sort((a, b) => a.multipv - b.multipv);
              onLines(sorted, false);
            }
          }
        } else if (line.startsWith('bestmove ')) {
          const sorted = Array.from(linesByPv.values()).sort((a, b) => a.multipv - b.multipv);
          onLines(sorted, true);
          finish();
        }
      };

      this.lineListeners.add(handler);
      this.send(`position fen ${fen}`);
      if (options.infinite) {
        this.send(`go depth ${depth}`);
      } else {
        this.send(`go depth ${depth} movetime ${moveTimeMs}`);
      }
    });
  }

  /**
   * Evaluates a single position deterministically (used sequentially by Game Review).
   */
  public async evaluatePositionOnce(
    fen: string,
    depth = 12,
    moveTimeMs = 450
  ): Promise<EngineLine | null> {
    let bestLine: EngineLine | null = null;
    await this.startAnalysis(fen, { multiPv: 1, depth, moveTimeMs }, (lines) => {
      if (lines.length > 0) {
        bestLine = lines[0];
      }
    });
    return bestLine;
  }

  /**
   * Evaluates top-N candidate lines deterministically for move-quality comparisons (e.g. Great Move detection).
   */
  public async evaluatePositionMultiPvOnce(
    fen: string,
    multiPv = 2,
    depth = 10,
    moveTimeMs = 240
  ): Promise<EngineLine[]> {
    let latest: EngineLine[] = [];
    await this.startAnalysis(fen, { multiPv, depth, moveTimeMs }, (lines) => {
      if (lines.length > 0) {
        latest = lines;
      }
    });
    return latest;
  }
}

export const stockfishEngine = new StockfishEngineService();
