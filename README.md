# Modern Art — Private Room Companion App

A lo-fi, monochrome, mobile-first React companion app for **Classic Modern Art** (Reiner Knizia's auction board game). Built with a pure TypeScript game engine shared across:
- **Local PC + Wi-Fi mobile play** (single-room WebSocket server embedded in Vite dev server)
- **Offline Hot-Seat sandbox** (pure React `useReducer`, zero backend)
- **Standalone Node production server** (`server/index.ts`, ready for AWS Free Tier)
- **Cloudflare Worker + Durable Object** (`cloudflare/worker.ts`, single private room free-tier deployment)

## Included Features
- **Classic Rules (Standard Mode 3–5P)**:
  - 70 paintings across 5 artists (`Lite Metal: 12`, `Yoko: 13`, `Christin P.: 14`, `Karl Gitter: 15`, `Krypto: 16`)
  - Starting cash `$100` (hidden by default; optional `Public Cash` toggle)
  - 4 rounds with authentic deal schedules:
    - 3P: `[10, 6, 6, 0]`
    - 4P: `[9, 4, 4, 0]`
    - 5P: `[8, 3, 3, 0]`
  - All 5 auction types: **Open**, **Once Around**, **Sealed Bid**, **Fixed Price**, **Double Auction** (including auctioneer takeover, unpaired free card, and 5th-card cancellation of both cards)
  - Cumulative `$30 / $20 / $10` top-3 valuation (0-painting artists never rank; left-to-right board order tiebreaker)
- **Experimental Expansion Mode (3–10P)**: Editable round-end limit, deck multiplier (`1× / 2× / 3×`), starting cash, and deal schedule defaults for 6–10 players.
- **Kahoot-Style Waiting Lobby**: Players enter their name and wait until the Host opens the auction.
- **Host Controls (PIN protected, default `1234`)**:
  - Toggle `STANDARD` / `EXPANSION`
  - Add/remove simulated **Test Players** for solo PC testing
  - **Hot-Seat Test Bar** to switch between seats during testing
  - **Pre-Game Custom Art Upload**: upload multiple images (auto-resized in-browser to compact JPEG data URLs) or assign them to specific artists. Falls back to vibrant colored geometric SVG placeholders inside monochrome frames.

## Quick Start (Local PC & Mobile Wi-Fi)
```bash
npm install
npm run dev
```
1. Open `http://localhost:5173` on your PC.
2. Open the printed **Network URL** (e.g. `http://192.168.x.x:5173`) on your phone(s) on the same Wi-Fi.
3. Click **Host PIN** and enter `1234` (override anytime via `HOST_PIN` env var).
4. Optional: click **+ Add Test Player** to fill seats and test solo using the sticky **SEAT** bar!

## Scripts
- `npm run dev` — Vite dev server + embedded `/ws` single-room WebSocket server
- `npm test` — Run Vitest game engine unit tests
- `npm run typecheck` — Strict TypeScript check
- `npm run build` — Build static frontend into `dist/`
- `npm start` — Run standalone Node HTTP + WebSocket server serving `dist/` on `PORT` (default `8787`)

## Push to Private GitHub Repo
```bash
git remote add origin https://github.com/<your-username>/modern-art.git
git push -u origin main
```

## Deploy to Cloudflare Workers + Durable Objects (Free Tier)
```bash
npm run build
npx wrangler secret put HOST_PIN
npx wrangler deploy
```
Uses `wrangler.jsonc` and `cloudflare/worker.ts` to host both static assets (`./dist`) and a single Durable Object room (`PRIVATE_GALLERY`).

## Deploy to AWS Free Tier (EC2 / Lightsail)
```bash
npm ci
npm run build
HOST_PIN=your-secret-pin PORT=8787 npm start
```
Put Caddy or Nginx in front with HTTPS so phones connect over `wss://`.
