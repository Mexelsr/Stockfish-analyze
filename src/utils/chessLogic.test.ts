import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  parseUciInfo,
  parseBestMove,
  uciLineToSan,
  formatEvalScore,
  evalToWhitePercent,
} from './uciParser';
import {
  classifyMove,
  calculateAccuracyFromMoves,
  calculateEloDelta,
  describeMoveClassification,
  detectOpeningFromPgn,
  buildPerformanceSeries,
  computeChessInsights,
  estimatePerformanceRating,
  isOpeningBookMove,
  isSacrificeMove,
} from './chessAnalytics';
import { CLASSIFICATION_ORDER, MOVE_CLASSIFICATION_META } from '../constants/moveBadges';
import { BOARD_THEMES, DEFAULT_SETTINGS } from '../constants/chessConfig';
import {
  computeCapturedFromFen,
  isLightSquare,
  parsePgnToMovesAndMeta,
  validateFenString,
} from './chessHelpers';
import { getSoundKindForMove } from './soundEffects';
import { TRAINING_PUZZLES } from '../data/puzzles';
import {
  extractEcoSlugName,
  mapChessComGamesToStoredGames,
  mapChessComResult,
  mapTimeClass,
  type RawChessComGame,
} from '../services/chessComApi';

test('parseUciInfo parses cp and mate lines and normalizes to White perspective', () => {
  const startFen = new Chess().fen();
  const whiteLine = parseUciInfo(
    'info depth 14 seldepth 18 multipv 1 score cp 35 nodes 120000 nps 400000 time 300 pv e2e4 e7e5 g1f3',
    startFen,
    'w'
  );
  assert.ok(whiteLine);
  assert.equal(whiteLine.depth, 14);
  assert.equal(whiteLine.score.type, 'cp');
  assert.equal(whiteLine.score.value, 35);
  assert.deepEqual(whiteLine.pvSan, ['e4', 'e5', 'Nf3']);

  const afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const blackLine = parseUciInfo(
    'info depth 12 multipv 2 score cp 250 pv c7c5 g1f3',
    afterE4,
    'b'
  );
  assert.ok(blackLine);
  assert.equal(blackLine.multipv, 2);
  assert.equal(blackLine.score.value, -250);
  assert.deepEqual(blackLine.pvSan, ['c5', 'Nf3']);

  assert.equal(formatEvalScore({ type: 'cp', value: 145 }), '+1.45');
  assert.equal(formatEvalScore({ type: 'mate', value: -3 }), '-#3');
  assert.ok(evalToWhitePercent({ type: 'cp', value: 500 }) > 80);
  assert.ok(evalToWhitePercent({ type: 'mate', value: -1 }) < 5);
});

test('parseBestMove extracts bestmove and ponder', () => {
  const res = parseBestMove('bestmove e2e4 ponder e7e5');
  assert.deepEqual(res, { bestmove: 'e2e4', ponder: 'e7e5' });
  assert.equal(parseBestMove('bestmove (none)'), null);
});

test('uciLineToSan converts UCI sequences cleanly', () => {
  const startFen = new Chess().fen();
  const sans = uciLineToSan(startFen, ['d2d4', 'd7d5', 'c2c4']);
  assert.deepEqual(sans, ['d4', 'd5', 'c4']);
});

