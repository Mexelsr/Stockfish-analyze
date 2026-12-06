import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CHESSCOM_HEADERS = {
  'User-Agent': 'CrownlineChessDashboard/1.0 (contact: crownline-app@example.com)',
  Accept: 'application/json',
};

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);

  app.get('/api/chesscom/:username', async (req, res) => {
    const rawUser = String(req.params.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{2,40}$/i.test(rawUser)) {
      res.status(400).json({ error: 'Please enter a valid Chess.com username.' });
      return;
    }

    const maxGamesRaw = Number(req.query.maxGames || 60);
    const maxGames = Number.isFinite(maxGamesRaw)
      ? Math.max(10, Math.min(100, Math.floor(maxGamesRaw)))
      : 60;

    try {
      const profileRes = await fetch(
        `https://api.chess.com/pub/player/${encodeURIComponent(rawUser)}`,
        { headers: CHESSCOM_HEADERS }
      );

      if (profileRes.status === 404) {
        res.status(404).json({
          error: `Chess.com user "${String(req.params.username).trim()}" was not found.`,
        });
        return;
      }

      if (!profileRes.ok) {
        res.status(502).json({
          error: `Chess.com API returned status ${profileRes.status}. Please try again.`,
        });
        return;
      }

      const rawProfile = await profileRes.json();

      const [statsRes, archivesRes] = await Promise.all([
        fetch(`https://api.chess.com/pub/player/${encodeURIComponent(rawUser)}/stats`, {
          headers: CHESSCOM_HEADERS,
        }),
        fetch(
          `https://api.chess.com/pub/player/${encodeURIComponent(rawUser)}/games/archives`,
          { headers: CHESSCOM_HEADERS }
        ),
      ]);

      const stats = statsRes.ok ? await statsRes.json() : {};
      const archivesData = (archivesRes.ok ? await archivesRes.json() : { archives: [] }) as {
        archives?: string[];
      };

      const archiveUrls = (archivesData.archives ?? []).slice(-3).reverse();
      const collectedGames: unknown[] = [];

      for (const archiveUrl of archiveUrls) {
        if (collectedGames.length >= maxGames) break;
        if (typeof archiveUrl !== 'string' || !archiveUrl.startsWith('https://api.chess.com/')) {
          continue;
        }
        try {
          const monthRes = await fetch(archiveUrl, { headers: CHESSCOM_HEADERS });
          if (!monthRes.ok) continue;
          const monthJson = (await monthRes.json()) as { games?: unknown[] };
          const monthGames = (monthJson.games ?? []).slice().reverse();
          for (const g of monthGames) {
            collectedGames.push(g);
            if (collectedGames.length >= maxGames) break;
          }
        } catch {
          // ignore individual archive failures
        }
      }

      res.json({
        profile: rawProfile,
        stats,
        games: collectedGames,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      res.status(502).json({ error: `Unable to reach Chess.com (${msg}).` });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Crownline server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
