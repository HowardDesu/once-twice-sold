# Once, Twice, Sold!

[![Play Live](https://img.shields.io/badge/Play_Live-Cloudflare_Workers-F38020?logo=cloudflare&logoColor=white)](https://once-twice-sold.howardata-py.workers.dev/)
[![CI](https://github.com/HowardDesu/once-twice-sold/actions/workflows/ci.yml/badge.svg)](https://github.com/HowardDesu/once-twice-sold/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![100% Vibe-Coded with Gemini](https://img.shields.io/badge/100%25_Vibe--Coded-with_Gemini-4285F4?logo=googlegemini&logoColor=white)

**Play now:** https://once-twice-sold.howardata-py.workers.dev/

A mobile-first React + TypeScript tabletop **art-auction** companion web app — built for playing around a real table with friends on their phones (no app install required).

> **100% Vibe-Coded:** This entire repository was vibe-coded with **Google Gemini** (via Google Antigravity) — directed, playtested, and iterated by Howard without hand-writing the code.

> *An independent, non-commercial open-source project inspired by classic art-auction tabletop mechanics. Not affiliated with or endorsed by any board game publisher. All artwork, artist names, audio synthesis, and code in this repository are original.*

## Features
- **5 Auction Styles** across **4 Seasons**:
  - **Open Bid** (live rolling auction with `GOING ONCE → GOING TWICE → SOLD!`)
  - **Once Around** (one clockwise offer each, ending with the Auctioneer)
  - **Blind Bid** (secret bids with a dramatic **Fist-Open** reveal + tie rebid rules)
  - **Fixed Price** (Auctioneer names a price capped by cash; low-cash warning included)
  - **Double Auction** (pair with a matching artist or pass clockwise for takeover)
- **70-Card Original Gallery Deck** (`12 Crimson Vale · 13 Sora Ren · 14 Mina Verde · 15 Otis Vance · 16 Nyx Moreau`) with `$30 / $20 / $10` seasonal top-3 payouts and left-to-right tiebreakers.
- **Standard (3–5P) & Experimental Expansion (3–10P)** modes with configurable deal counts, round-end limit, deck multiplier (`1× / 2× / 3×`), and starting cash.
- **Interactive 📖 Rules & How-to-Play Guide**: 5-step onboarding tour, all 5 auction rules, tiebreakers, a worked scoring example, and an animated turn demo right inside the app.
- **End-of-Game Awards & Shareable Recap**: automated superlatives (`Biggest Spender`, `Bargain Hunter`, `Most Overpaid Blind Bid`, `Top Seller`) plus 1-tap **Copy Recap** for sharing results after game night.
- **Reusable Custom Art Packs**: upload your own artwork and export/import reusable JSON art packs for `12/13/14/15/16` themed decks, alongside **3 Preset Art Packs** (Classic Bauhaus, Cozy Gallery Motifs, 8-Bit Pixel Gallery).
- **PWA "Add to Home Screen"**: installable mobile web app support for full-screen, distraction-free play on iOS and Android.
- **Built for Real Table Nights**:
  - **Relaxed Table (Untimed)** default with manual post-auction **SOLD! / NO SALE** spotlight hold, plus optional **Timed Party** mode with countdowns.
  - **8 Switchable UI Themes**: Cozy Gallery, Woodland Table, Sakura Café, Retro Toybox, Original Mono, 8-Bit Arcade, Animated Pop, and Art Deco Gala.
  - **Procedural Web Audio Tabletop Foley + In-App SFX Soundboard**: wooden gavel bang, card snap, coin clink, blind reveal countdown, `ALL / MINE / OFF` modes, and mobile haptics.
  - **Lobby QR Code**, seat reordering / randomize, returning player name memory, **Host 5-step Undo**, **Pause / Resume**, disconnected auto-pilot, **Test Bots** (optional Bot Auto-Play), and one-tap **Rematch (Rotate 1st Seat)**.
- **Resilient Hosting & Sync**:
  - **Cloudflare Durable Object SQLite Persistence, WebSocket Hibernation & Idle Auto-Reset** for low-cost, durable room state across deployments and quiet periods.
  - **Mobile Lock-Screen Auto-Reconnect** so players seamlessly rejoin the table after waking their phones.
  - **Shared Pure TypeScript Engine** running across local PC + Wi-Fi (embedded Vite WebSocket server), Offline Hot-Seat sandbox (pure React `useReducer`, zero backend), standalone Node server (`server/index.ts`, ready for AWS Free Tier), and Cloudflare Workers + Durable Objects (`cloudflare/worker.ts`, single private room).

## Quick Start (Local PC & Mobile Wi-Fi)
```bash
npm install
npm run dev
```
1. Open `http://localhost:5173` on your PC.
2. Scan the Lobby **QR Code** (or open the printed Network URL) on phones on the same Wi-Fi.
3. Click **Host PIN** and enter `1234` (override anytime via the `HOST_PIN` env var).
4. Optional: click **+ Add Test Player** to fill seats and solo-test with the **SEAT** bar or **Bot Auto-Play**.

## Scripts
- `npm run dev` — Vite dev server + embedded `/ws` single-room WebSocket server
- `npm test` — Run Vitest unit tests (`src/shared/__tests__/`)
- `npm run typecheck` — Strict TypeScript check (`tsc --noEmit`)
- `npm run build` — Build static frontend into `dist/`
- `npm start` — Run standalone Node HTTP + WebSocket server serving `dist/` on `PORT` (default `8787`)

## Deploy to Cloudflare Workers + Durable Objects (Free Tier)
```bash
npm run build
npx wrangler secret put HOST_PIN
npx wrangler deploy
```
Uses `wrangler.jsonc` and `cloudflare/worker.ts` to host both static assets (`./dist`) and a single Durable Object room.

## Deploy to AWS Free Tier (EC2 / Lightsail)
```bash
npm ci
npm run build
HOST_PIN=your-secret-pin PORT=8787 npm start
```
Put Caddy or Nginx in front with HTTPS so phones connect over `wss://`.

## Contributing / Development Workflow
Changes follow a safe PR flow before going live:

`Feature branch → Pull Request → GitHub CI (typecheck, tests, build) → Merge to main → Cloudflare Workers auto-deploy`

Before opening a PR, run `npm run typecheck`, `npm test`, and `npm run build` locally.

## License
Released under the [MIT License](LICENSE).