test('classifyMove differentiates book, brilliant, great, best, excellent, good, inaccuracy, mistake, missed_win, and blunder', () => {
  const book = classifyMove({
    playedUci: 'e2e4',
    bestMoveUci: 'd2d4',
    evalBefore: { type: 'cp', value: 15 },
    evalAfter: { type: 'cp', value: 20 },
    color: 'w',
    isBook: true,
  });
  assert.equal(book.classification, 'book');

  const brilliant = classifyMove({
    playedUci: 'c4f7',
    bestMoveUci: 'c4f7',
    evalBefore: { type: 'cp', value: 120 },
    evalAfter: { type: 'cp', value: 240 },
    color: 'w',
    isSacrifice: true,
  });
  assert.equal(brilliant.classification, 'brilliant');

  const great = classifyMove({
    playedUci: 'd1h5',
    bestMoveUci: 'd1h5',
    evalBefore: { type: 'cp', value: 10 },
    evalAfter: { type: 'cp', value: 220 },
    secondBestEval: { type: 'cp', value: -20 },
    color: 'w',
  });
  assert.equal(great.classification, 'great');

  const best = classifyMove({
    playedUci: 'e2e4',
    bestMoveUci: 'e2e4',
    evalBefore: { type: 'cp', value: 20 },
    evalAfter: { type: 'cp', value: 25 },
    color: 'w',
  });
  assert.equal(best.classification, 'best');

  const excellent = classifyMove({
    playedUci: 'd2d4',
    bestMoveUci: 'e2e4',
    evalBefore: { type: 'cp', value: 30 },
    evalAfter: { type: 'cp', value: 15 },
    color: 'w',
  });
  assert.equal(excellent.classification, 'excellent');

  const good = classifyMove({
    playedUci: 'a2a3',
    bestMoveUci: 'e2e4',
    evalBefore: { type: 'cp', value: 45 },
    evalAfter: { type: 'cp', value: 5 },
    color: 'w',
  });
  assert.equal(good.classification, 'good');

  const inaccuracy = classifyMove({
    playedUci: 'h2h3',
    bestMoveUci: 'e2e4',
    evalBefore: { type: 'cp', value: 40 },
    evalAfter: { type: 'cp', value: -45 },
    color: 'w',
  });
  assert.equal(inaccuracy.classification, 'inaccuracy');

  const mistake = classifyMove({
    playedUci: 'b2b4',
    bestMoveUci: 'e2e4',
    evalBefore: { type: 'cp', value: 30 },
    evalAfter: { type: 'cp', value: -140 },
    color: 'w',
  });
  assert.equal(mistake.classification, 'mistake');

  const blunder = classifyMove({
    playedUci: 'g2g4',
    bestMoveUci: 'e2e4',
    evalBefore: { type: 'cp', value: 30 },
    evalAfter: { type: 'cp', value: -450 },
    color: 'w',
  });
  assert.equal(blunder.classification, 'blunder');
  assert.ok(blunder.cpLoss >= 400);

  const missedWin = classifyMove({
    playedUci: 'a2a3',
    bestMoveUci: 'd1h5',
    evalBefore: { type: 'cp', value: 650 },
    evalAfter: { type: 'cp', value: 10 },
    color: 'w',
  });
  assert.equal(missedWin.classification, 'missed_win');
});

test('isOpeningBookMove, isSacrificeMove, estimatePerformanceRating, and MOVE_CLASSIFICATION_META work properly', () => {
  assert.equal(isOpeningBookMove(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']), true);
  assert.equal(isOpeningBookMove(['e4', 'f6', 'd4', 'g5']), false);

  // Classical Bxf7+ sacrifice in Italian/Fried Liver style position
  const fenBeforeBxf7 = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  assert.equal(isSacrificeMove(fenBeforeBxf7, 'c4f7'), true);
  // Quiet castling e1g1 is not a sacrifice
  assert.equal(isSacrificeMove(fenBeforeBxf7, 'e1g1'), false);

  const highEst = estimatePerformanceRating(92.4, 1600);
  const lowEst = estimatePerformanceRating(62.0, 1600);
  assert.ok(highEst > 1900, `Expected high game rating > 1900, got ${highEst}`);
  assert.ok(lowEst < 1300, `Expected low game rating < 1300, got ${lowEst}`);

  for (const cls of CLASSIFICATION_ORDER) {
    assert.ok(MOVE_CLASSIFICATION_META[cls].emoji.length > 0);
    assert.ok(MOVE_CLASSIFICATION_META[cls].label.length > 0);
  }

  const msg = describeMoveClassification({
    ply: 11,
    moveNumber: 6,
    color: 'w',
    san: 'Bxf7+',
    uci: 'c4f7',
    fenBefore: fenBeforeBxf7,
    fenAfter: '',
    evalBefore: { type: 'cp', value: 100 },
    evalAfter: { type: 'cp', value: 250 },
    bestMoveUci: 'c4f7',
    bestMoveSan: 'Bxf7+',
    classification: 'brilliant',
    cpLoss: 0,
    winProbBefore: 60,
    winProbAfter: 72,
    winProbLoss: 0,
    isCritical: true,
  });
  assert.ok(msg.includes('Brilliant'));
});

test('Chess.com API mappers handle PGN clock comments, results, openings, and rating deltas', () => {
  assert.equal(
    extractEcoSlugName('https://www.chess.com/openings/Sicilian-Defense-Najdorf-Variation'),
    'Sicilian Defense Najdorf Variation'
  );
  assert.deepEqual(mapChessComResult('win'), { result: 'win', reason: 'Won' });
  assert.deepEqual(mapChessComResult('checkmated'), { result: 'loss', reason: 'Checkmate' });
  assert.deepEqual(mapChessComResult('repetition'), { result: 'draw', reason: 'Repetition' });
  assert.equal(mapTimeClass('blitz'), 'blitz');
  assert.equal(mapTimeClass('daily'), 'classical');

  const sampleRaw: RawChessComGame[] = [
    {
      url: 'https://www.chess.com/game/live/1001',
      pgn: '[Event "Live Chess"]\n[ECO "C50"]\n[ECOUrl "https://www.chess.com/openings/Italian-Game"]\n1. e4 {[%clk 0:02:59]} e5 {[%clk 0:02:59]} 2. Nf3 {[%clk 0:02:58]} Nc6 {[%clk 0:02:58]} 3. Bc4 {[%clk 0:02:57]} Bc5 1-0',
      end_time: 1730000000,
      time_class: 'blitz',
      rules: 'chess',
      accuracies: { white: 92.4, black: 84.1 },
      white: { username: 'Hikaru', rating: 3250, result: 'win' },
      black: { username: 'OpponentA', rating: 3100, result: 'resigned' },
    },
    {
      url: 'https://www.chess.com/game/live/1002',
      pgn: '[Event "Live Chess"]\n[ECO "B20"]\n1. e4 {[%clk 0:02:59]} c5 {[%clk 0:02:59]} 2. Nf3 d6 0-1',
      end_time: 1730003600,
      time_class: 'blitz',
      rules: 'chess',
      accuracies: { white: 88.0, black: 95.2 },
      white: { username: 'OpponentB', rating: 3180, result: 'checkmated' },
      black: { username: 'Hikaru', rating: 3258, result: 'win' },
    },
  ];

  const mapped = mapChessComGamesToStoredGames(sampleRaw, 'hikaru');
  assert.equal(mapped.length, 2);
  // Newest first
  assert.equal(mapped[0].id, 'cc-1002');
  assert.equal(mapped[0].playerColor, 'b');
  assert.equal(mapped[0].ratingBefore, 3250);
  assert.equal(mapped[0].ratingAfter, 3258);
  assert.equal(mapped[0].ratingDelta, 8);
  assert.equal(mapped[0].accuracy, 95.2);
  assert.equal(mapped[1].opening, 'Italian Game');
  assert.equal(mapped[1].externalUrl, 'https://www.chess.com/game/live/1001');

  const series = buildPerformanceSeries(mapped, 'year');
  assert.ok(series.length > 0);
  assert.equal(typeof series[0].rating, 'number');

  const insights = computeChessInsights(mapped);
  assert.equal(insights.hasData, true);
  assert.ok(insights.mostPlayedOpening);
  assert.equal(computeChessInsights([]).hasData, false);
});

test('Elo calculation, accuracy, and unrated local games return null rating series without Chess.com', () => {
  const winDelta = calculateEloDelta(1400, 1450, 'win');
  const lossDelta = calculateEloDelta(1400, 1450, 'loss');
  assert.ok(winDelta > 0);
  assert.ok(lossDelta < 0);

  const acc = calculateAccuracyFromMoves(
    [
      {
        ply: 1,
        moveNumber: 1,
        color: 'w',
        san: 'e4',
        uci: 'e2e4',
        fenBefore: '',
        fenAfter: '',
        evalBefore: { type: 'cp', value: 20 },
        evalAfter: { type: 'cp', value: 25 },
        bestMoveUci: 'e2e4',
        bestMoveSan: 'e4',
        classification: 'best',
        cpLoss: 0,
        winProbBefore: 52,
        winProbAfter: 52,
        winProbLoss: 0,
        isCritical: false,
      },
    ],
    'w'
  );
  assert.equal(acc, 100);

  const unratedSeries = buildPerformanceSeries(
    [
      {
        id: 'local-1',
        playedAt: new Date().toISOString(),
        opponentName: 'Stockfish 19 · Medium',
        opponentRating: 1450,
        difficulty: 'medium',
        playerColor: 'w',
        result: 'win',
        resultReason: 'Checkmate',
        timeControl: 'rapid',
        moveCount: 25,
        pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 1-0',
        finalFen: new Chess().fen(),
        opening: 'Ruy Lopez',
        openingEco: 'C60',
        ratingBefore: null,
        ratingAfter: null,
        ratingDelta: null,
        source: 'played',
      },
    ],
    'month'
  );
  assert.equal(unratedSeries.length, 1);
  assert.equal(unratedSeries[0].rating, null);
});

test('All TRAINING_PUZZLES have valid FENs and 100% legal solution moves', () => {
  for (const puzzle of TRAINING_PUZZLES) {
    assert.equal(validateFenString(puzzle.fen).valid, true, `Invalid FEN in ${puzzle.id}`);
    const chess = new Chess(puzzle.fen);
    for (const uci of puzzle.solutionUci) {
      const from = uci.slice(0, 2);
      const to = uci.slice(2, 4);
      const promotion = uci.length > 4 ? uci[4] : undefined;
      const move = chess.move({ from, to, promotion });
      assert.ok(move, `Illegal move ${uci} in puzzle ${puzzle.id}`);
    }
    if (puzzle.category === 'checkmate') {
      assert.equal(chess.isCheckmate(), true, `Checkmate puzzle ${puzzle.id} must end in checkmate`);
    }
  }
});

test('computeCapturedFromFen accurately tracks captured pieces and material advantage', () => {
  const afterQCapture = 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const summary = computeCapturedFromFen(afterQCapture);
  assert.deepEqual(summary.capturedByWhite, ['q']);
  assert.equal(summary.whiteAdvantage, 9);
});

test('detectOpeningFromPgn and parsePgnToMovesAndMeta handle standard PGNs cleanly', () => {
  const pgn = '1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 1-0';
  const parsed = parsePgnToMovesAndMeta(pgn);
  assert.equal(parsed.valid, true);
  const opening = detectOpeningFromPgn(pgn);
  assert.equal(opening.eco, 'E60');
});

test('getSoundKindForMove maps chess moves to move, capture, castle, promote, and check sounds', () => {
  assert.equal(getSoundKindForMove({ san: 'e4', flags: 'b' }, false), 'move');
  assert.equal(getSoundKindForMove({ san: 'exd5', captured: 'p', flags: 'c' }, false), 'capture');
  assert.equal(getSoundKindForMove({ san: 'O-O', flags: 'k' }, false), 'castle');
  assert.equal(getSoundKindForMove({ san: 'O-O-O', flags: 'q' }, false), 'castle');
  assert.equal(getSoundKindForMove({ san: 'e8=Q', promotion: 'q', flags: 'np' }, false), 'promote');
  assert.equal(getSoundKindForMove({ san: 'Bxf7+', captured: 'p', flags: 'c' }, true), 'check');
  assert.equal(getSoundKindForMove({ san: 'Qh5#' }, true), 'check');
});

test('isLightSquare follows standard chessboard color parity and default theme is green tournament', () => {
  assert.equal(isLightSquare('a1'), false);
  assert.equal(isLightSquare('h1'), true);
  assert.equal(isLightSquare('a8'), true);
  assert.equal(isLightSquare('h8'), false);
  assert.equal(isLightSquare('d1'), true);
  assert.equal(isLightSquare('d8'), false);
  assert.equal(DEFAULT_SETTINGS.boardTheme, 'emerald');
  assert.equal(BOARD_THEMES.emerald.lightSquare, '#EBECD0');
  assert.equal(BOARD_THEMES.emerald.darkSquare, '#739552');
});
